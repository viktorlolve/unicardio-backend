import { z } from 'zod';
import { env } from '../config/env.js';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { medicoDe, pacienteDe, puedeVerPaciente } from '../utils/acceso.js';
import { citaLaboratorioResumen, citaResumen } from '../utils/serializar.js';
import { fechaHoraCitaTexto, notificar } from '../utils/notificaciones.js';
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

const cancelarSchema = z.object({
  motivo: z.string().trim().max(500).optional().or(z.literal('')),
});

const reagendarSchema = z.object({
  nueva_fecha_hora: z.string().trim().min(1, 'Debe indicar la nueva fecha y hora.'),
});

async function usuarioPacienteDeCita(cita) {
  if (!cita?.paciente_id) return null;
  if (cita.paciente?.user_id) return cita.paciente.user_id;
  const paciente = await repo.pacientes.buscarPorId(cita.paciente_id);
  return paciente?.user_id ?? null;
}

async function notificarPacienteCita(cita, payload) {
  const usuarioId = await usuarioPacienteDeCita(cita);
  if (!usuarioId) return;
  await notificar(usuarioId, payload);
}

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

  await notificarPacienteCita(actualizada, {
    tipo: 'cita_confirmada',
    titulo: 'Cita confirmada',
    mensaje: `Tu cita del ${fechaHoraCitaTexto(actualizada.fecha_hora)} fue confirmada.`,
    data: { cita_id: actualizada.id, ruta: '/paciente/citas' },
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

  const { motivo } = cancelarSchema.parse(req.body ?? {});
  const actualizada = await repo.citas.actualizar(cita.id, {
    estado: 'cancelada',
    hold_expira_en: null,
    updated_at: ahoraISO(),
  });

  await notificarPacienteCita(actualizada, {
    tipo: 'cita_cancelada',
    titulo: 'Cita cancelada',
    mensaje: motivo
      ? `Tu cita del ${fechaHoraCitaTexto(actualizada.fecha_hora)} fue cancelada. Motivo: ${motivo}`
      : `Tu cita del ${fechaHoraCitaTexto(actualizada.fecha_hora)} fue cancelada.`,
    data: { cita_id: actualizada.id, ruta: '/paciente/citas' },
  });

  res.json({ datos: citaResumen(actualizada) });
});

export const reagendar = asyncHandler(async (req, res) => {
  const cita = await repo.citas.buscarPorId(req.params.id);
  if (!cita) throw new ErrorApp(404, 'Cita no encontrada.');
  exigirCitaDelMedico(req.usuario, cita);

  if (!['apartada', 'confirmada', 'recordatorio_enviado'].includes(cita.estado)) {
    throw new ErrorApp(409, 'Esta cita ya no se puede reagendar.');
  }

  const { nueva_fecha_hora } = reagendarSchema.parse(req.body ?? {});
  const nuevaFecha = new Date(nueva_fecha_hora);
  if (Number.isNaN(nuevaFecha.getTime())) {
    throw new ErrorApp(400, 'Fecha y hora inválidas.');
  }
  if (nuevaFecha.getTime() <= Date.now()) {
    throw new ErrorApp(409, 'No se puede reagendar a un horario que ya pasó.');
  }
  const nuevaISO = nuevaFecha.toISOString();

  const bloqueos = await repo.agendaBloqueos.listar({ medicoId: cita.medico_id });
  const diaNuevo = fechaVenezuela(nuevaISO);
  if (
    bloqueos.some(
      (bloqueo) =>
        bloqueo.fecha_inicio <= diaNuevo && diaNuevo <= bloqueo.fecha_fin
    )
  ) {
    throw new ErrorApp(
      409,
      'El horario seleccionado está dentro de un bloqueo de agenda.'
    );
  }

  const cupoNuevo = await repo.citas.buscarPorFechaHora(cita.medico_id, nuevaISO);
  if (!cupoNuevo || cupoNuevo.estado !== 'disponible') {
    throw new ErrorApp(
      409,
      'El horario seleccionado ya no está disponible. Seleccione otro.'
    );
  }

  const ahora = ahoraISO();
  let estadoNuevo;
  let holdExpiraEn = null;
  let confirmadaPor = null;
  let confirmadaEn = null;

  if (cita.estado === 'apartada') {
    estadoNuevo = 'apartada';
    const holdVigente =
      cita.hold_expira_en && new Date(cita.hold_expira_en).getTime() > Date.now();
    holdExpiraEn = holdVigente
      ? cita.hold_expira_en
      : sumarMinutos(ahora, env.holdMinutos);
  } else {
    estadoNuevo = 'confirmada';
    confirmadaPor = cita.confirmada_por ?? req.usuario.id;
    confirmadaEn = cita.confirmada_en ?? ahora;
  }

  const actualizada = await repo.citas.reagendar({
    citaViejaId: cita.id,
    citaNuevaId: cupoNuevo.id,
    estadoNuevo,
    holdExpiraEn,
    confirmadaPor,
    confirmadaEn,
  });
  if (!actualizada) {
    throw new ErrorApp(
      409,
      'No se pudo reagendar la cita porque el cupo cambió de estado. Intente nuevamente.'
    );
  }

  await notificarPacienteCita(actualizada, {
    tipo: 'cita_reagendada',
    titulo: 'Cita reagendada',
    mensaje: `Tu cita fue reagendada para el ${fechaHoraCitaTexto(actualizada.fecha_hora)}.`,
    data: { cita_id: actualizada.id, ruta: '/paciente/citas' },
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

export const hoy = asyncHandler(async (req, res) => {
  const citasMedicas = await repo.citas.agendaHoy({
    medicoId:
      req.usuario.rol === 'medico' ? medicoDe(req.usuario)?.id : undefined,
  });

  const citasLaboratorio = await repo.citasLaboratorio.listar({
    fecha: fechaVenezuela(),
  });

  res.json({
    datos: {
      citas_medicas: citasMedicas.map((cita) => citaResumen(cita)),
      citas_laboratorio: citasLaboratorio.map((cita) => citaLaboratorioResumen(cita)),
    },
  });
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
