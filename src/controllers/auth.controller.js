import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { datosUsuario } from '../utils/serializar.js';
import { cedulaValida, normalizarCedula } from '../utils/cedula.js';

const loginSchema = z
  .object({
    identificador: z.string().trim().min(3, 'Indique su correo o cédula.').optional(),
    email: z.string().trim().min(3).optional(),
    password: z.string().min(1, 'La contraseña es obligatoria.'),
  })
  .refine((datos) => Boolean(datos.identificador || datos.email), {
    message: 'Indique su correo o cédula.',
    path: ['identificador'],
  });

const registroSchema = z.object({
  email: z.string().trim().email('Correo electrónico inválido.'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres.'),
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(120),
  rol: z.enum(['medico', 'staff']),
  telefono: z.string().trim().max(40).optional().or(z.literal('')),
  cargo: z.string().trim().max(120).optional().or(z.literal('')),
  especialidad: z.string().trim().max(120).optional().or(z.literal('')),
  cedula_profesional: z.string().trim().max(60).optional().or(z.literal('')),
});

const registroPacienteSchema = z.object({
  cedula: z
    .string()
    .trim()
    .transform(normalizarCedula)
    .refine(cedulaValida, 'Cédula inválida. Use el formato V12345678 o E12345678.'),
  email: z.string().trim().email('Correo electrónico inválido.'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres.'),
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(120),
  telefono: z.string().trim().max(40).optional().or(z.literal('')),
  fecha_nacimiento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de nacimiento inválida.')
    .optional()
    .or(z.literal('')),
});

export const login = asyncHandler(async (req, res) => {
  const body = loginSchema.parse(req.body);
  const identificador = body.identificador || body.email;
  const usuario = await repo.auth.buscarUsuarioPorIdentificador(identificador);

  if (!usuario || !usuario.password_hash) {
    throw new ErrorApp(401, 'Correo/cédula o contraseña incorrectos.');
  }

  const coincide = await bcrypt.compare(body.password, usuario.password_hash);
  if (!coincide) throw new ErrorApp(401, 'Correo/cédula o contraseña incorrectos.');

  if (usuario.activo === false) {
    throw new ErrorApp(403, 'Su cuenta está desactivada. Contacte al administrador.');
  }

  const token = jwt.sign(
    {
      sub: usuario.id,
      rol: usuario.rol,
      token_version: usuario.token_version,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );

  res.json({ datos: { token, usuario: datosUsuario(usuario) } });
});

export const me = asyncHandler(async (req, res) => {
  res.json({ datos: datosUsuario(req.usuario) });
});

export const registroPaciente = asyncHandler(async (req, res) => {
  const body = registroPacienteSchema.parse(req.body);
  const email = body.email.toLowerCase();

  if (await repo.auth.existeCedula(body.cedula)) {
    throw new ErrorApp(409, 'Ya existe una cuenta con esa cédula. Inicie sesión.');
  }
  if (await repo.auth.existeEmail(email)) {
    throw new ErrorApp(409, 'Ya existe un usuario con ese correo.');
  }

  const paciente = await repo.pacientes.crear({
    usuario: {
      email,
      cedula: body.cedula,
      password_hash: await bcrypt.hash(body.password, 10),
      nombre: body.nombre,
      telefono: body.telefono || null,
    },
    paciente: {
      medico_tratante_id: null,
      compartir_con_otros_medicos: false,
      fecha_nacimiento: body.fecha_nacimiento || null,
      telefono_contacto: body.telefono || null,
      creado_por: null,
    },
  });

  const usuario = await repo.auth.buscarUsuarioPorId(paciente.user_id);
  const token = jwt.sign(
    {
      sub: usuario.id,
      rol: usuario.rol,
      token_version: usuario.token_version,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );

  res.status(201).json({ datos: { token, usuario: datosUsuario(usuario) } });
});

export const register = asyncHandler(async (req, res) => {
  const datos = registroSchema.parse(req.body);
  const email = datos.email.toLowerCase();

  if (await repo.auth.existeEmail(email)) {
    throw new ErrorApp(409, 'Ya existe un usuario con ese correo.');
  }

  const usuario = await repo.auth.crearUsuario({
    email,
    password_hash: await bcrypt.hash(datos.password, 10),
    rol: datos.rol,
    nombre: datos.nombre,
    telefono: datos.telefono || null,
  });

  if (datos.rol === 'medico') {
    await repo.auth.crearMedico({
      user_id: usuario.id,
      especialidad: datos.especialidad || 'Cardiología',
      cedula_profesional: datos.cedula_profesional || null,
    });
  }

  const completo = await repo.auth.buscarUsuarioPorId(usuario.id);
  res.status(201).json({ datos: datosUsuario(completo) });
});
