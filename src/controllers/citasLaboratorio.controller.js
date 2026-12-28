import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { pacienteDe } from '../utils/acceso.js';
import { citaLaboratorioResumen } from '../utils/serializar.js';
import { esFechaValida, fechaVenezuela } from '../utils/fechas.js';
import { notificar } from '../utils/notificaciones.js';
import {
  CUPO_LABORATORIO_MAXIMO,
  buscarProximoDiaConCupo,
  crearBloqueoLaboratorio,
  disponibilidadLaboratorioDelMes,
  eliminarBloqueoLaboratorio,
  estadoDiaConDatos,
  guardarCupoMaximoDiario,
  guardarDiasAtencion,
  listarBloqueosLaboratorio,
  obtenerBloqueosLaboratorio,
  obtenerCupoMaximoDiario,
  obtenerDiasAtencion,
  resumenConfiguracionLaboratorio,
} from '../services/laboratorio.js';

const fechaSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida. Use el formato YYYY-MM-DD.');

const crearSchema = z.object({
  fecha: fechaSchema,
});

const estadoSchema = z.object({
  estado: z.enum(['confirmada', 'cancelada', 'completada', 'no_asistio'], {
    message: 'Estado de cita de laboratorio inválido.',
  }),
});

const configuracionSchema = z
  .object({
    cupo_maximo_diario: z.coerce
      .number()
      .int('El cupo máximo diario debe ser un número entero.')
      .min(0, 'El cupo máximo diario no puede ser negativo.')
      .max(
        CUPO_LABORATORIO_MAXIMO,
        `El cupo máximo diario no puede superar ${CUPO_LABORATORIO_MAXIMO}.`
      )
      .optional(),
    dias_atencion: z
      .array(
        z.coerce
          .number()
          .int('Los días de atención deben ser números enteros.')
          .min(0, 'Día de atención inválido.')
          .max(6, 'Día de atención inválido.')
      )
      .min(1, 'Seleccione al menos un día de atención.')
      .max(7, 'Solo existen siete días de la semana.')
      .optional(),
  })
  .refine(
    (valor) =>
      valor.cupo_maximo_diario !== undefined ||
      valor.dias_atencion !== undefined,
    { message: 'Debe indicar el cupo diario o los días de atención.' }
  );

const bloqueoSchema = z.object({
  fecha_inicio: fechaSchema,
  fecha_fin: fechaSchema,
  motivo: z.string().trim().max(300).optional().or(z.literal('')),
});

const reagendarSchema = z.object({
  fecha: fechaSchema,
});

const cancelarSchema = z.object({
  motivo: z.string().trim().max(300).optional().or(z.literal('')),
});

function fechaLegible(fecha) {
  const [anio, mes, dia] = String(fecha).split('-');
  return `${dia}/${mes}/${anio}`;
}

async function cargarConfiguracionDia() {
  const [cupo, diasAtencion, bloqueos] = await Promise.all([
    obtenerCupoMaximoDiario(),
    obtenerDiasAtencion(),
    obtenerBloqueosLaboratorio(),
  ]);
  return { cupo, diasAtencion, bloqueos };
}

function errorDiaNoHabilitado(fecha, estado, proximo) {
  const motivo = estado.motivo_cierre ?? 'no_laborable';
  const detalle =
    motivo === 'bloqueado'
      ? `La fecha ${fechaLegible(fecha)} está bloqueada para laboratorio.`
      : `El laboratorio no atiende el ${fechaLegible(fecha)}.`;
  const mensaje = proximo
    ? `${detalle} Próximo día con cupo: ${proximo}.`
    : detalle;
  return new ErrorApp(409, mensaje, {
    fecha,
    motivo,
    proximo_dia_con_cupo: proximo,
  });
}

async function notificarPacienteCitaLaboratorio(cita, datos) {
  const usuarioId = cita?.paciente?.user_id;
  if (!usuarioId) return;
  await notificar(usuarioId, {
    ...datos,
    data: { cita_id: cita.id, ruta: '/paciente/citas' },
  });
}

export const disponibilidad = asyncHandler(async (req, res) => {
  const detalle = String(req.query.detalle ?? '') === '1';
  const datos = await disponibilidadLaboratorioDelMes(req.query.mes, {
    detalle,
  });
  res.json({ datos });
});

export const obtenerConfiguracion = asyncHandler(async (req, res) => {
  res.json({ datos: await resumenConfiguracionLaboratorio() });
});

export const guardarConfiguracion = asyncHandler(async (req, res) => {
  const body = configuracionSchema.parse(req.body ?? {});
  if (body.cupo_maximo_diario !== undefined) {
    await guardarCupoMaximoDiario(body.cupo_maximo_diario);
  }
  if (body.dias_atencion !== undefined) {
    await guardarDiasAtencion(body.dias_atencion);
  }
  res.json({ datos: await resumenConfiguracionLaboratorio() });
});

export const listarBloqueos = asyncHandler(async (_req, res) => {
  const bloqueos = await listarBloqueosLaboratorio();
  res.json({ datos: bloqueos });
});

export const crearBloqueo = asyncHandler(async (req, res) => {
  const body = bloqueoSchema.parse(req.body ?? {});
  if (!esFechaValida(body.fecha_inicio) || !esFechaValida(body.fecha_fin)) {
    throw new ErrorApp(400, 'Fechas inválidas. Use el formato YYYY-MM-DD.');
  }
  if (body.fecha_fin < body.fecha_inicio) {
    throw new ErrorApp(
      400,
      'La fecha de fin debe ser igual o posterior a la fecha de inicio.'
    );
  }

  const bloqueo = await crearBloqueoLaboratorio({
    fecha_inicio: body.fecha_inicio,
    fecha_fin: body.fecha_fin,
    motivo: body.motivo || null,
    creado_por: req.usuario.id,
  });

  const citas = await repo.citasLaboratorio.listar({
    desde: body.fecha_inicio,
    hasta: body.fecha_fin,
  });
  const afectadas = citas.filter((cita) => cita.estado === 'confirmada');

  res.status(201).json({
    datos: {
      bloqueo,
      citas_afectadas: afectadas.map((cita) => citaLaboratorioResumen(cita)),
    },
  });
});

export const eliminarBloqueo = asyncHandler(async (req, res) => {
  const eliminado = await eliminarBloqueoLaboratorio(req.params.id);
  if (!eliminado) throw new ErrorApp(404, 'Bloqueo no encontrado.');
  res.json({ datos: { id: req.params.id, eliminado: true } });
});

export const crear = asyncHandler(async (req, res) => {
  const paciente = pacienteDe(req.usuario);
  if (!paciente) {
    throw new ErrorApp(403, 'Solo los pacientes pueden solicitar citas de laboratorio.');
  }

  const { fecha } = crearSchema.parse(req.body ?? {});
  if (!esFechaValida(fecha)) {
    throw new ErrorApp(400, 'Fecha inválida.');
  }
  if (fecha < fechaVenezuela()) {
    throw new ErrorApp(
      400,
      'No se puede agendar una cita de laboratorio en una fecha pasada.'
    );
  }

  const { cupo, diasAtencion, bloqueos } = await cargarConfiguracionDia();
  const estado = estadoDiaConDatos(fecha, diasAtencion, bloqueos);
  if (!estado.habilitado) {
    const proximo = await buscarProximoDiaConCupo(fecha, cupo, {
      diasAtencion,
      bloqueos,
    });
    throw errorDiaNoHabilitado(fecha, estado, proximo);
  }

  const resultado = await repo.citasLaboratorio.crearConCupo(
    {
      paciente_id: paciente.id,
      fecha,
      creado_por: req.usuario.id,
    },
    cupo
  );

  if (!resultado.creada) {
    const proximo = await buscarProximoDiaConCupo(fecha, cupo, {
      diasAtencion,
      bloqueos,
    });
    const mensaje = proximo
      ? `No hay cupo de laboratorio disponible para el ${fecha}. Próximo día con cupo: ${proximo}.`
      : `No hay cupo de laboratorio disponible para el ${fecha}.`;
    throw new ErrorApp(409, mensaje, {
      fecha,
      proximo_dia_con_cupo: proximo,
    });
  }

  const cita = await repo.citasLaboratorio.buscarPorId(resultado.id);
  const conteos = await repo.citasLaboratorio.contarPorFechas(fecha, fecha);
  const cuposRestantes = Math.max(0, cupo - (conteos[fecha] ?? 0));

  res.status(201).json({
    datos: {
      cita: citaLaboratorioResumen(cita),
      mensaje: `Cita de laboratorio confirmada para el ${fecha}.`,
      cupos_restantes: cuposRestantes,
    },
  });
});

export const mias = asyncHandler(async (req, res) => {
  const paciente = pacienteDe(req.usuario);
  if (!paciente) {
    throw new ErrorApp(403, 'Solo los pacientes tienen citas de laboratorio propias.');
  }

  const citas = await repo.citasLaboratorio.listar({ pacienteId: paciente.id });
  res.json({ datos: citas.map((cita) => citaLaboratorioResumen(cita)) });
});

export const listarPorFecha = asyncHandler(async (req, res) => {
  const fecha = req.query.fecha ? String(req.query.fecha) : fechaVenezuela();
  if (!esFechaValida(fecha)) {
    throw new ErrorApp(400, 'Fecha inválida. Use el formato YYYY-MM-DD.');
  }

  const { cupo: cupoMaximo, diasAtencion, bloqueos } =
    await cargarConfiguracionDia();
  const estado = estadoDiaConDatos(fecha, diasAtencion, bloqueos);
  const citas = await repo.citasLaboratorio.listar({ fecha });
  const totalActivas = citas.filter((cita) => cita.estado !== 'cancelada').length;

  res.json({
    datos: {
      fecha,
      cupo_maximo: cupoMaximo,
      cupos_restantes: estado.habilitado
        ? Math.max(0, cupoMaximo - totalActivas)
        : 0,
      total: totalActivas,
      citas: citas.map((cita) => citaLaboratorioResumen(cita)),
      habilitado: estado.habilitado,
      motivo_cierre: estado.motivo_cierre,
    },
  });
});

export const actualizarEstado = asyncHandler(async (req, res) => {
  const cita = await repo.citasLaboratorio.buscarPorId(req.params.id);
  if (!cita) throw new ErrorApp(404, 'Cita de laboratorio no encontrada.');

  const { estado } = estadoSchema.parse(req.body ?? {});
  const actualizada = await repo.citasLaboratorio.actualizarEstado(cita.id, estado);
  res.json({ datos: citaLaboratorioResumen(actualizada) });
});

export const reagendar = asyncHandler(async (req, res) => {
  const cita = await repo.citasLaboratorio.buscarPorId(req.params.id);
  if (!cita) throw new ErrorApp(404, 'Cita de laboratorio no encontrada.');
  if (cita.estado !== 'confirmada') {
    throw new ErrorApp(409, 'Esta cita ya no se puede reagendar.');
  }

  const { fecha } = reagendarSchema.parse(req.body ?? {});
  if (!esFechaValida(fecha)) {
    throw new ErrorApp(400, 'Fecha inválida.');
  }
  if (fecha < fechaVenezuela()) {
    throw new ErrorApp(
      409,
      'No se puede reagendar a una fecha que ya pasó.'
    );
  }

  const { cupo, diasAtencion, bloqueos } = await cargarConfiguracionDia();
  const estado = estadoDiaConDatos(fecha, diasAtencion, bloqueos);
  if (!estado.habilitado) {
    const proximo = await buscarProximoDiaConCupo(fecha, cupo, {
      diasAtencion,
      bloqueos,
    });
    throw errorDiaNoHabilitado(fecha, estado, proximo);
  }

  const resultado = await repo.citasLaboratorio.reagendarConCupo(
    cita.id,
    fecha,
    cupo
  );
  if (!resultado.reagendada) {
    const proximo = await buscarProximoDiaConCupo(fecha, cupo, {
      diasAtencion,
      bloqueos,
    });
    const mensaje = proximo
      ? `No hay cupo de laboratorio disponible para el ${fecha}. Próximo día con cupo: ${proximo}.`
      : `No hay cupo de laboratorio disponible para el ${fecha}.`;
    throw new ErrorApp(409, mensaje, {
      fecha,
      proximo_dia_con_cupo: proximo,
    });
  }

  const actualizada = await repo.citasLaboratorio.buscarPorId(cita.id);
  await notificarPacienteCitaLaboratorio(cita, {
    tipo: 'cita_reagendada',
    titulo: 'Cita de laboratorio reagendada',
    mensaje: `Tu cita de laboratorio fue reagendada para el ${fechaLegible(fecha)}.`,
  });

  res.json({ datos: citaLaboratorioResumen(actualizada) });
});

export const cancelar = asyncHandler(async (req, res) => {
  const cita = await repo.citasLaboratorio.buscarPorId(req.params.id);
  if (!cita) throw new ErrorApp(404, 'Cita de laboratorio no encontrada.');
  if (cita.estado !== 'confirmada') {
    throw new ErrorApp(409, 'Esta cita ya no se puede cancelar.');
  }

  const { motivo } = cancelarSchema.parse(req.body ?? {});
  const actualizada = await repo.citasLaboratorio.actualizarEstado(
    cita.id,
    'cancelada'
  );
  await notificarPacienteCitaLaboratorio(cita, {
    tipo: 'cita_cancelada',
    titulo: 'Cita de laboratorio cancelada',
    mensaje: motivo
      ? `Tu cita de laboratorio del ${fechaLegible(cita.fecha)} fue cancelada. Motivo: ${motivo}`
      : `Tu cita de laboratorio del ${fechaLegible(cita.fecha)} fue cancelada.`,
  });

  res.json({ datos: citaLaboratorioResumen(actualizada) });
});
