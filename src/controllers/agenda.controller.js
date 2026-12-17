import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { medicoDe } from '../utils/acceso.js';
import { citaResumen } from '../utils/serializar.js';
import {
  esFechaValida,
  fechaDiaSQL,
  isoDesdeVenezuela,
  minutosDesdeMedianoche,
  sumarDiasFecha,
} from '../utils/fechas.js';
import { regenerarCuposMedico } from '../services/agenda.js';

const HORA_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const ESTADOS_AFECTADOS = ['apartada', 'confirmada', 'recordatorio_enviado'];

const medicoIdOpcional = z.string().uuid('Médico inválido.').optional();

const bloquePlantillaSchema = z.object({
  sede_id: z.string().uuid('Sede inválida.').optional(),
  dia_semana: z.coerce.number().int().min(0).max(6),
  hora_inicio: z.string().regex(HORA_REGEX, 'Hora de inicio inválida (HH:MM).'),
  hora_fin: z.string().regex(HORA_REGEX, 'Hora de fin inválida (HH:MM).'),
  duracion_slot_minutos: z.coerce
    .number()
    .int()
    .min(5, 'La duración mínima es de 5 minutos.')
    .max(480, 'La duración máxima es de 480 minutos.')
    .default(30),
});

const plantillaSchema = z.object({
  medico_id: medicoIdOpcional,
  sede_id: z.string().uuid('Sede inválida.').optional(),
  bloques: z.array(bloquePlantillaSchema).max(100),
});

const bloqueoSchema = z.object({
  medico_id: medicoIdOpcional,
  fecha_inicio: z.string().trim().min(1, 'La fecha de inicio es obligatoria.'),
  fecha_fin: z.string().trim().min(1, 'La fecha de fin es obligatoria.'),
  motivo: z.string().trim().max(300).optional().or(z.literal('')),
});

function esAdmin(usuario) {
  return usuario?.es_admin === true;
}

/**
 * Resuelve el médico objetivo de la operación:
 * - Un médico no administrador solo puede operar sobre su propia agenda.
 * - Un administrador o staff debe indicar `medico_id` (salvo que sea médico,
 *   en cuyo caso se usa la propia si no se indica otra).
 */
async function resolverMedico(req, medicoIdSolicitado) {
  const usuario = req.usuario;

  if (usuario.rol === 'medico' && !esAdmin(usuario)) {
    const propio = medicoDe(usuario);
    if (!propio) throw new ErrorApp(403, 'El usuario no tiene perfil de médico.');
    if (medicoIdSolicitado && String(medicoIdSolicitado) !== propio.id) {
      throw new ErrorApp(403, 'Solo puede configurar su propia agenda.');
    }
    return propio;
  }

  let medicoId = medicoIdSolicitado ? String(medicoIdSolicitado) : null;
  if (!medicoId && usuario.rol === 'medico') {
    const propio = medicoDe(usuario);
    if (propio) medicoId = propio.id;
  }
  if (!medicoId) {
    throw new ErrorApp(400, 'Debe indicar el médico (medico_id).');
  }

  const medico = await repo.medicos.buscarPorId(medicoId);
  if (!medico) throw new ErrorApp(404, 'Médico no encontrado.');
  return medico;
}

function validarBloques(bloques) {
  const porDia = new Map();
  for (const bloque of bloques) {
    const inicio = minutosDesdeMedianoche(bloque.hora_inicio);
    const fin = minutosDesdeMedianoche(bloque.hora_fin);
    if (fin <= inicio) {
      throw new ErrorApp(
        400,
        `La hora de fin (${bloque.hora_fin}) debe ser mayor que la hora de inicio (${bloque.hora_inicio}).`
      );
    }
    if (bloque.duracion_slot_minutos > fin - inicio) {
      throw new ErrorApp(
        400,
        'La duración del bloque no puede superar el rango horario definido.'
      );
    }
    if (!porDia.has(bloque.dia_semana)) porDia.set(bloque.dia_semana, []);
    porDia.get(bloque.dia_semana).push({ ...bloque, inicio, fin });
  }

  for (const [dia, tramos] of porDia) {
    tramos.sort((a, b) => a.inicio - b.inicio);
    for (let i = 1; i < tramos.length; i += 1) {
      if (tramos[i].inicio < tramos[i - 1].fin) {
        throw new ErrorApp(
          400,
          `Los horarios del día ${dia} se superponen (${tramos[i - 1].hora_inicio}-${tramos[i - 1].hora_fin} y ${tramos[i].hora_inicio}-${tramos[i].hora_fin}).`
        );
      }
    }
  }
}

export const obtenerDisponibilidad = asyncHandler(async (req, res) => {
  const medico = await resolverMedico(req, req.query.medico_id);
  const plantilla = await repo.disponibilidad.listarPlantilla(medico.id);
  res.json({ datos: plantilla });
});

export const guardarDisponibilidad = asyncHandler(async (req, res) => {
  const body = plantillaSchema.parse(req.body ?? {});
  const medico = await resolverMedico(req, body.medico_id);
  validarBloques(body.bloques);

  const actual = await repo.disponibilidad.listarPlantilla(medico.id);
  const sedeId =
    body.sede_id ??
    body.bloques.find((b) => b.sede_id)?.sede_id ??
    actual[0]?.sede_id ??
    (await repo.medicos.sedePrincipal(medico.id));

  if (body.bloques.length && !sedeId) {
    throw new ErrorApp(
      400,
      'El médico no tiene una sede asignada para generar la plantilla.'
    );
  }

  const plantilla = await repo.disponibilidad.reemplazarPlantilla(medico.id, {
    sedeId,
    bloques: body.bloques.map((bloque) => ({
      dia_semana: bloque.dia_semana,
      hora_inicio: bloque.hora_inicio,
      hora_fin: bloque.hora_fin,
      duracion_slot_minutos: bloque.duracion_slot_minutos,
      sede_id: bloque.sede_id ?? sedeId,
    })),
  });

  res.json({ datos: plantilla });
});

export const regenerarDisponibilidad = asyncHandler(async (req, res) => {
  const medicoIdSolicitado =
    req.body?.medico_id ?? req.query.medico_id ?? null;
  const medico = await resolverMedico(req, medicoIdSolicitado);
  const resultado = await regenerarCuposMedico(medico.id);
  res.json({
    datos: {
      ...resultado,
      mensaje: `Se eliminaron ${resultado.eliminados} cupo(s) disponible(s) futuro(s) y se generaron ${resultado.creados} nuevo(s).`,
    },
  });
});

export const listarBloqueos = asyncHandler(async (req, res) => {
  const medico = await resolverMedico(req, req.query.medico_id);
  const bloqueos = await repo.agendaBloqueos.listar({ medicoId: medico.id });
  res.json({ datos: bloqueos });
});

export const crearBloqueo = asyncHandler(async (req, res) => {
  const body = bloqueoSchema.parse(req.body ?? {});
  const medico = await resolverMedico(req, body.medico_id);

  if (!esFechaValida(body.fecha_inicio) || !esFechaValida(body.fecha_fin)) {
    throw new ErrorApp(
      400,
      'Fechas inválidas. Use el formato YYYY-MM-DD.'
    );
  }
  const fechaInicio = fechaDiaSQL(body.fecha_inicio);
  const fechaFin = fechaDiaSQL(body.fecha_fin);
  if (fechaFin < fechaInicio) {
    throw new ErrorApp(
      400,
      'La fecha de fin debe ser igual o posterior a la fecha de inicio.'
    );
  }

  const bloqueo = await repo.agendaBloqueos.crear({
    medico_id: medico.id,
    fecha_inicio: fechaInicio,
    fecha_fin: fechaFin,
    motivo: body.motivo || null,
    creado_por: req.usuario.id,
  });

  const desde = isoDesdeVenezuela(fechaInicio, '00:00');
  const hastaExclusivo = new Date(
    isoDesdeVenezuela(sumarDiasFecha(fechaFin, 1), '00:00')
  ).getTime();
  const hasta = new Date(hastaExclusivo - 1).toISOString();

  const citas = await repo.citas.listar({
    medicoId: medico.id,
    estados: ESTADOS_AFECTADOS,
    desde,
    hasta,
    soloReservadas: true,
  });

  res.status(201).json({
    datos: {
      bloqueo,
      citas_afectadas: citas.map((cita) => citaResumen(cita)),
    },
  });
});

export const eliminarBloqueo = asyncHandler(async (req, res) => {
  const bloqueo = await repo.agendaBloqueos.buscarPorId(req.params.id);
  if (!bloqueo) throw new ErrorApp(404, 'Bloqueo no encontrado.');

  if (req.usuario.rol === 'medico' && !esAdmin(req.usuario)) {
    const propio = medicoDe(req.usuario);
    if (!propio || bloqueo.medico_id !== propio.id) {
      throw new ErrorApp(403, 'Este bloqueo no pertenece a su agenda.');
    }
  }

  await repo.agendaBloqueos.eliminar(bloqueo.id);
  res.json({ datos: { id: bloqueo.id, eliminado: true } });
});
