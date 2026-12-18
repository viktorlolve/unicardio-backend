import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  exigirPacienteVisible,
  medicoDe,
  pacientesVisibles,
} from '../utils/acceso.js';
import { examenResumen } from '../utils/serializar.js';
import { fechaDiaSQL, fechaVenezuela } from '../utils/fechas.js';
import { notificar } from '../utils/notificaciones.js';
import { generarPdfEstudio, nombreArchivoPdf } from '../services/pdfEstudio.js';

export async function notificarEstudioPaciente(paciente, estudio, nombreTipo) {
  if (!paciente?.user_id) return;
  await notificar(paciente.user_id, {
    tipo: 'nuevo_estudio',
    titulo: 'Nuevo estudio disponible',
    mensaje: `Se cargó el estudio "${nombreTipo ?? 'clínico'}" en tu historial.`,
    data: { estudio_id: estudio.id, ruta: '/paciente/estudios' },
  });
}

const uuid = (mensaje) => z.string().uuid(mensaje);
const estadoSchema = z.enum(['pendiente', 'completado']);
const valoresSchema = z.record(
  z.string().trim().min(1).max(60),
  z.union([z.string(), z.number(), z.boolean(), z.null()])
);

const crearSchema = z.object({
  paciente_id: uuid('Paciente inválido.'),
  tipo_estudio_id: uuid('Tipo de estudio inválido.'),
  medico_id: uuid('Médico inválido.').optional(),
  fecha: z.string().optional(),
  estado: estadoSchema.optional(),
  valores: valoresSchema.optional(),
  visible_para_paciente: z.boolean().optional(),
});

const actualizarSchema = z.object({
  tipo_estudio_id: uuid('Tipo de estudio inválido.').optional(),
  medico_id: uuid('Médico inválido.').optional(),
  fecha: z.string().optional(),
  estado: estadoSchema.optional(),
  valores: valoresSchema.optional(),
  visible_para_paciente: z.boolean().optional(),
});

/** Solo se aceptan claves definidas en `tipos_estudio.definicion_campos`. */
function normalizarValores(valores, tipo) {
  const claves = new Set(
    (Array.isArray(tipo?.definicion_campos) ? tipo.definicion_campos : [])
      .map((campo) => campo?.clave)
      .filter(Boolean)
  );
  const salida = {};
  for (const [clave, valor] of Object.entries(valores ?? {})) {
    if (!claves.has(clave)) {
      throw new ErrorApp(
        400,
        `El campo "${clave}" no pertenece a la definición de este tipo de estudio.`
      );
    }
    if (valor === null || valor === undefined) continue;
    const texto = String(valor).trim();
    if (texto) salida[clave] = texto;
  }
  return salida;
}

async function resolverTipo(id, { activo = false } = {}) {
  const tipo = await repo.laboratorio.buscarTipo(id);
  if (!tipo || (activo && tipo.activo === false)) {
    throw new ErrorApp(400, 'El tipo de estudio no existe o está inactivo.');
  }
  return tipo;
}

function resolverFecha(valor, porDefecto = null) {
  if (valor === undefined) return porDefecto;
  const normalizada = fechaDiaSQL(valor);
  if (!normalizada) throw new ErrorApp(400, 'Fecha inválida.');
  return normalizada;
}

export const listar = asyncHandler(async (req, res) => {
  const { paciente_id: pacienteIdQuery, tipo_estudio_id, categoria, estado } =
    req.query;
  const filtros = {};

  if (req.usuario.rol === 'paciente') {
    const propio = await repo.pacientes.buscarPorUsuario(req.usuario.id);
    if (!propio) return res.json({ datos: [] });
    if (pacienteIdQuery && String(pacienteIdQuery) !== propio.id) {
      throw new ErrorApp(
        403,
        'No tiene permiso para acceder a los estudios de otro paciente.'
      );
    }
    filtros.pacienteId = propio.id;
    filtros.soloVisibles = true;
  } else if (pacienteIdQuery) {
    const paciente = await repo.pacientes.buscarPorId(String(pacienteIdQuery));
    exigirPacienteVisible(req.usuario, paciente);
    filtros.pacienteId = paciente.id;
  } else if (req.usuario.rol === 'medico') {
    const visibles = await pacientesVisibles(req.usuario);
    if (!visibles.length) return res.json({ datos: [] });
    filtros.pacienteIds = visibles.map((paciente) => paciente.id);
  } else if (req.usuario.rol !== 'staff') {
    return res.json({ datos: [] });
  }

  if (tipo_estudio_id) filtros.tipoEstudioId = String(tipo_estudio_id);
  if (categoria) filtros.categoria = String(categoria);
  if (estado) {
    filtros.estado = String(estado) === 'cargado' ? 'completado' : String(estado);
  }

  const estudios = await repo.laboratorio.listarEstudios(filtros);
  res.json({ datos: estudios.map(examenResumen) });
});

const ultimoSchema = z.object({
  paciente_id: uuid('Paciente inválido.'),
  tipo_estudio_id: uuid('Tipo de estudio inválido.'),
});

/**
 * Último estudio previo de un paciente para un tipo dado.
 * Devuelve { datos: null } (200) cuando no existe uno.
 */
export const ultimo = asyncHandler(async (req, res) => {
  const { paciente_id: pacienteId, tipo_estudio_id: tipoId } =
    ultimoSchema.parse(req.query);

  const paciente = await repo.pacientes.buscarPorId(pacienteId);
  exigirPacienteVisible(req.usuario, paciente);

  const estudio = await repo.laboratorio.buscarUltimoEstudio({
    pacienteId: paciente.id,
    tipoEstudioId: tipoId,
  });

  res.json({ datos: estudio ? examenResumen(estudio) : null });
});

export const crear = asyncHandler(async (req, res) => {
  const body = crearSchema.parse(req.body);
  const paciente = await repo.pacientes.buscarPorId(body.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const tipo = await resolverTipo(body.tipo_estudio_id, { activo: true });

  let solicitanteId = body.medico_id || null;
  const medico = medicoDe(req.usuario);
  if (medico) solicitanteId = medico.id;
  if (!solicitanteId) solicitanteId = paciente.medico_tratante_id || null;

  if (!solicitanteId || !(await repo.medicos.existe(solicitanteId))) {
    throw new ErrorApp(400, 'Debe indicar un médico solicitante válido.');
  }

  const valores = normalizarValores(body.valores, tipo);
  const fecha = resolverFecha(body.fecha, fechaVenezuela());
  const estado =
    body.estado ?? (Object.keys(valores).length ? 'completado' : 'pendiente');

  const estudio = await repo.laboratorio.crearEstudio({
    paciente_id: paciente.id,
    medico_id: solicitanteId,
    tipo_estudio_id: tipo.id,
    fecha,
    estado,
    valores,
    visible_para_paciente:
      body.visible_para_paciente ?? tipo.visible_para_paciente_default ?? true,
    creado_por: req.usuario.id,
  });

  if (estudio.visible_para_paciente !== false && estado === 'completado') {
    await notificarEstudioPaciente(paciente, estudio, tipo.nombre);
  }

  res.status(201).json({ datos: examenResumen(estudio) });
});

export const actualizar = asyncHandler(async (req, res) => {
  const estudio = await repo.laboratorio.buscarEstudio(req.params.id);
  if (!estudio) throw new ErrorApp(404, 'Estudio no encontrado.');

  const paciente = await repo.pacientes.buscarPorId(estudio.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const body = actualizarSchema.parse(req.body);
  const tipo =
    body.tipo_estudio_id !== undefined
      ? await resolverTipo(body.tipo_estudio_id, { activo: true })
      : estudio.tipo ?? (await resolverTipo(estudio.tipo_estudio_id));

  const cambios = {};
  if (body.tipo_estudio_id !== undefined) {
    cambios.tipo_estudio_id = tipo.id;
    cambios.valores = body.valores
      ? normalizarValores(body.valores, tipo)
      : {};
  } else if (body.valores !== undefined) {
    cambios.valores = normalizarValores(body.valores, tipo);
  }

  if (body.medico_id !== undefined) {
    if (!(await repo.medicos.existe(body.medico_id))) {
      throw new ErrorApp(400, 'Médico solicitante inválido.');
    }
    cambios.medico_id = body.medico_id;
  }
  if (body.fecha !== undefined) cambios.fecha = resolverFecha(body.fecha);
  if (body.estado !== undefined) cambios.estado = body.estado;
  if (body.visible_para_paciente !== undefined) {
    cambios.visible_para_paciente = body.visible_para_paciente;
  }

  const actualizado = await repo.laboratorio.actualizarEstudio(
    estudio.id,
    cambios,
    req.usuario.id
  );

  const estabaVisible =
    estudio.visible_para_paciente !== false && estudio.estado === 'completado';
  const ahoraVisible =
    actualizado.visible_para_paciente !== false &&
    actualizado.estado === 'completado';
  if (!estabaVisible && ahoraVisible) {
    await notificarEstudioPaciente(
      paciente,
      actualizado,
      actualizado.tipo?.nombre ?? tipo.nombre
    );
  }

  res.json({ datos: examenResumen(actualizado) });
});

/** Descarga el informe PDF genérico del estudio (secciones + valores). */
export const descargarPdf = asyncHandler(async (req, res) => {
  const estudio = await repo.laboratorio.buscarEstudio(req.params.id);
  if (!estudio) throw new ErrorApp(404, 'Estudio no encontrado.');

  const paciente = await repo.pacientes.buscarPorId(estudio.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  if (req.usuario.rol === 'paciente' && estudio.visible_para_paciente === false) {
    throw new ErrorApp(404, 'Estudio no encontrado.');
  }

  const resumen = examenResumen(estudio);
  const pdf = await generarPdfEstudio({ estudio: resumen, paciente });
  const nombre = nombreArchivoPdf(resumen);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="estudio-${resumen.id}.pdf"; filename*=UTF-8''${encodeURIComponent(nombre)}`
  );
  res.setHeader('Content-Length', pdf.length);
  res.end(pdf);
});
