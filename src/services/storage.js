import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { ErrorApp } from '../utils/ErrorApp.js';

/**
 * Cliente mínimo de Supabase Storage (bucket privado) usando la API REST.
 * La service key solo vive en el backend; el navegador únicamente recibe
 * URLs firmadas de carga/descarga con expiración.
 */

export const LIMITE_ARCHIVO_BYTES = 25 * 1024 * 1024;

export const storageConfigurado = () =>
  !env.demoMode &&
  Boolean(env.supabaseUrl && env.supabaseServiceKey && env.supabaseBucket);

const baseStorage = () =>
  `${env.supabaseUrl.replace(/\/$/, '')}/storage/v1`;

const cabecerasAuth = () => ({
  Authorization: `Bearer ${env.supabaseServiceKey}`,
  apikey: env.supabaseServiceKey,
});

const codificarRuta = (ruta) =>
  String(ruta)
    .split('/')
    .map((segmento) => encodeURIComponent(segmento))
    .join('/');

async function pedirStorage(url, opciones = {}) {
  let respuesta;
  try {
    respuesta = await fetch(url, {
      ...opciones,
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ErrorApp(
      502,
      'No se pudo conectar con el almacenamiento de archivos. Intente nuevamente.'
    );
  }
  return respuesta;
}

async function leerJson(respuesta) {
  try {
    return await respuesta.json();
  } catch {
    return null;
  }
}

function errorStorage(respuesta, mensaje) {
  console.warn(`[storage] Solicitud rechazada (HTTP ${respuesta.status}).`);
  throw new ErrorApp(502, mensaje);
}

/** Reduce el nombre original a un nombre seguro para usar como objeto en Storage. */
export function nombreArchivoSeguro(nombre) {
  const base = String(nombre || '')
    .split(/[\\/]/)
    .pop()
    .trim();
  const limpio = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  const recortado = limpio.slice(-120);
  return recortado || 'archivo';
}

/** Ruta de objeto para un documento clínico: `<paciente_id>/<uuid>-<nombre>`. */
export function rutaDocumentoPaciente(pacienteId, nombreArchivo) {
  return `${pacienteId}/${randomUUID()}-${nombreArchivoSeguro(nombreArchivo)}`;
}

/** Valida que una ruta pertenezca al paciente y tenga el formato generado por el backend. */
export function esRutaDocumentoValida(ruta, pacienteId) {
  if (typeof ruta !== 'string' || typeof pacienteId !== 'string') return false;
  if (!ruta.startsWith(`${pacienteId}/`)) return false;
  const resto = ruta.slice(pacienteId.length + 1);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[A-Za-z0-9][A-Za-z0-9._-]{0,160}$/i.test(
    resto
  );
}

function requerirConfiguracion() {
  if (!storageConfigurado()) {
    throw new ErrorApp(
      503,
      'El almacenamiento de archivos no está configurado en este entorno.'
    );
  }
}

function urlAbsoluta(urlRelativa) {
  if (/^https?:\/\//i.test(urlRelativa)) return urlRelativa;
  return `${baseStorage()}${urlRelativa.startsWith('/') ? '' : '/'}${urlRelativa}`;
}

/** Genera una URL firmada de carga directa (PUT) para un documento. */
export async function crearUrlCargaDocumento(pacienteId, nombreArchivo) {
  requerirConfiguracion();
  const ruta = rutaDocumentoPaciente(pacienteId, nombreArchivo);
  const url = `${baseStorage()}/object/upload/sign/${encodeURIComponent(
    env.supabaseBucket
  )}/${codificarRuta(ruta)}`;

  const respuesta = await pedirStorage(url, {
    method: 'POST',
    headers: { ...cabecerasAuth(), 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!respuesta.ok) {
    errorStorage(respuesta, 'No se pudo preparar la carga del archivo.');
  }
  const datos = await leerJson(respuesta);
  if (!datos?.url) {
    throw new ErrorApp(502, 'El almacenamiento no devolvió una URL de carga válida.');
  }
  return { archivo_path: ruta, upload_url: urlAbsoluta(datos.url) };
}

/** Genera una URL firmada de descarga temporal para un objeto del bucket. */
export async function firmarDescargaDocumento(ruta, expiresIn = 3600) {
  requerirConfiguracion();
  const url = `${baseStorage()}/object/sign/${encodeURIComponent(
    env.supabaseBucket
  )}/${codificarRuta(ruta)}`;

  const respuesta = await pedirStorage(url, {
    method: 'POST',
    headers: { ...cabecerasAuth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn }),
  });
  if (!respuesta.ok) {
    errorStorage(respuesta, 'No se pudo generar el enlace de descarga del documento.');
  }
  const datos = await leerJson(respuesta);
  if (!datos?.signedURL) {
    throw new ErrorApp(502, 'El almacenamiento no devolvió un enlace de descarga válido.');
  }
  return urlAbsoluta(datos.signedURL);
}

/** Comprueba que el archivo realmente exista en el bucket antes de registrarlo. */
export async function existeObjetoStorage(ruta) {
  requerirConfiguracion();
  const url = `${baseStorage()}/object/${encodeURIComponent(
    env.supabaseBucket
  )}/${codificarRuta(ruta)}`;
  const respuesta = await pedirStorage(url, {
    method: 'HEAD',
    headers: cabecerasAuth(),
  });
  if (respuesta.status === 200) return true;
  if (respuesta.status === 400 || respuesta.status === 404) return false;
  errorStorage(respuesta, 'No se pudo verificar el archivo en el almacenamiento.');
}

/** Elimina un objeto (limpieza best-effort si falla el registro en base de datos). */
export async function eliminarObjetoStorage(ruta) {
  if (!storageConfigurado() || !ruta) return false;
  const url = `${baseStorage()}/object/${encodeURIComponent(
    env.supabaseBucket
  )}/${codificarRuta(ruta)}`;
  try {
    const respuesta = await pedirStorage(url, {
      method: 'DELETE',
      headers: cabecerasAuth(),
    });
    return respuesta.ok;
  } catch {
    return false;
  }
}

/**
 * Convierte el valor almacenado en `documentos_clinicos.url` en un enlace
 * utilizable por el navegador: URLs externas se conservan y las rutas del
 * bucket privado se firman con expiración.
 */
export async function resolverUrlDocumento(url) {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  if (!storageConfigurado()) return null;
  try {
    return await firmarDescargaDocumento(url);
  } catch {
    console.warn('[storage] No se pudo firmar el enlace de descarga de un documento.');
    return null;
  }
}
