import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  datosUsuario,
  usuarioAdminResumen,
} from '../utils/serializar.js';
import { cedulaValida, normalizarCedula } from '../utils/cedula.js';

const ROLES = ['medico', 'staff', 'paciente'];
const ESTADOS_PUSH = ['no_preguntado', 'concedido', 'denegado', 'pospuesto'];

const listarQuerySchema = z.object({
  rol: z.enum(ROLES).optional(),
});

const crearMedicoSchema = z.object({
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(120),
  email: z.string().trim().email('Correo electrónico inválido.'),
  cedula: z.string().trim().max(30).optional().or(z.literal('')),
  telefono: z.string().trim().max(40).optional().or(z.literal('')),
  especialidad: z.string().trim().max(120).optional().or(z.literal('')),
  cedula_profesional: z.string().trim().max(60).optional().or(z.literal('')),
});

const crearStaffSchema = z.object({
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(120),
  email: z.string().trim().email('Correo electrónico inválido.'),
  cedula: z.string().trim().max(30).optional().or(z.literal('')),
  telefono: z.string().trim().max(40).optional().or(z.literal('')),
});

const activoSchema = z.object({
  activo: z.boolean(),
});

const pushSchema = z.object({
  estado: z.enum(ESTADOS_PUSH),
});

const generarPasswordTemporal = () => `Unicardio-${randomInt(1000, 10000)}`;

async function crearCuenta({
  rol,
  nombre,
  email,
  cedula,
  telefono,
}) {
  const correo = email.toLowerCase();
  if (await repo.auth.existeEmail(correo)) {
    throw new ErrorApp(409, 'Ya existe un usuario con ese correo.');
  }

  let cedulaNormalizada = null;
  if (cedula) {
    cedulaNormalizada = normalizarCedula(cedula);
    if (!cedulaValida(cedulaNormalizada)) {
      throw new ErrorApp(
        400,
        'Cédula inválida. Use el formato V12345678 o E12345678.'
      );
    }
    if (await repo.auth.existeCedula(cedulaNormalizada)) {
      throw new ErrorApp(409, 'Ya existe un usuario con esa cédula.');
    }
  }

  const passwordTemporal = generarPasswordTemporal();
  const usuario = await repo.auth.crearUsuario({
    email: correo,
    cedula: cedulaNormalizada,
    password_hash: await bcrypt.hash(passwordTemporal, 10),
    rol,
    nombre,
    telefono: telefono || null,
    activo: true,
  });

  return { usuario, passwordTemporal };
}

export const listar = asyncHandler(async (req, res) => {
  const { rol } = listarQuerySchema.parse(req.query ?? {});
  const usuarios = await repo.auth.listarUsuarios({ rol });
  res.json({ datos: usuarios.map(usuarioAdminResumen) });
});

export const crearMedico = asyncHandler(async (req, res) => {
  const body = crearMedicoSchema.parse(req.body ?? {});
  const { usuario, passwordTemporal } = await crearCuenta({
    rol: 'medico',
    nombre: body.nombre,
    email: body.email,
    cedula: body.cedula,
    telefono: body.telefono,
  });

  await repo.auth.crearMedico({
    user_id: usuario.id,
    especialidad: body.especialidad || 'Cardiología',
    cedula_profesional: body.cedula_profesional || null,
  });

  const completo = await repo.auth.buscarUsuarioPorId(usuario.id);
  res.status(201).json({
    datos: {
      usuario: usuarioAdminResumen(completo),
      password_temporal: passwordTemporal,
    },
  });
});

export const crearStaff = asyncHandler(async (req, res) => {
  const body = crearStaffSchema.parse(req.body ?? {});
  const { usuario, passwordTemporal } = await crearCuenta({
    rol: 'staff',
    nombre: body.nombre,
    email: body.email,
    cedula: body.cedula,
    telefono: body.telefono,
  });

  const completo = await repo.auth.buscarUsuarioPorId(usuario.id);
  res.status(201).json({
    datos: {
      usuario: usuarioAdminResumen(completo),
      password_temporal: passwordTemporal,
    },
  });
});

export const actualizarActivo = asyncHandler(async (req, res) => {
  const { activo } = activoSchema.parse(req.body ?? {});
  const usuario = await repo.auth.buscarUsuarioPorId(req.params.id);
  if (!usuario) throw new ErrorApp(404, 'Usuario no encontrado.');

  if (usuario.id === req.usuario.id && !activo) {
    throw new ErrorApp(400, 'No puede desactivar su propia cuenta.');
  }

  const actualizado = await repo.auth.actualizarUsuario(usuario.id, { activo });
  res.json({ datos: usuarioAdminResumen(actualizado) });
});

export const revocarSesion = asyncHandler(async (req, res) => {
  const usuario = await repo.auth.buscarUsuarioPorId(req.params.id);
  if (!usuario) throw new ErrorApp(404, 'Usuario no encontrado.');

  const actualizado = await repo.auth.incrementarTokenVersion(usuario.id);
  res.json({
    datos: {
      usuario: usuarioAdminResumen(actualizado),
      mensaje: 'Sesión revocada en todos los dispositivos.',
    },
  });
});

export const actualizarPush = asyncHandler(async (req, res) => {
  const { estado } = pushSchema.parse(req.body ?? {});
  const actualizado = await repo.auth.actualizarUsuario(req.usuario.id, {
    notificaciones_push_estado: estado,
  });
  res.json({ datos: datosUsuario(actualizado) });
});
