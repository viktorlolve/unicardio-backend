import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { exigirPacienteVisible, medicoDe, pacientesVisibles } from '../utils/acceso.js';
import { documentoResumen } from '../utils/serializar.js';
import { fechaDiaSQL, fechaVenezuela } from '../utils/fechas.js';
import {
  LIMITE_ARCHIVO_BYTES,
  crearUrlCargaDocumento,
  eliminarObjetoStorage,
  esRutaDocumentoValida,
  existeObjetoStorage,
  resolverUrlDocumento,
  storageConfigurado,
} from '../services/storage.js';

const crearSchema = z.object({
  paciente_id: z.string().uuid('Paciente inválido.'),
  tipo: z.enum(['receta', 'orden_medica', 'referencia', 'otro']),
  nombre_archivo: z.string().trim().min(1, 'El nombre del archivo es obligatorio.').max(255),
  fecha: z.string().optional(),
  url: z.string().trim().url('URL inválida.').optional().or(z.literal('')),
  archivo_path: z.string().trim().max(500).optional().or(z.literal('')),
});

const urlCargaSchema = z.object({
  paciente_id: z.string().uuid('Paciente inválido.'),
  nombre_archivo: z
    .string()
    .trim()
    .min(1, 'El nombre del archivo es obligatorio.')
    .max(255),
});

async function documentoConUrl(documento) {
  const url = await resolverUrlDocumento(documento.url);
  return documentoResumen({ ...documento, url });
}

export const estadoStorage = asyncHandler(async (_req, res) => {
  res.json({
    datos: {
      archivos: storageConfigurado(),
      max_bytes: LIMITE_ARCHIVO_BYTES,
    },
  });
});

export const urlCarga = asyncHandler(async (req, res) => {
  const body = urlCargaSchema.parse(req.body);
  const paciente = await repo.pacientes.buscarPorId(body.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  if (!storageConfigurado()) {
    const medico = medicoDe(req.usuario);
    if (!medico) throw new ErrorApp(403, 'Solo los médicos pueden subir documentos.');
    throw new ErrorApp(
      503,
      'El almacenamiento de archivos no está configurado en este entorno.'
    );
  }

  const firma = await crearUrlCargaDocumento(paciente.id, body.nombre_archivo);
  res.status(201).json({ datos: firma });
});

export const listar = asyncHandler(async (req, res) => {
  let pacienteId = req.query.paciente_id ? String(req.query.paciente_id) : null;

  if (req.usuario.rol === 'paciente') {
    const propios = await pacientesVisibles(req.usuario);
    pacienteId = propios[0]?.id ?? null;
    if (!pacienteId) throw new ErrorApp(404, 'No se encontró un perfil de paciente.');
  }

  let documentos;
  if (pacienteId) {
    const paciente = await repo.pacientes.buscarPorId(pacienteId);
    exigirPacienteVisible(req.usuario, paciente);
    documentos = await repo.documentos.listar({ pacienteId: paciente.id });
  } else {
    const visibles = await pacientesVisibles(req.usuario);
    documentos = await repo.documentos.listar({
      pacienteIds: visibles.map((p) => p.id),
    });
  }

  const datos = await Promise.all(documentos.map((documento) => documentoConUrl(documento)));
  res.json({ datos });
});

export const crear = asyncHandler(async (req, res) => {
  const body = crearSchema.parse(req.body);
  const paciente = await repo.pacientes.buscarPorId(body.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const medico = medicoDe(req.usuario);
  if (!medico) throw new ErrorApp(403, 'Solo los médicos pueden subir documentos.');

  const archivoPath = body.archivo_path || null;
  if (archivoPath) {
    if (!storageConfigurado()) {
      throw new ErrorApp(
        503,
        'El almacenamiento de archivos no está configurado en este entorno.'
      );
    }
    if (!esRutaDocumentoValida(archivoPath, paciente.id)) {
      throw new ErrorApp(400, 'La ruta del archivo no es válida.');
    }
    if (!(await existeObjetoStorage(archivoPath))) {
      throw new ErrorApp(
        400,
        'El archivo no se ha completado en el almacenamiento. Intente subirlo nuevamente.'
      );
    }
  }

  let fecha = fechaVenezuela();
  if (body.fecha) {
    const normalizada = fechaDiaSQL(body.fecha);
    if (!normalizada) throw new ErrorApp(400, 'Fecha inválida.');
    fecha = normalizada;
  }

  let documento;
  try {
    documento = await repo.documentos.crear({
      paciente_id: paciente.id,
      subido_por: req.usuario.id,
      tipo: body.tipo,
      url: archivoPath || body.url || '',
      nombre_archivo: body.nombre_archivo,
      fecha,
      creado_por: req.usuario.id,
    });
  } catch (error) {
    if (archivoPath) await eliminarObjetoStorage(archivoPath);
    throw error;
  }

  res.status(201).json({ datos: await documentoConUrl(documento) });
});
