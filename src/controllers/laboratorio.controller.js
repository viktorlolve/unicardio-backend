import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  exigirPacienteVisible,
  medicoDe,
  pacientesVisibles,
} from '../utils/acceso.js';
import { examenResumen, parametrosDeTipo } from '../utils/serializar.js';
import { fechaDiaSQL, fechaVenezuela } from '../utils/fechas.js';
import { notificarEstudioPaciente } from './estudios.controller.js';

const crearSchema = z.object({
  paciente_id: z.string().uuid('Paciente inválido.'),
  examen_tipo_id: z.string().uuid('Examen inválido.'),
  medico_solicitante_id: z.string().uuid().optional(),
  fecha: z.string().optional(),
});

const resultadosSchema = z.object({
  resultados: z
    .array(
      z.object({
        parametro_id: z
          .string()
          .trim()
          .min(1, 'Parámetro inválido.')
          .max(80, 'Parámetro inválido.'),
        valor: z
          .union([z.string(), z.number()])
          .transform((v) => String(v).trim())
          .refine((v) => v.length > 0, 'El valor es obligatorio.')
          .refine((v) => v.length <= 40, 'El valor es demasiado largo.'),
      })
    )
    .min(1, 'Debe cargar al menos un resultado.'),
});

export const catalogo = asyncHandler(async (req, res) => {
  const tipos = await repo.laboratorio.listarTipos({ categoria: 'laboratorio' });
  const datos = tipos.map((tipo) => ({
    ...tipo,
    parametros: parametrosDeTipo(tipo),
  }));
  res.json({ datos });
});

export const listarExamenes = asyncHandler(async (req, res) => {
  const { paciente_id, estado } = req.query;
  const filtros = {};

  if (req.usuario.rol === 'paciente' || req.usuario.rol === 'medico') {
    const visibles = await pacientesVisibles(req.usuario);
    if (!visibles.length) return res.json({ datos: [] });
    filtros.pacienteIds = visibles.map((p) => p.id);
  } else if (req.usuario.rol !== 'staff') {
    return res.json({ datos: [] });
  }

  if (paciente_id) {
    const paciente = await repo.pacientes.buscarPorId(String(paciente_id));
    exigirPacienteVisible(req.usuario, paciente);
    filtros.pacienteId = paciente.id;
  }

  if (estado) {
    filtros.estado = String(estado) === 'cargado' ? 'completado' : String(estado);
  }

  if (req.usuario.rol === 'paciente') filtros.soloVisibles = true;

  const examenes = await repo.laboratorio.listarEstudios(filtros);
  res.json({ datos: examenes.map((examen) => examenResumen(examen)) });
});

export const detalleExamen = asyncHandler(async (req, res) => {
  const examen = await repo.laboratorio.buscarEstudio(req.params.id);
  if (!examen) throw new ErrorApp(404, 'Examen no encontrado.');

  const paciente = await repo.pacientes.buscarPorId(examen.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  if (req.usuario.rol === 'paciente' && examen.visible_para_paciente === false) {
    throw new ErrorApp(404, 'Examen no encontrado.');
  }

  res.json({ datos: examenResumen(examen) });
});

export const crearExamen = asyncHandler(async (req, res) => {
  const body = crearSchema.parse(req.body);
  const paciente = await repo.pacientes.buscarPorId(body.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const tipo = await repo.laboratorio.buscarTipo(body.examen_tipo_id);
  if (
    !tipo ||
    tipo.categoria !== 'laboratorio' ||
    tipo.activo === false
  ) {
    throw new ErrorApp(400, 'El tipo de examen no existe en el catálogo.');
  }

  let solicitanteId = body.medico_solicitante_id || null;
  const medico = medicoDe(req.usuario);
  if (medico) solicitanteId = medico.id;
  if (!solicitanteId) solicitanteId = paciente.medico_tratante_id || null;

  if (!solicitanteId || !(await repo.medicos.existe(solicitanteId))) {
    throw new ErrorApp(400, 'Debe indicar un médico solicitante válido.');
  }

  let fecha = fechaVenezuela();
  if (body.fecha) {
    const normalizada = fechaDiaSQL(body.fecha);
    if (!normalizada) throw new ErrorApp(400, 'Fecha inválida.');
    fecha = normalizada;
  }

  const examen = await repo.laboratorio.crearEstudio({
    paciente_id: paciente.id,
    medico_id: solicitanteId,
    tipo_estudio_id: tipo.id,
    fecha,
    estado: 'pendiente',
    valores: {},
    visible_para_paciente: tipo.visible_para_paciente_default ?? true,
    creado_por: req.usuario.id,
  });

  res.status(201).json({ datos: examenResumen(examen) });
});

export const cargarResultados = asyncHandler(async (req, res) => {
  const examen = await repo.laboratorio.buscarEstudio(req.params.id);
  if (!examen) throw new ErrorApp(404, 'Examen no encontrado.');

  const paciente = await repo.pacientes.buscarPorId(examen.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const { resultados } = resultadosSchema.parse(req.body);
  const tipo = examen.tipo ?? (await repo.laboratorio.buscarTipo(examen.tipo_estudio_id));
  const parametros = parametrosDeTipo(tipo);
  const idsValidos = new Set(parametros.map((p) => p.id));

  for (const item of resultados) {
    if (!idsValidos.has(item.parametro_id)) {
      throw new ErrorApp(400, 'Uno de los parámetros no pertenece a este examen.');
    }
  }

  const valores = Object.fromEntries(
    resultados.map((item) => [item.parametro_id, item.valor])
  );

  const actualizado = await repo.laboratorio.guardarValores(
    examen.id,
    valores,
    req.usuario.id
  );

  const yaEstabaCompleto = examen.estado === 'completado';
  if (
    !yaEstabaCompleto &&
    actualizado.visible_para_paciente !== false &&
    actualizado.estado === 'completado'
  ) {
    await notificarEstudioPaciente(paciente, actualizado, tipo?.nombre);
  }

  res.json({ datos: examenResumen(actualizado) });
});
