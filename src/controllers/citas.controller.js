import { z } from 'zod';
import { env } from '../config/env.js';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { medicoDe, pacienteDe, puedeVerPaciente } from '../utils/acceso.js';
import { citaResumen } from '../utils/serializar.js';
import {
  fechaVenezuela,
  isoDesdeVenezuela,
  mismoDiaVenezuela,
  ahoraISO,
  sumarMinutos,
} from '../utils/fechas.js';

const apartarSchema = z.object({
  motivo_consulta: z.string().trim().max(500).optional().or(z.literal('')),
});

function exigirCitaDelMedico(usuario, cita) {
  if (usuario.rol !== 'medico') return;
  const medico = medicoDe(usuario);
  if (!medico || cita.medico_id !== medico.id) {
    throw new ErrorApp(403, 'Esta cita no pertenece a su agenda.');
  }
}

function exigirCitaDelPaciente(usuario, cita) {
  if (usuario.rol !== 'paciente') return;
  const paciente = pacienteDe(usuario);
  if (!paciente || cita.paciente_id !== paciente.id) {
    throw new ErrorApp(403, 'Esta cita no le pertenece.');
  }
}

export const disponibles = asyncHandler(async (req, res) => {
  const { medico_id, sede_id, fecha, limite } = req.query;
  let citas = await repo.citas.disponibles({
    medicoId: medico_id ? String(medico_id) : undefined,
    sedeId: sede_id ? String(sede_id) : undefined,
  });

  if (fecha) {
    citas = citas.filter((c) => mismoDiaVenezuela(c.fecha_hora, String(fecha)));
  }

  const maximo = Math.min(Number(limite) || 200, 500);
  res.json({ datos: citas.slice(0, maximo).map((cita) => citaResumen(cita)) });
});

export const apartar = asyncHandler(async (req, res) => {
  const paciente = pacienteDe(req.usuario);
  if (!paciente) throw new ErrorApp(403, 'Solo los pacientes pueden apartar citas.');

  const cita = await repo.citas.buscarPorId(req.params.id);
  if (!cita) throw new ErrorApp(404, 'Cita no encontrada.');
  if (cita.estado !== 'disponible') {
    throw new ErrorApp(409, 'Este bloque ya no está disponible. Seleccione otro horario.');
  }
  if (new Date(cita.fecha_hora).getTime() < Date.now()) {
    throw new ErrorApp(409, 'No se puede apartar un horario que ya pasó.');
  }

  const { motivo_consulta } = apartarSchema.parse(req.body ?? {});
  const actualizada = await repo.citas.actualizar(cita.id, {
    estado: 'apartada',
    paciente_id: paciente.id,
    motivo_consulta: motivo_consulta || null,
    hold_expira_en: sumarMinutos(ahoraISO(), env.holdMinutos),
    updated_at: ahoraISO(),
  });

  res.json({
    datos: {
      cita: citaResumen(actualizada),
      mensaje: `Cita apartada. El bloque se mantiene reservado por ${env.holdMinutos} minutos hasta la confirmación.`,
      hold_expira_en: actualizada.hold_expira_en,
    },
  });
});

export const confirmar = asyncHandler(async (req, res) => {
  const cita = await repo.citas.buscarPorId(req.params.id);
  if (!cita) throw new ErrorApp(404, 'Cita no encontrada.');
  exigirCitaDelMedico(req.usuario, cita);

  if (cita.estado !== 'apartada') {
    throw new ErrorApp(409, 'Solo se pueden confirmar citas en estado "apartada".');
  }

  const ahora = ahoraISO();
  const actualizada = await repo.citas.actualizar(cita.id, {
    estado: 'confirmada',
    confirmada_por: req.usuario.id,
    confirmada_en: ahora,
    hold_expira_en: null,
    updated_at: ahora,
  });

  res.json({ datos: citaResumen(actualizada) });
});

export const cancelar = asyncHandler(async (req, res) => {
  const cita = await repo.citas.buscarPorId(req.params.id);
  if (!cita) throw new ErrorApp(404, 'Cita no encontrada.');
  exigirCitaDelPaciente(req.usuario, cita);
  exigirCitaDelMedico(req.usuario, cita);

  if (!['apartada', 'confirmada', 'recordatorio_enviado'].includes(cita.estado)) {
    throw new ErrorApp(409, 'Esta cita ya no se puede cancelar.');
  }

  if (req.usuario.rol === 'medico' && cita.paciente_id) {
    const paciente = await repo.pacientes.buscarPorId(cita.paciente_id);
    if (paciente && !puedeVerPaciente(req.usuario, paciente)) {
      throw new ErrorApp(403, 'No tiene permiso sobre esta cita.');
    }
  }

  const actualizada = await repo.citas.actualizar(cita.id, {
    estado: 'cancelada',
    hold_expira_en: null,
    updated_at: ahoraISO(),
  });

  res.json({ datos: citaResumen(actualizada) });
});

export const completar = asyncHandler(async (req, res) => {
  const cita = await repo.citas.buscarPorId(req.params.id);
  if (!cita) throw new ErrorApp(404, 'Cita no encontrada.');
  exigirCitaDelMedico(req.usuario, cita);

  if (!['confirmada', 'recordatorio_enviado'].includes(cita.estado)) {
    throw new ErrorApp(409, 'Solo se pueden completar citas confirmadas.');
  }

  const actualizada = await repo.citas.actualizar(cita.id, {
    estado: 'completada',
    updated_at: ahoraISO(),
  });
  res.json({ datos: citaResumen(actualizada) });
});

export const noAsistio = asyncHandler(async (req, res) => {
  const cita = await repo.citas.buscarPorId(req.params.id);
  if (!cita) throw new ErrorApp(404, 'Cita no encontrada.');
  exigirCitaDelMedico(req.usuario, cita);

  if (!['confirmada', 'recordatorio_enviado', 'apartada'].includes(cita.estado)) {
    throw new ErrorApp(409, 'No se puede marcar inasistencia en esta cita.');
  }

  const actualizada = await repo.citas.actualizar(cita.id, {
    estado: 'no_asistio',
    hold_expira_en: null,
    updated_at: ahoraISO(),
  });
  res.json({ datos: citaResumen(actualizada) });
});

export const mias = asyncHandler(async (req, res) => {
  const paciente = pacienteDe(req.usuario);
  if (!paciente) throw new ErrorApp(403, 'Solo los pacientes tienen citas propias.');

  const citas = await repo.citas.listar({ pacienteId: paciente.id });
  res.json({ datos: citas.map((cita) => citaResumen(cita)) });
});

export const agenda = asyncHandler(async (req, res) => {
  const fecha = String(req.query.fecha || fechaVenezuela());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    throw new ErrorApp(400, 'Fecha inválida. Use el formato YYYY-MM-DD.');
  }

  let medicoId = req.query.medico_id ? String(req.query.medico_id) : null;

  if (req.usuario.rol === 'medico') {
    const medico = medicoDe(req.usuario);
    if (!medico) throw new ErrorApp(403, 'El usuario no tiene perfil de médico.');
    medicoId = medico.id;
  }

  const inicio = isoDesdeVenezuela(fecha, '00:00');
  const fin = new Date(new Date(inicio).getTime() + 24 * 3_600_000 - 1).toISOString();

  const citas = await repo.citas.listar({
    medicoId: medicoId || undefined,
    desde: inicio,
    hasta: fin,
    soloReservadas: true,
  });

  const resumen = citas.reduce(
    (acc, cita) => {
      acc.total += 1;
      acc[cita.estado] = (acc[cita.estado] || 0) + 1;
      return acc;
    },
    { total: 0 }
  );

  res.json({
    datos: { fecha, citas: citas.map((cita) => citaResumen(cita)), resumen },
  });
});
