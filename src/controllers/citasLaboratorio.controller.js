import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { pacienteDe } from '../utils/acceso.js';
import { citaLaboratorioResumen } from '../utils/serializar.js';
import { esFechaValida, fechaVenezuela } from '../utils/fechas.js';
import {
  CUPO_LABORATORIO_DEFECTO,
  CUPO_LABORATORIO_MAXIMO,
  buscarProximoDiaConCupo,
  disponibilidadLaboratorioDelMes,
  guardarCupoMaximoDiario,
  obtenerCupoMaximoDiario,
} from '../services/laboratorio.js';

const crearSchema = z.object({
  fecha: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida. Use el formato YYYY-MM-DD.'),
});

const estadoSchema = z.object({
  estado: z.enum(['confirmada', 'cancelada', 'completada', 'no_asistio'], {
    message: 'Estado de cita de laboratorio inválido.',
  }),
});

const configuracionSchema = z.object({
  cupo_maximo_diario: z.coerce
    .number()
    .int('El cupo máximo diario debe ser un número entero.')
    .min(0, 'El cupo máximo diario no puede ser negativo.')
    .max(
      CUPO_LABORATORIO_MAXIMO,
      `El cupo máximo diario no puede superar ${CUPO_LABORATORIO_MAXIMO}.`
    ),
});

async function resumenConfiguracion(cupoMaximo) {
  const hoy = fechaVenezuela();
  const conteos = await repo.citasLaboratorio.contarPorFechas(hoy, hoy);
  const citasHoy = conteos[hoy] ?? 0;
  return {
    cupo_maximo_diario: cupoMaximo,
    cupo_por_defecto: CUPO_LABORATORIO_DEFECTO,
    cupo_maximo_permitido: CUPO_LABORATORIO_MAXIMO,
    fecha_hoy: hoy,
    citas_activas_hoy: citasHoy,
    cupos_restantes_hoy: Math.max(0, cupoMaximo - citasHoy),
  };
}

export const disponibilidad = asyncHandler(async (req, res) => {
  const datos = await disponibilidadLaboratorioDelMes(req.query.mes);
  res.json({ datos });
});

export const obtenerConfiguracion = asyncHandler(async (req, res) => {
  const cupoMaximo = await obtenerCupoMaximoDiario();
  res.json({ datos: await resumenConfiguracion(cupoMaximo) });
});

export const guardarConfiguracion = asyncHandler(async (req, res) => {
  const { cupo_maximo_diario: cupoMaximo } = configuracionSchema.parse(
    req.body ?? {}
  );
  const guardado = await guardarCupoMaximoDiario(cupoMaximo);
  res.json({ datos: await resumenConfiguracion(guardado) });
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

  const cupo = await obtenerCupoMaximoDiario();
  const resultado = await repo.citasLaboratorio.crearConCupo(
    {
      paciente_id: paciente.id,
      fecha,
      creado_por: req.usuario.id,
    },
    cupo
  );

  if (!resultado.creada) {
    const proximo = await buscarProximoDiaConCupo(fecha, cupo);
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

  const cupoMaximo = await obtenerCupoMaximoDiario();
  const citas = await repo.citasLaboratorio.listar({ fecha });
  const totalActivas = citas.filter((cita) => cita.estado !== 'cancelada').length;

  res.json({
    datos: {
      fecha,
      cupo_maximo: cupoMaximo,
      cupos_restantes: Math.max(0, cupoMaximo - totalActivas),
      total: totalActivas,
      citas: citas.map((cita) => citaLaboratorioResumen(cita)),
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
