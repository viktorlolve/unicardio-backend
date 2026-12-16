import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  exigirPacienteVisible,
  medicoDe,
  pacientesVisibles,
} from '../utils/acceso.js';
import { tratamientoResumen } from '../utils/serializar.js';

const crearSchema = z.object({
  paciente_id: z.string().uuid('Paciente inválido.'),
  nombre_tratamiento: z.string().trim().min(3, 'El nombre es obligatorio.').max(160),
  descripcion: z.string().trim().max(2000).optional().or(z.literal('')),
  fecha_inicio: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de inicio inválida.'),
  duracion_estimada_texto: z.string().trim().max(80).optional().or(z.literal('')),
  estado: z.enum(['activo', 'finalizado', 'suspendido']).optional(),
  recomendaciones_proxima_consulta: z.string().trim().max(2000).optional().or(z.literal('')),
});

const actualizarSchema = z.object({
  nombre_tratamiento: z.string().trim().min(3).max(160).optional(),
  descripcion: z.string().trim().max(2000).optional().or(z.literal('')),
  fecha_inicio: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de inicio inválida.')
    .optional(),
  duracion_estimada_texto: z.string().trim().max(80).optional().or(z.literal('')),
  estado: z.enum(['activo', 'finalizado', 'suspendido']).optional(),
  recomendaciones_proxima_consulta: z.string().trim().max(2000).optional().or(z.literal('')),
});

export const listar = asyncHandler(async (req, res) => {
  let pacienteId = req.query.paciente_id ? String(req.query.paciente_id) : null;

  if (req.usuario.rol === 'paciente') {
    const propios = await pacientesVisibles(req.usuario);
    pacienteId = propios[0]?.id ?? null;
    if (!pacienteId) throw new ErrorApp(404, 'No se encontró un perfil de paciente.');
  }

  let tratamientos;
  if (pacienteId) {
    const paciente = await repo.pacientes.buscarPorId(pacienteId);
    exigirPacienteVisible(req.usuario, paciente);
    tratamientos = await repo.tratamientos.listar({ pacienteId: paciente.id });
  } else {
    const visibles = await pacientesVisibles(req.usuario);
    tratamientos = await repo.tratamientos.listar({
      pacienteIds: visibles.map((p) => p.id),
    });
  }

  res.json({ datos: tratamientos.map((t) => tratamientoResumen(t)) });
});

export const activo = asyncHandler(async (req, res) => {
  const paciente = (await pacientesVisibles(req.usuario))[0];
  if (!paciente) throw new ErrorApp(404, 'No se encontró un perfil de paciente.');

  const activos = await repo.tratamientos.listar({
    pacienteId: paciente.id,
    estado: 'activo',
  });

  res.json({ datos: activos.map((t) => tratamientoResumen(t)) });
});

export const crear = asyncHandler(async (req, res) => {
  const body = crearSchema.parse(req.body);
  const paciente = await repo.pacientes.buscarPorId(body.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const medico = medicoDe(req.usuario);
  if (!medico) throw new ErrorApp(403, 'Solo los médicos pueden crear tratamientos.');

  const tratamiento = await repo.tratamientos.crear({
    paciente_id: paciente.id,
    medico_id: medico.id,
    nombre_tratamiento: body.nombre_tratamiento,
    descripcion: body.descripcion || null,
    fecha_inicio: body.fecha_inicio,
    duracion_estimada_texto: body.duracion_estimada_texto || null,
    estado: body.estado || 'activo',
    recomendaciones_proxima_consulta: body.recomendaciones_proxima_consulta || null,
    creado_por: req.usuario.id,
  });

  res.status(201).json({ datos: tratamientoResumen(tratamiento) });
});

export const actualizar = asyncHandler(async (req, res) => {
  const tratamiento = await repo.tratamientos.buscarPorId(req.params.id);
  if (!tratamiento) throw new ErrorApp(404, 'Tratamiento no encontrado.');

  const paciente = await repo.pacientes.buscarPorId(tratamiento.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);
  const medico = medicoDe(req.usuario);
  if (!medico) throw new ErrorApp(403, 'Solo los médicos pueden modificar tratamientos.');

  const body = actualizarSchema.parse(req.body);
  const cambios = {};
  for (const campo of [
    'nombre_tratamiento',
    'descripcion',
    'fecha_inicio',
    'duracion_estimada_texto',
    'estado',
    'recomendaciones_proxima_consulta',
  ]) {
    if (body[campo] !== undefined) cambios[campo] = body[campo] || null;
  }

  const actualizado = await repo.tratamientos.actualizar(tratamiento.id, cambios);
  res.json({ datos: tratamientoResumen(actualizado) });
});
