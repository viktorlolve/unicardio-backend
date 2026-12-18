import bcrypt from 'bcryptjs';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  exigirMedicoTratante,
  exigirPacienteVisible,
  medicoDe,
  pacientesVisibles,
} from '../utils/acceso.js';
import { resolverUrlDocumento } from '../services/storage.js';
import {
  citaResumen,
  conversacionResumen,
  documentoResumen,
  examenResumen,
  pacienteResumen,
  tratamientoResumen,
} from '../utils/serializar.js';
import { cedulaValida, normalizarCedula } from '../utils/cedula.js';

const preRegistroSchema = z.object({
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(120),
  cedula: z
    .string()
    .trim()
    .transform(normalizarCedula)
    .refine(cedulaValida, 'Cédula inválida. Use el formato V12345678 o E12345678.'),
  telefono: z.string().trim().max(40).optional().or(z.literal('')),
  email: z.string().trim().email('Correo electrónico inválido.').optional().or(z.literal('')),
});

const crearSchema = z.object({
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(120),
  email: z.string().trim().email('Correo electrónico inválido.'),
  cedula: z.string().trim().max(20).optional().or(z.literal('')),
  telefono_contacto: z.string().trim().max(40).optional().or(z.literal('')),
  fecha_nacimiento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de nacimiento inválida.')
    .optional()
    .or(z.literal('')),
  medico_tratante_id: z.string().uuid('Médico tratante inválido.').optional(),
  compartir_con_otros_medicos: z.boolean().optional(),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres.').optional(),
});

const actualizarSchema = z.object({
  telefono_contacto: z.string().trim().max(40).optional().or(z.literal('')),
  fecha_nacimiento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de nacimiento inválida.')
    .optional()
    .or(z.literal('')),
  medico_tratante_id: z.string().uuid('Médico tratante inválido.').optional(),
});

const compartirSchema = z.object({
  compartir: z.boolean({ message: 'El valor debe ser booleano.' }),
});

const historiaClinicaSchema = z.object({
  tipo_sangre: z.string().trim().max(20).optional().or(z.literal('')),
  alergias: z.string().trim().max(2000).optional().or(z.literal('')),
  antecedentes_personales: z
    .string()
    .trim()
    .max(4000)
    .optional()
    .or(z.literal('')),
  antecedentes_familiares: z
    .string()
    .trim()
    .max(4000)
    .optional()
    .or(z.literal('')),
  factores_riesgo: z
    .array(z.string().trim().min(1).max(80))
    .max(50, 'Demasiados factores de riesgo.')
    .optional(),
});

async function expediente(paciente, usuario = null) {
  const esPaciente = usuario?.rol === 'paciente';
  const [citas, documentos, tratamientos, examenes, conversacion] = await Promise.all([
    repo.citas.listar({ pacienteId: paciente.id }),
    repo.documentos.listar({ pacienteId: paciente.id }),
    repo.tratamientos.listar({ pacienteId: paciente.id }),
    repo.laboratorio.listarEstudios({
      pacienteId: paciente.id,
      soloVisibles: esPaciente,
    }),
    repo.conversaciones.buscarPorPaciente(paciente.id),
  ]);

  const citasOrdenadas = citas
    .slice()
    .sort((a, b) => new Date(b.fecha_hora) - new Date(a.fecha_hora));
  const tratamientosOrdenados = tratamientos
    .slice()
    .sort((a, b) => new Date(b.fecha_inicio) - new Date(a.fecha_inicio));

  return {
    ...pacienteResumen(paciente),
    citas: citasOrdenadas.map(citaResumen),
    documentos: await Promise.all(
      documentos.map(async (documento) =>
        documentoResumen({
          ...documento,
          url: await resolverUrlDocumento(documento.url),
        })
      )
    ),
    tratamientos: tratamientosOrdenados.map(tratamientoResumen),
    examenes: examenes.map(examenResumen),
    conversacion: conversacion ? conversacionResumen(conversacion) : null,
  };
}

export const listar = asyncHandler(async (req, res) => {
  const busqueda = String(req.query.q || '').trim().toLowerCase();
  const busquedaCedula = normalizarCedula(req.query.q || '');
  let pacientes = await pacientesVisibles(req.usuario);

  if (busqueda) {
    pacientes = pacientes.filter((paciente) => {
      const resumen = pacienteResumen(paciente);
      return (
        resumen.nombre.toLowerCase().includes(busqueda) ||
        (resumen.email || '').toLowerCase().includes(busqueda) ||
        (busquedaCedula ? resumen.cedula === busquedaCedula : false)
      );
    });
  }

  const datos = pacientes
    .map((paciente) => pacienteResumen(paciente))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  res.json({ datos });
});

export const crear = asyncHandler(async (req, res) => {
  const body = crearSchema.parse(req.body);
  const email = body.email.toLowerCase();
  const cedula = body.cedula ? normalizarCedula(body.cedula) : null;

  if (cedula && !cedulaValida(cedula)) {
    throw new ErrorApp(400, 'Cédula inválida. Use el formato V12345678 o E12345678.');
  }

  if (await repo.auth.existeEmail(email)) {
    throw new ErrorApp(409, 'Ya existe un usuario con ese correo.');
  }
  if (cedula && (await repo.auth.existeCedula(cedula))) {
    throw new ErrorApp(409, 'Ya existe un usuario con esa cédula.');
  }

  const medicoActual = medicoDe(req.usuario);
  let tratanteId = body.medico_tratante_id ?? null;
  if (!tratanteId && req.usuario.rol === 'medico') {
    tratanteId = medicoActual?.id ?? null;
  }

  if (tratanteId && !(await repo.medicos.existe(tratanteId))) {
    throw new ErrorApp(400, 'Debe seleccionar un médico tratante válido.');
  }

  const passwordTemporal = body.password || `Unicardio-${randomInt(1000, 9999)}`;

  const paciente = await repo.pacientes.crear({
    usuario: {
      email,
      cedula,
      password_hash: await bcrypt.hash(passwordTemporal, 10),
      nombre: body.nombre,
      telefono: body.telefono_contacto || null,
    },
    paciente: {
      medico_tratante_id: tratanteId,
      compartir_con_otros_medicos: body.compartir_con_otros_medicos ?? false,
      fecha_nacimiento: body.fecha_nacimiento || null,
      telefono_contacto: body.telefono_contacto || null,
      creado_por: req.usuario.id,
    },
  });

  res.status(201).json({
    datos: {
      paciente: pacienteResumen(paciente),
      credenciales: {
        email,
        password_temporal: body.password ? null : passwordTemporal,
      },
    },
  });
});

export const preRegistro = asyncHandler(async (req, res) => {
  const body = preRegistroSchema.parse(req.body);
  const email = body.email?.toLowerCase() || null;

  if (email && (await repo.auth.existeEmail(email))) {
    throw new ErrorApp(409, 'Ya existe un usuario con ese correo.');
  }
  if (await repo.auth.existeCedula(body.cedula)) {
    throw new ErrorApp(
      409,
      'Ya existe una ficha con esa cédula. Si el paciente no ha activado su cuenta, pídale que lo haga desde /activar-cuenta.'
    );
  }

  const usuario = await repo.auth.crearUsuarioPreRegistro({
    email,
    cedula: body.cedula,
    nombre: body.nombre,
    telefono: body.telefono || null,
  });

  const paciente = await repo.pacientes.crear({
    usuarioId: usuario.id,
    paciente: {
      medico_tratante_id: null,
      compartir_con_otros_medicos: false,
      fecha_nacimiento: null,
      telefono_contacto: body.telefono || null,
      creado_por: req.usuario.id,
    },
  });

  res.status(201).json({
    datos: {
      paciente: pacienteResumen(paciente),
      usuario: {
        id: usuario.id,
        cedula: usuario.cedula,
        email: usuario.email,
        cuenta_activada: usuario.cuenta_activada,
      },
      mensaje: 'Ficha pre-registrada. El paciente debe activar su cuenta para acceder al portal.',
    },
  });
});

export const detalle = asyncHandler(async (req, res) => {
  const paciente = await repo.pacientes.buscarPorId(req.params.id);
  exigirPacienteVisible(req.usuario, paciente);
  res.json({ datos: await expediente(paciente, req.usuario) });
});

export const miPerfil = asyncHandler(async (req, res) => {
  const paciente = await repo.pacientes.buscarPorUsuario(req.usuario.id);
  if (!paciente) throw new ErrorApp(404, 'No se encontró un perfil de paciente.');
  res.json({ datos: await expediente(paciente, req.usuario) });
});

export const actualizar = asyncHandler(async (req, res) => {
  const paciente = await repo.pacientes.buscarPorId(req.params.id);
  exigirPacienteVisible(req.usuario, paciente);
  const body = actualizarSchema.parse(req.body);

  if (body.medico_tratante_id) {
    if (req.usuario.rol !== 'staff') {
      throw new ErrorApp(403, 'Solo el personal administrativo puede cambiar el médico tratante.');
    }
    if (!(await repo.medicos.existe(body.medico_tratante_id))) {
      throw new ErrorApp(400, 'Médico tratante inválido.');
    }
  }

  const cambios = {};
  if (body.medico_tratante_id) cambios.medico_tratante_id = body.medico_tratante_id;
  if (body.telefono_contacto !== undefined) {
    cambios.telefono_contacto = body.telefono_contacto || null;
  }
  if (body.fecha_nacimiento !== undefined) {
    cambios.fecha_nacimiento = body.fecha_nacimiento || null;
  }

  const actualizado = await repo.pacientes.actualizar(paciente.id, cambios);
  res.json({ datos: pacienteResumen(actualizado) });
});

export const compartirHistorial = asyncHandler(async (req, res) => {
  const paciente = await repo.pacientes.buscarPorId(req.params.id);
  if (!paciente) throw new ErrorApp(404, 'Paciente no encontrado.');
  exigirMedicoTratante(req.usuario, paciente);

  const { compartir } = compartirSchema.parse(req.body);
  const actualizado = await repo.pacientes.actualizar(paciente.id, {
    compartir_con_otros_medicos: compartir,
  });

  res.json({ datos: pacienteResumen(actualizado) });
});

/** Bloquea la ficha técnica al rol paciente incluso si la ruta se amplía. */
function exigirFichaMedica(usuario) {
  if (usuario?.rol === 'paciente') {
    throw new ErrorApp(403, 'La ficha clínica no está disponible para pacientes.');
  }
}

export const obtenerHistoriaClinica = asyncHandler(async (req, res) => {
  exigirFichaMedica(req.usuario);
  const paciente = await repo.pacientes.buscarPorId(req.params.id);
  exigirPacienteVisible(req.usuario, paciente);

  const ficha = await repo.pacientes.buscarHistoriaClinica(paciente.id);
  res.json({ datos: ficha });
});

export const guardarHistoriaClinica = asyncHandler(async (req, res) => {
  exigirFichaMedica(req.usuario);
  const paciente = await repo.pacientes.buscarPorId(req.params.id);
  exigirPacienteVisible(req.usuario, paciente);

  const body = historiaClinicaSchema.parse(req.body);
  const actual = await repo.pacientes.buscarHistoriaClinica(paciente.id);

  const datos = {
    tipo_sangre:
      body.tipo_sangre !== undefined
        ? body.tipo_sangre || null
        : actual?.tipo_sangre ?? null,
    alergias:
      body.alergias !== undefined ? body.alergias || null : actual?.alergias ?? null,
    antecedentes_personales:
      body.antecedentes_personales !== undefined
        ? body.antecedentes_personales || null
        : actual?.antecedentes_personales ?? null,
    antecedentes_familiares:
      body.antecedentes_familiares !== undefined
        ? body.antecedentes_familiares || null
        : actual?.antecedentes_familiares ?? null,
    factores_riesgo:
      body.factores_riesgo !== undefined
        ? body.factores_riesgo
        : actual?.factores_riesgo ?? [],
  };

  const ficha = await repo.pacientes.guardarHistoriaClinica(
    paciente.id,
    datos,
    req.usuario.id
  );
  res.json({ datos: ficha });
});

export const historial = asyncHandler(async (req, res) => {
  exigirFichaMedica(req.usuario);
  const paciente = await repo.pacientes.buscarPorId(req.params.id);
  exigirPacienteVisible(req.usuario, paciente);

  const [ficha, estudios, tratamientos] = await Promise.all([
    repo.pacientes.buscarHistoriaClinica(paciente.id),
    repo.laboratorio.listarEstudios({ pacienteId: paciente.id }),
    repo.tratamientos.listar({ pacienteId: paciente.id }),
  ]);

  res.json({
    datos: {
      paciente: pacienteResumen(paciente),
      historia_clinica_base: ficha,
      estudios: estudios.map(examenResumen),
      tratamientos: tratamientos
        .slice()
        .sort((a, b) => new Date(b.fecha_inicio) - new Date(a.fecha_inicio))
        .map(tratamientoResumen),
    },
  });
});
