import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  exigirPacienteVisible,
  pacientesVisibles,
} from '../utils/acceso.js';
import { esFechaValida, fechaDiaSQL, fechaVenezuela } from '../utils/fechas.js';
import { notificar } from '../utils/notificaciones.js';
import { medicionComposicionResumen } from '../utils/serializar.js';
import {
  CAMPOS_COMPOSICION,
  CLAVES_COMPOSICION,
} from '../utils/composicionCorporal.js';
import {
  generarPdfComposicionCorporal,
  nombreArchivoComposicion,
} from '../services/pdfComposicionCorporal.js';
import { importarComposicionPdf } from '../services/importarComposicionPdf.js';

const uuid = (mensaje) => z.string().uuid(mensaje);

/** Valida un campo numérico opcional/nullable con límites de plausibilidad. */
function campoNumerico(campo) {
  const etiqueta = campo.etiqueta;
  const base =
    campo.tipo === 'entero'
      ? z.number({ error: `${etiqueta} debe ser un número.` }).int(`${etiqueta} debe ser un número entero.`)
      : z.number({ error: `${etiqueta} debe ser un número.` });

  return z.preprocess((valor) => {
    if (valor === undefined) return undefined;
    if (valor === null) return null;
    if (typeof valor === 'string') {
      const texto = valor.trim();
      if (texto === '') return null;
      const numero = Number(texto.replace(',', '.'));
      return Number.isFinite(numero) ? numero : valor;
    }
    return valor;
  }, base
    .refine((numero) => numero >= campo.min && numero <= campo.max, {
      message: `${etiqueta} debe estar entre ${campo.min} y ${campo.max}${
        campo.unidad ? ` ${campo.unidad}` : ''
      }.`,
    })
    .nullable()
    .optional());
}

/** Valida un campo de texto libre opcional/nullable. */
function campoTexto(etiqueta, maxLength) {
  return z.preprocess((valor) => {
    if (valor === undefined) return undefined;
    if (valor === null) return null;
    const texto = String(valor).trim();
    return texto === '' ? null : texto;
  }, z.string().max(maxLength, `${etiqueta} no debe exceder ${maxLength} caracteres.`).nullable().optional());
}

const camposMedicion = Object.fromEntries(
  CAMPOS_COMPOSICION.map((campo) => [
    campo.clave,
    campo.tipo === 'texto'
      ? campoTexto(campo.etiqueta, campo.maxLength ?? 120)
      : campoNumerico(campo),
  ])
);

const notasSchema = campoTexto('Las notas', 2000);

/**
 * Valoraciones y rangos personalizados que informa el equipo de bioimpedancia
 * (JSON libre): `{ estados, rangos, segmentos, evaluacion_nutricional, fuerza_corporal }`.
 */
const evaluacionesSchema = z.preprocess(
  (valor) => {
    if (valor === undefined) return undefined;
    if (valor === null || valor === '') return null;
    return valor;
  },
  z
    .custom((valor) => {
      if (valor === null) return true;
      if (typeof valor !== 'object' || Array.isArray(valor)) return false;
      try {
        return JSON.stringify(valor).length <= 16000;
      } catch {
        return false;
      }
    }, 'Las evaluaciones de la escala deben ser un objeto JSON de hasta 16000 caracteres.')
    .optional()
);

const crearSchema = z.object({
  paciente_id: uuid('Paciente inválido.'),
  fecha: z.string().optional(),
  ...camposMedicion,
  evaluaciones_escala: evaluacionesSchema,
  notas: notasSchema,
  origen: z.enum(['manual', 'importacion_pdf']).optional(),
});

const actualizarSchema = z.object({
  fecha: z.string().optional(),
  ...camposMedicion,
  evaluaciones_escala: evaluacionesSchema,
  notas: notasSchema,
});

function resolverFecha(valor) {
  if (valor === undefined) return undefined;
  const ymd = fechaDiaSQL(valor);
  if (!ymd || !esFechaValida(ymd)) {
    throw new ErrorApp(400, 'Fecha inválida.');
  }
  return ymd;
}

const tieneValor = (valor) =>
  valor !== null && valor !== undefined && String(valor).trim() !== '';

function tieneAlgunDato(medicion) {
  return CLAVES_COMPOSICION.some((clave) => tieneValor(medicion?.[clave]));
}

function extraerCampos(body) {
  const cambios = {};
  for (const clave of CLAVES_COMPOSICION) {
    if (body[clave] !== undefined) cambios[clave] = body[clave];
  }
  if (body.evaluaciones_escala !== undefined) {
    cambios.evaluaciones_escala = body.evaluaciones_escala;
  }
  if (body.notas !== undefined) cambios.notas = body.notas;
  return cambios;
}

export const listar = asyncHandler(async (req, res) => {
  const { paciente_id: pacienteIdQuery } = req.query;
  const filtros = {};

  if (req.usuario.rol === 'paciente') {
    const propio = await repo.pacientes.buscarPorUsuario(req.usuario.id);
    if (!propio) return res.json({ datos: [] });
    if (pacienteIdQuery && String(pacienteIdQuery) !== propio.id) {
      throw new ErrorApp(
        403,
        'No tiene permiso para acceder a las mediciones de otro paciente.'
      );
    }
    filtros.pacienteId = propio.id;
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

  const mediciones = await repo.composicionCorporal.listar(filtros);
  // El paciente solo ve su medición más reciente (lista ordenada por fecha desc).
  const visibles =
    req.usuario.rol === 'paciente' ? mediciones.slice(0, 1) : mediciones;
  res.json({ datos: visibles.map(medicionComposicionResumen) });
});

/** Guarda la medición y notifica al paciente, si tiene cuenta de usuario. */
async function registrarMedicion({ paciente, campos, fecha, origen, usuarioId }) {
  const medicion = await repo.composicionCorporal.crear({
    ...campos,
    paciente_id: paciente.id,
    fecha,
    origen,
    registrado_por: usuarioId,
  });

  if (paciente.user_id) {
    await notificar(paciente.user_id, {
      tipo: 'nueva_medicion_corporal',
      titulo: 'Nueva medición de composición corporal',
      mensaje:
        'Tu equipo médico registró una nueva medición de peso y composición corporal.',
      data: {
        medicion_id: medicion.id,
        ruta: '/paciente/composicion-corporal',
      },
    });
  }

  return medicion;
}

export const crear = asyncHandler(async (req, res) => {
  const body = crearSchema.parse(req.body ?? {});
  const paciente = await repo.pacientes.buscarPorId(body.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const campos = extraerCampos(body);
  if (!tieneAlgunDato(campos)) {
    throw new ErrorApp(400, 'Debe registrar al menos un valor de composición corporal.');
  }

  const medicion = await registrarMedicion({
    paciente,
    campos,
    fecha: resolverFecha(body.fecha) ?? fechaVenezuela(),
    origen: body.origen ?? 'manual',
    usuarioId: req.usuario.id,
  });

  res.status(201).json({ datos: medicionComposicionResumen(medicion) });
});

/**
 * Importa el informe PDF de la báscula de bioimpedancia para el paciente
 * indicado en `?paciente_id=<uuid>`. El cuerpo es el PDF binario.
 */
export const importarPdf = asyncHandler(async (req, res) => {
  const pacienteId = String(req.query.paciente_id ?? '').trim();
  if (!uuid('Paciente inválido.').safeParse(pacienteId).success) {
    throw new ErrorApp(400, 'Debe indicar un paciente válido para importar el PDF.');
  }
  const paciente = await repo.pacientes.buscarPorId(pacienteId);
  exigirPacienteVisible(req.usuario, paciente);

  const importado = await importarComposicionPdf(req.body);

  // Se reutiliza el mismo esquema de validación de la captura manual.
  const body = crearSchema.parse({
    paciente_id: paciente.id,
    fecha: importado.fecha,
    ...importado.datos,
    evaluaciones_escala: importado.evaluaciones_escala,
    origen: 'importacion_pdf',
  });

  const campos = extraerCampos(body);
  if (!tieneAlgunDato(campos)) {
    throw new ErrorApp(
      422,
      'El PDF no contiene valores de composición corporal que se puedan guardar.'
    );
  }

  const medicion = await registrarMedicion({
    paciente,
    campos,
    fecha: resolverFecha(body.fecha),
    origen: 'importacion_pdf',
    usuarioId: req.usuario.id,
  });

  res.status(201).json({ datos: medicionComposicionResumen(medicion) });
});

export const actualizar = asyncHandler(async (req, res) => {
  const medicion = await repo.composicionCorporal.buscarPorId(req.params.id);
  if (!medicion) throw new ErrorApp(404, 'Medición no encontrada.');

  const paciente = await repo.pacientes.buscarPorId(medicion.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const body = actualizarSchema.parse(req.body ?? {});
  const cambios = extraerCampos(body);
  if (body.fecha !== undefined) cambios.fecha = resolverFecha(body.fecha);

  if (!tieneAlgunDato({ ...medicion, ...cambios })) {
    throw new ErrorApp(
      400,
      'La medición debe conservar al menos un valor de composición corporal.'
    );
  }

  const actualizada = await repo.composicionCorporal.actualizar(
    medicion.id,
    cambios,
    req.usuario.id
  );
  if (!actualizada) throw new ErrorApp(404, 'Medición no encontrada.');

  res.json({ datos: medicionComposicionResumen(actualizada) });
});

export const eliminar = asyncHandler(async (req, res) => {
  const medicion = await repo.composicionCorporal.buscarPorId(req.params.id);
  if (!medicion) throw new ErrorApp(404, 'Medición no encontrada.');

  const paciente = await repo.pacientes.buscarPorId(medicion.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const eliminada = await repo.composicionCorporal.eliminar(
    medicion.id,
    req.usuario.id
  );
  if (!eliminada) throw new ErrorApp(404, 'Medición no encontrada.');

  res.json({ datos: { id: medicion.id, eliminado: true } });
});

/** Descarga el informe PDF de una medición con su historial comparativo. */
export const descargarPdf = asyncHandler(async (req, res) => {
  const medicion = await repo.composicionCorporal.buscarPorId(req.params.id);
  if (!medicion) throw new ErrorApp(404, 'Medición no encontrada.');

  const paciente = await repo.pacientes.buscarPorId(medicion.paciente_id);
  exigirPacienteVisible(req.usuario, paciente);

  const resumen = medicionComposicionResumen(medicion);
  const mediciones = (
    await repo.composicionCorporal.listar({ pacienteId: paciente.id })
  ).map(medicionComposicionResumen);
  const esPaciente = req.usuario.rol === 'paciente';

  // El paciente solo puede descargar su medición más reciente, y el informe
  // no debe incluir mediciones anteriores en el historial comparativo.
  if (esPaciente && mediciones[0]?.id !== resumen.id) {
    throw new ErrorApp(
      403,
      'Solo puede descargar el informe de su medición más reciente.'
    );
  }
  const historial = esPaciente ? [resumen] : mediciones;

  const pdf = await generarPdfComposicionCorporal({
    medicion: resumen,
    historial,
    paciente,
  });
  const nombre = nombreArchivoComposicion({
    ...resumen,
    paciente: { nombre: paciente?.usuario?.nombre ?? paciente?.nombre ?? 'paciente' },
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="composicion-corporal-${resumen.id}.pdf"; filename*=UTF-8''${encodeURIComponent(nombre)}`
  );
  res.setHeader('Content-Length', pdf.length);
  res.end(pdf);
});
