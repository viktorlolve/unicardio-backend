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
  // --- Campos nuevos de registro de paciente ---
  tratamiento_honorifico: z
    .string()
    .trim()
    .max(30)
    .optional()
    .or(z.literal('')),
  genero: z
    .enum(['Hombre', 'Mujer', 'Prefiero no decirlo'])
    .optional()
    .nullable(),
  direccion: z
    .string()
    .trim()
    .max(200)
    .optional()
    .or(z.literal('')),
  sector_ocupacional: z
    .string()
    .trim()
    .max(120)
    .optional()
    .or(z.literal('')),
  alergias: z
    .array(
      z.object({
        id: z.number().optional(),
        a_que: z.string().trim().max(60).optional().or(z.literal('')),
        a_que_otro: z.string().trim().max(60).optional().or(z.literal('')),
        que_le_pasa: z.string().trim().max(60).optional().or(z.literal('')),
        que_le_pasa_otro: z.string().trim().max(60).optional().or(z.literal('')),
        gravedad: z
          .enum(['leve', 'moderada', 'grave'])
          .optional()
          .or(z.literal('')),
      })
    )
    .optional()
    .default([]),
  cirugias: z
    .array(
      z.object({
        id: z.number().optional(),
        operacion: z.string().trim().max(120).optional().or(z.literal('')),
        cuando: z.string().trim().max(40).optional().or(z.literal('')),
        notas: z.string().trim().max(300).optional().or(z.literal('')),
      })
    )
    .optional()
    .default([]),
});

export const login = asyncHandler(async (req, res) => {
  const body = loginSchema.parse(req.body);
  const identificador = body.identificador || body.email;
  const usuario = await repo.auth.buscarUsuarioPorIdentificador(identificador);

  if (!usuario) {
    throw new ErrorApp(401, 'Correo/cédula o contraseña incorrectos.');
  }

  if (usuario.cuenta_activada === false) {
    throw new ErrorApp(
      403,
      'Esta cuenta aún no fue activada. Active su cuenta con su cédula y una contraseña nueva.'
    );
  }

  if (!usuario.password_hash) {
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

const activarCuentaSchema = z.object({
  cedula: z
    .string()
    .trim()
    .transform(normalizarCedula)
    .refine(cedulaValida, 'Cédula inválida. Use el formato V12345678 o E12345678.'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres.'),
  email: z.string().trim().email('Correo electrónico inválido.').optional().or(z.literal('')),
});

export const activarCuenta = asyncHandler(async (req, res) => {
  const body = activarCuentaSchema.parse(req.body);
  const email = body.email?.toLowerCase() || null;

  const usuario = await repo.auth.buscarUsuarioPorCedulaSinActivar(body.cedula);
  if (!usuario) {
    const existente = await repo.auth.buscarUsuarioPorCedula(body.cedula);
    if (existente) {
      throw new ErrorApp(
        409,
        'Esta cuenta ya fue activada. Puede iniciar sesión con su cédula y contraseña.'
      );
    }
    throw new ErrorApp(
      404,
      'No se encontró una ficha pendiente de activación con esa cédula. Verifique el número o regístrese primero.'
    );
  }

  if (
    email &&
    (usuario.email || '').toLowerCase() !== email &&
    (await repo.auth.existeEmail(email))
  ) {
    throw new ErrorApp(409, 'Ya existe un usuario con ese correo.');
  }

  const activado = await repo.auth.activarCuenta(usuario.id, {
    password_hash: await bcrypt.hash(body.password, 10),
    email,
  });
  if (!activado) {
    throw new ErrorApp(409, 'Esta cuenta ya fue activada. Puede iniciar sesión.');
  }

  res.json({
    datos: {
      mensaje: 'Cuenta activada correctamente. Ya puede iniciar sesión con su cédula y contraseña.',
      usuario: datosUsuario(activado),
    },
  });
});

export const registroPaciente = asyncHandler(async (req, res) => {
  const body = registroPacienteSchema.parse(req.body);
  const email = body.email.toLowerCase();

  const usuarioExistente = await repo.auth.buscarUsuarioPorCedula(body.cedula);
  if (usuarioExistente) {
    if (usuarioExistente.cuenta_activada === false) {
      throw new ErrorApp(
        409,
        'Ya tienes una ficha en la unidad. Activa tu cuenta para iniciar sesión.'
      );
    }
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
      // Campos nuevos de identificación del usuario
      tratamiento_honorifico: body.tratamiento_honorifico || null,
      genero: body.genero || null,
      direccion: body.direccion || null,
    },
    paciente: {
      medico_tratante_id: null,
      compartir_con_otros_medicos: false,
      fecha_nacimiento: body.fecha_nacimiento || null,
      telefono_contacto: body.telefono || null,
      creado_por: null,
      // Campos nuevos de ficha clínica del paciente
      sector_ocupacional: body.sector_ocupacional || null,
      alergias: body.alergias ?? [],
      cirugias: body.cirugias ?? [],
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
