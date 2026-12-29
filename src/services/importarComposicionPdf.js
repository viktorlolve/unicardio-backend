/**
 * Importación del informe PDF de la báscula de bioimpedancia (De Fit Profile).
 *
 * El PDF que genera la aplicación es un documento de dos páginas con una
 * imagen RGB por página (sin capa de texto). El proceso:
 *   1. Extrae las imágenes de las páginas 1 y 2 desde el PDF (FlateDecode).
 *   2. Ejecuta OCR (Tesseract, español) sobre recortes fijos del informe,
 *      reescalados 2× para mejorar la precisión.
 *   3. Interpreta los valores, rangos, valoraciones cualitativas y casillas
 *      marcadas (estas últimas por color de píxel).
 *   4. Devuelve la fecha impresa y los 68 campos clínicos + evaluaciones de la
 *      escala listos para validarse con el esquema de creación.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import Tesseract from 'tesseract.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import {
  CAMPOS_COMPOSICION,
  SEGMENTOS_COMPOSICION,
} from '../utils/composicionCorporal.js';
import { esFechaValida } from '../utils/fechas.js';

const { createWorker, OEM, PSM } = Tesseract;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR_TESSDATA = path.resolve(__dirname, '../../assets/tessdata');

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_PIXELES_IMAGEN = 30_000_000;
const MAX_BYTES_IMAGEN = 64 * 1024 * 1024;

// Dimensiones de referencia del informe exportado por la app.
const ANCHO_REFERENCIA = 2094;
const ALTOS_REFERENCIA = [3489, 2967];

// ── Cola de importaciones ──────────────────────────────────────────────────
// Cada importación crea su propio worker de Tesseract; serializamos las
// solicitudes para no levantar varios workers pesados a la vez.
let colaImportaciones = Promise.resolve();

function enCola(tarea) {
  const ejecucion = colaImportaciones.then(tarea, tarea);
  colaImportaciones = ejecucion.catch(() => {});
  return ejecucion;
}

/**
 * Importa un informe PDF de la báscula.
 * @param {Buffer} bufferPdf Contenido binario del PDF (máximo 10 MB).
 * @returns {Promise<{ fecha: string, datos: Record<string, unknown>, evaluaciones_escala: object }>}
 */
export function importarComposicionPdf(bufferPdf) {
  return enCola(() => procesarPdf(bufferPdf));
}

// ── Codificación PNG mínima (sin dependencias externas) ────────────────────
const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c >>> 0;
  }
  return tabla;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = TABLA_CRC[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function bloquePng(tipo, datos) {
  const longitud = Buffer.alloc(4);
  longitud.writeUInt32BE(datos.length);
  const nombre = Buffer.from(tipo, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([nombre, datos])));
  return Buffer.concat([longitud, nombre, datos, crc]);
}

function codificarPng(width, height, rgb) {
  const firma = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // profundidad de bits
  ihdr[9] = 2; // color RGB
  const stride = width * 3;
  const crudo = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    crudo[y * (stride + 1)] = 0;
    rgb.copy(crudo, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    firma,
    bloquePng('IHDR', ihdr),
    bloquePng('IDAT', zlib.deflateSync(crudo, { level: 1 })),
    bloquePng('IEND', Buffer.alloc(0)),
  ]);
}

// ── Extracción de páginas del PDF ──────────────────────────────────────────
function leerObjetosPdf(buffer, texto) {
  const objetos = new Map();
  const re = /(?:^|[\r\n])(\d+)\s+0\s+obj\b/g;
  const marcas = [];
  let m;
  while ((m = re.exec(texto))) {
    marcas.push({
      id: Number(m[1]),
      finCabecera: re.lastIndex,
      inicioMatch: m.index,
    });
  }
  for (let i = 0; i < marcas.length; i++) {
    const marca = marcas[i];
    const siguiente = marcas[i + 1]?.inicioMatch ?? texto.length;
    const cuerpo = texto.slice(marca.finCabecera, siguiente);
    const idxStream = cuerpo.search(/\bstream(?:\r\n|\n|\r)/);
    let dict = cuerpo;
    let rawStream = null;
    if (idxStream >= 0) {
      dict = cuerpo.slice(0, idxStream);
      const salto = cuerpo.slice(idxStream).match(/^stream(?:\r\n|\n|\r)/);
      const streamInicio = marca.finCabecera + idxStream + (salto?.[0].length ?? 6);
      const longitud = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
      let streamFin;
      if (longitud) {
        streamFin = Math.min(buffer.length, streamInicio + Number(longitud[1]));
      } else {
        streamFin = texto.indexOf('endstream', streamInicio);
        if (streamFin < 0) streamFin = buffer.length;
      }
      rawStream = buffer.subarray(streamInicio, streamFin);
    } else {
      const fin = dict.indexOf('endobj');
      if (fin >= 0) dict = dict.slice(0, fin);
    }
    if (!objetos.has(marca.id)) {
      objetos.set(marca.id, { id: marca.id, dict, rawStream });
    }
  }
  return objetos;
}

function descomprimirFlate(objeto, maxOutputLength = MAX_BYTES_IMAGEN) {
  if (!objeto.rawStream) return null;
  try {
    if (/\/FlateDecode\b/.test(objeto.dict)) {
      return zlib.inflateSync(objeto.rawStream, { maxOutputLength });
    }
    return objeto.rawStream;
  } catch {
    throw new ErrorApp(422, 'El PDF contiene datos comprimidos que no se pudieron leer.');
  }
}

function recolectarPaginas(id, objetos, salida, vistos = new Set()) {
  if (vistos.has(id)) return;
  vistos.add(id);
  const objeto = objetos.get(id);
  if (!objeto) return;
  if (/\/Type\s*\/Pages\b/.test(objeto.dict)) {
    const kids = objeto.dict.match(/\/Kids\s*\[([\s\S]*?)\]/);
    if (!kids) return;
    for (const ref of kids[1].matchAll(/(\d+)\s+0\s+R/g)) {
      recolectarPaginas(Number(ref[1]), objetos, salida, vistos);
    }
    return;
  }
  if (/\/Type\s*\/Page\b(?!s)/.test(objeto.dict)) salida.push(id);
}

function componentesColorImagen(dict, objetos) {
  if (/\/ColorSpace\s*\/DeviceRGB\b/.test(dict)) return 3;
  if (/\/ColorSpace\s*\/DeviceGray\b/.test(dict)) return 1;
  const refDirecta = dict.match(/\/ColorSpace\s+(\d+)\s+0\s+R/);
  let textoCs = '';
  if (refDirecta) {
    textoCs = objetos.get(Number(refDirecta[1]))?.dict ?? '';
  } else {
    textoCs = dict.match(/\/ColorSpace\s*\[([\s\S]*?)\]/)?.[1] ?? '';
  }
  if (/\/DeviceRGB\b/.test(textoCs)) return 3;
  if (/\/DeviceGray\b/.test(textoCs)) return 1;
  const icc = textoCs.match(/\/ICCBased\s+(\d+)\s+0\s+R/);
  if (icc) {
    const dictIcc = objetos.get(Number(icc[1]))?.dict ?? '';
    const n = Number(dictIcc.match(/\/N\s+(\d+)/)?.[1] ?? 0);
    if (n === 3) return 3;
    if (n === 1) return 1;
  }
  return 0;
}

function extraerPaginasPdf(bufferPdf) {
  if (!Buffer.isBuffer(bufferPdf) || bufferPdf.length === 0) {
    throw new ErrorApp(400, 'Debe adjuntar un archivo PDF.');
  }
  if (bufferPdf.length > MAX_PDF_BYTES) {
    throw new ErrorApp(413, 'El archivo PDF no debe superar 10 MB.');
  }
  if (bufferPdf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new ErrorApp(400, 'El archivo seleccionado no es un PDF válido.');
  }

  const texto = bufferPdf.toString('latin1');
  const objetos = leerObjetosPdf(bufferPdf, texto);

  const idsPaginas = [];
  const nodosPages = [...objetos.values()].filter((o) =>
    /\/Type\s*\/Pages\b/.test(o.dict)
  );
  const raiz = nodosPages.find((o) => !/\/Parent\b/.test(o.dict)) ?? nodosPages[0];
  if (raiz) recolectarPaginas(raiz.id, objetos, idsPaginas);
  if (!idsPaginas.length) {
    for (const o of objetos.values()) {
      if (/\/Type\s*\/Page\b(?!s)/.test(o.dict)) idsPaginas.push(o.id);
    }
    idsPaginas.sort((a, b) => a - b);
  }

  const paginas = [];
  for (const idPagina of idsPaginas) {
    const pagina = objetos.get(idPagina);
    if (!pagina) continue;

    let recursos = null;
    const refRecursos = pagina.dict.match(/\/Resources\s+(\d+)\s+0\s+R/);
    if (refRecursos) {
      recursos = objetos.get(Number(refRecursos[1]))?.dict ?? null;
    } else {
      recursos = pagina.dict.match(/\/Resources\s*<<([\s\S]*?)>>/)?.[1] ?? null;
    }
    if (!recursos) continue;

    const bloqueXObject = recursos.match(/\/XObject\s*<<([\s\S]*?)>>/)?.[1] ?? '';
    const imagenes = [];
    for (const par of bloqueXObject.matchAll(/\/([^\s<>\[\]()]+)\s+(\d+)\s+0\s+R/g)) {
      const objetoImagen = objetos.get(Number(par[2]));
      if (objetoImagen && /\/Subtype\s*\/Image\b/.test(objetoImagen.dict)) {
        imagenes.push(objetoImagen);
      }
    }
    if (!imagenes.length) continue;

    // El informe tiene una única imagen de página completa; si hubiera varias,
    // se elige la de mayor área.
    imagenes.sort((a, b) => {
      const area = (o) =>
        Number(o.dict.match(/\/Width\s+(\d+)/)?.[1] ?? 0) *
        Number(o.dict.match(/\/Height\s+(\d+)/)?.[1] ?? 0);
      return area(b) - area(a);
    });
    const imagen = imagenes[0];
    const width = Number(imagen.dict.match(/\/Width\s+(\d+)/)?.[1] ?? 0);
    const height = Number(imagen.dict.match(/\/Height\s+(\d+)/)?.[1] ?? 0);
    const bits = Number(imagen.dict.match(/\/BitsPerComponent\s+(\d+)/)?.[1] ?? 0);
    const componentes = componentesColorImagen(imagen.dict, objetos);
    if (
      !width ||
      !height ||
      bits !== 8 ||
      ![1, 3].includes(componentes) ||
      width * height > MAX_PIXELES_IMAGEN
    ) {
      throw new ErrorApp(422, 'El PDF usa un formato de imagen no admitido.');
    }

    const datosImagen = descomprimirFlate(imagen);
    const esperado = width * height * componentes;
    if (!datosImagen || datosImagen.length < esperado) {
      throw new ErrorApp(422, 'No se pudieron extraer las imágenes del PDF.');
    }
    let rgb;
    if (componentes === 3) {
      rgb = Buffer.from(datosImagen.subarray(0, esperado));
    } else {
      rgb = Buffer.alloc(width * height * 3);
      for (let i = 0; i < width * height; i++) {
        const gris = datosImagen[i];
        rgb[i * 3] = gris;
        rgb[i * 3 + 1] = gris;
        rgb[i * 3 + 2] = gris;
      }
    }
    if (paginas.length > 1) break;
    paginas.push({ width, height, data: rgb });
  }

  if (paginas.length < 2) {
    throw new ErrorApp(
      422,
      'El PDF no contiene las dos páginas del informe de composición corporal de la báscula.'
    );
  }
  return paginas.slice(0, 2).map((pagina, indice) => ({
    ...pagina,
    sx: pagina.width / ANCHO_REFERENCIA,
    sy: pagina.height / ALTOS_REFERENCIA[indice],
  }));
}

// ── Recortes y OCR ─────────────────────────────────────────────────────────
function crearPngRecorte(pagina, rect, escala = 2, pad = 24) {
  const x0 = Math.max(0, Math.round(rect.x * pagina.sx));
  const y0 = Math.max(0, Math.round(rect.y * pagina.sy));
  const ww = Math.max(1, Math.min(pagina.width - x0, Math.round(rect.w * pagina.sx)));
  const hh = Math.max(1, Math.min(pagina.height - y0, Math.round(rect.h * pagina.sy)));
  const outW = Math.max(1, Math.round(ww * escala));
  const outH = Math.max(1, Math.round(hh * escala));
  const fullW = outW + pad * 2;
  const fullH = outH + pad * 2;
  const salida = Buffer.alloc(fullW * fullH * 3, 255);

  if (escala === 1) {
    for (let oy = 0; oy < hh; oy++) {
      const src = ((y0 + oy) * pagina.width + x0) * 3;
      const dst = ((oy + pad) * fullW + pad) * 3;
      pagina.data.copy(salida, dst, src, src + ww * 3);
    }
    return codificarPng(fullW, fullH, salida);
  }

  const muestra = (sx, sy) => {
    const px = Math.min(ww - 1, Math.max(0, sx));
    const py = Math.min(hh - 1, Math.max(0, sy));
    const i = ((y0 + py) * pagina.width + (x0 + px)) * 3;
    return [pagina.data[i], pagina.data[i + 1], pagina.data[i + 2]];
  };

  for (let oy = 0; oy < outH; oy++) {
    for (let ox = 0; ox < outW; ox++) {
      const sx = (ox + 0.5) / escala - 0.5;
      const sy = (oy + 0.5) / escala - 0.5;
      const ix = Math.floor(sx);
      const iy = Math.floor(sy);
      const fx = sx - ix;
      const fy = sy - iy;
      const c00 = muestra(ix, iy);
      const c10 = muestra(ix + 1, iy);
      const c01 = muestra(ix, iy + 1);
      const c11 = muestra(ix + 1, iy + 1);
      const dest = ((oy + pad) * fullW + (ox + pad)) * 3;
      for (let k = 0; k < 3; k++) {
        const valor =
          (c00[k] * (1 - fx) + c10[k] * fx) * (1 - fy) +
          (c01[k] * (1 - fx) + c11[k] * fx) * fy;
        salida[dest + k] = Math.round(valor);
      }
    }
  }
  return codificarPng(fullW, fullH, salida);
}

function limpiarTextoOcr(texto) {
  return String(texto ?? '')
    .replace(/\r/g, '')
    .replace(/\f/g, '')
    .replace(/\u00a0/g, ' ')
    .trim();
}

async function reconocer(
  worker,
  pagina,
  rect,
  { psm = PSM.SINGLE_LINE, escala = 2, pad = 24, whitelist } = {}
) {
  const png = crearPngRecorte(pagina, rect, escala, pad);
  const opciones = { tessedit_pageseg_mode: psm };
  if (whitelist) opciones.tessedit_char_whitelist = whitelist;
  const { data } = await worker.recognize(png, opciones, { text: true });
  return limpiarTextoOcr(data.text);
}

// ── Interpretación de texto y números ──────────────────────────────────────
const sinAcentos = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

function normalizarNumeros(texto) {
  return String(texto ?? '')
    .replace(/[\u2212\u2012\u2013\u2014]/g, '-')
    .replace(/([+-])\s+(?=\d)/g, '$1')
    .replace(/(\d),(\d)/g, '$1.$2');
}

function numerosDe(texto) {
  return (normalizarNumeros(texto).match(/[+-]?\d+(?:\.\d+)?/g) ?? [])
    .map(Number)
    .filter(Number.isFinite);
}

function primerNumero(texto) {
  const numeros = numerosDe(texto);
  return numeros.length ? numeros[0] : null;
}

function numerosPositivosDe(texto) {
  return (normalizarNumeros(texto).match(/\d+(?:\.\d+)?/g) ?? [])
    .map(Number)
    .filter(Number.isFinite);
}

function parsearRango(texto) {
  const t = normalizarNumeros(texto).replace(/\s+/g, ' ').trim();
  const menorIgual = t.match(/(?:<=|=<|≤)\s*(\d+(?:\.\d+)?)/);
  if (menorIgual) {
    return { min: 0, max: Number(menorIgual[1]), texto: `<=${menorIgual[1]}` };
  }
  const mayorIgual = t.match(/(?:>=|=>|≥)\s*(\d+(?:\.\d+)?)/);
  if (mayorIgual) {
    return { min: Number(mayorIgual[1]), max: null, texto: `>=${mayorIgual[1]}` };
  }
  const rango = t.match(/(\d+(?:\.\d+)?)\s*(?:-|~|a)\s*(\d+(?:\.\d+)?)/i);
  if (rango) {
    const min = Number(rango[1]);
    const max = Number(rango[2]);
    if (Number.isFinite(min) && Number.isFinite(max)) {
      return { min, max, texto: `${rango[1]}~${rango[2]}` };
    }
  }
  return null;
}

function lineasExigidas(texto, cantidad, etiqueta) {
  const lineas = String(texto ?? '')
    .split(/\r?\n/)
    .map((linea) => linea.trim())
    .filter(Boolean);
  if (lineas.length !== cantidad) {
    throw new ErrorApp(422, `No se pudo leer ${etiqueta} en el PDF.`);
  }
  return lineas;
}

function numeroExigido(texto, etiqueta) {
  const numero = primerNumero(texto);
  if (numero === null) {
    throw new ErrorApp(422, `No se pudo leer ${etiqueta} en el PDF.`);
  }
  return numero;
}

function rangoExigido(texto, etiqueta) {
  const rango = parsearRango(texto);
  if (!rango) {
    throw new ErrorApp(422, `No se pudo leer ${etiqueta} en el PDF.`);
  }
  return rango;
}

function parsearFecha(texto) {
  const t = normalizarNumeros(texto);
  const coincidencia = t.match(/(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})/);
  if (!coincidencia) return null;
  const dia = Number(coincidencia[1]);
  const mes = Number(coincidencia[2]);
  const anio = Number(coincidencia[3]);
  const ymd = `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(
    dia
  ).padStart(2, '0')}`;
  return esFechaValida(ymd) ? ymd : null;
}

function normalizarGenero(texto) {
  const t = sinAcentos(texto).toLowerCase();
  if (/hombres?\b/.test(t) || /masculino\b/.test(t)) return 'Hombre';
  if (/mujeres?\b/.test(t) || /femenino\b/.test(t)) return 'Mujer';
  if (/\botro\b/.test(t)) return 'Otro';
  const limpio = sinAcentos(texto)
    .replace(/^.*?:\s*/, '')
    .replace(/[^A-Za-z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!limpio) return null;
  return limpio.charAt(0).toUpperCase() + limpio.slice(1).toLowerCase();
}

// ── Detección de píxeles (casillas y tabla de formas del cuerpo) ───────────
function pixelEn(pagina, x, y) {
  if (x < 0 || y < 0 || x >= pagina.width || y >= pagina.height) {
    return [255, 255, 255];
  }
  const i = (y * pagina.width + x) * 3;
  return [pagina.data[i], pagina.data[i + 1], pagina.data[i + 2]];
}

const esAzul = (r, _g, b) => b > 140 && b - r > 45;

function ratioCheckbox(pagina, refX, refY, refSize = 31) {
  const bx = Math.round(refX * pagina.sx);
  const by = Math.round(refY * pagina.sy);
  const ancho = Math.max(1, Math.round(refSize * pagina.sx));
  const alto = Math.max(1, Math.round(refSize * pagina.sy));
  const margenX = Math.max(2, Math.round(8 * pagina.sx));
  const margenY = Math.max(2, Math.round(8 * pagina.sy));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let yy = by - margenY; yy <= by + alto + margenY; yy++) {
    for (let xx = bx - margenX; xx <= bx + ancho + margenX; xx++) {
      const [r, g, b] = pixelEn(pagina, xx, yy);
      if (esAzul(r, g, b)) {
        if (xx < minX) minX = xx;
        if (xx > maxX) maxX = xx;
        if (yy < minY) minY = yy;
        if (yy > maxY) maxY = yy;
      }
    }
  }
  if (maxX < 0) return 0;

  const insetX = Math.max(1, Math.round(5 * pagina.sx));
  const insetY = Math.max(1, Math.round(5 * pagina.sy));
  let azules = 0;
  let total = 0;
  for (let yy = minY + insetY; yy <= maxY - insetY; yy++) {
    for (let xx = minX + insetX; xx <= maxX - insetX; xx++) {
      const [r, g, b] = pixelEn(pagina, xx, yy);
      total += 1;
      if (esAzul(r, g, b)) azules += 1;
    }
  }
  return total > 0 ? azules / total : 0;
}

function opcionMarcada(pagina, xs, refY) {
  let mejor = null;
  let mejorRatio = 0.1;
  xs.forEach((x, indice) => {
    const ratio = ratioCheckbox(pagina, x, refY);
    if (ratio > mejorRatio) {
      mejor = indice;
      mejorRatio = ratio;
    }
  });
  return mejor;
}

const FORMAS_COLUMNAS = [
  [29, 707],
  [707, 1389],
  [1389, 2070],
];
const FORMAS_FILAS = [
  [1309, 1447],
  [1447, 1602],
  [1602, 1749],
];
const FORMAS_ETIQUETAS = [
  ['Muscular fuerte', 'Musculatura estándar', 'Obeso'],
  ['Delgado con músculos', 'Normal', 'Sobrepeso'],
  ['Delgado', 'Falta de ejercicio', 'Sobrepeso potencial'],
];

function detectarClasificacionCorporal(pagina) {
  let mejor = { ratio: 0, etiqueta: null };
  FORMAS_FILAS.forEach(([y0], fi) => {
    FORMAS_COLUMNAS.forEach(([x0, x1], ci) => {
      // Banda superior de la celda, por encima del texto centrado.
      const ax0 = Math.round((x0 + 20) * pagina.sx);
      const ax1 = Math.round((x1 - 20) * pagina.sx);
      const ay0 = Math.round((y0 + 8) * pagina.sy);
      const ay1 = Math.round((y0 + 30) * pagina.sy);
      let azules = 0;
      let total = 0;
      for (let yy = ay0; yy <= ay1; yy += 2) {
        for (let xx = ax0; xx <= ax1; xx += 2) {
          const [r, g, b] = pixelEn(pagina, xx, yy);
          total += 1;
          if (esAzul(r, g, b)) azules += 1;
        }
      }
      const ratio = total > 0 ? azules / total : 0;
      if (ratio > mejor.ratio) {
        mejor = { ratio, etiqueta: FORMAS_ETIQUETAS[fi][ci] };
      }
    });
  });
  return mejor.ratio >= 0.5 ? mejor.etiqueta : null;
}

// ── Bloques segmentarios ───────────────────────────────────────────────────
const SEGMENTOS = SEGMENTOS_COMPOSICION.map((segmento) => segmento.clave);

const BLOQUES_SEGMENTOS = [
  {
    familia: 'equilibrio',
    pagina: 0,
    conKg: true,
    claves: (segmento) => ({
      kg: `${segmento}_masa_magra_blanda_kg`,
      pct: `${segmento}_masa_magra_blanda_pct`,
    }),
    rects: {
      brazo_izquierdo: { x: 30, y: 2515, w: 240, h: 210 },
      brazo_derecho: { x: 480, y: 2515, w: 230, h: 210 },
      tronco: { x: 30, y: 2735, w: 240, h: 190 },
      pierna_izquierda: { x: 30, y: 2960, w: 240, h: 190 },
      pierna_derecha: { x: 460, y: 2960, w: 260, h: 195 },
    },
  },
  {
    familia: 'analisis',
    pagina: 0,
    conKg: true,
    claves: (segmento) => ({
      kg: `${segmento}_masa_magra_kg`,
      pct: `${segmento}_masa_magra_pct`,
    }),
    rects: {
      brazo_izquierdo: { x: 700, y: 2515, w: 240, h: 210 },
      brazo_derecho: { x: 1150, y: 2515, w: 220, h: 210 },
      tronco: { x: 700, y: 2735, w: 240, h: 190 },
      pierna_izquierda: { x: 700, y: 2960, w: 250, h: 190 },
      pierna_derecha: { x: 1140, y: 2960, w: 250, h: 190 },
    },
  },
  {
    familia: 'proporcion_muscular',
    pagina: 1,
    conKg: false,
    claves: (segmento) => ({
      pct: `${segmento}_proporcion_muscular_pct`,
    }),
    rects: {
      brazo_izquierdo: { x: 180, y: 340, w: 230, h: 130 },
      brazo_derecho: { x: 650, y: 340, w: 230, h: 130 },
      tronco: { x: 180, y: 550, w: 230, h: 130 },
      pierna_izquierda: { x: 170, y: 775, w: 250, h: 125 },
      pierna_derecha: { x: 650, y: 775, w: 250, h: 125 },
    },
  },
  {
    familia: 'grasa',
    pagina: 1,
    conKg: false,
    claves: (segmento) => ({
      pct: `${segmento}_grasa_segmentaria_pct`,
    }),
    rects: {
      brazo_izquierdo: { x: 1210, y: 340, w: 230, h: 130 },
      brazo_derecho: { x: 1680, y: 340, w: 230, h: 130 },
      tronco: { x: 1210, y: 550, w: 230, h: 130 },
      pierna_izquierda: { x: 1200, y: 775, w: 250, h: 125 },
      pierna_derecha: { x: 1680, y: 775, w: 250, h: 125 },
    },
  },
];

function clasificarCualitativoSegmento(texto) {
  const t = sinAcentos(texto).toLowerCase();
  if (/cumpl/.test(t)) return 'Cumplida';
  if (/debaj|deh|baj/.test(t)) return 'Por debajo';
  if (/alt/.test(t)) return 'Alto';
  if (/encima/.test(t)) return 'Por encima';
  return null;
}

function interpretarBloqueSegmento(texto, conKg) {
  const numeros = numerosPositivosDe(texto);
  if (conKg) {
    return {
      kg: numeros.length >= 2 ? numeros[0] : null,
      pct: numeros.length >= 2 ? numeros[1] : null,
      cualitativo: clasificarCualitativoSegmento(texto),
    };
  }
  return {
    kg: null,
    pct: numeros.length >= 1 ? numeros[0] : null,
    cualitativo: clasificarCualitativoSegmento(texto),
  };
}

async function leerBloquesSegmentos(worker, paginas) {
  const valores = {};
  const segmentos = {};
  for (const bloque of BLOQUES_SEGMENTOS) {
    const pagina = paginas[bloque.pagina];
    const cualitativos = {};
    for (const segmento of SEGMENTOS) {
      const rect = bloque.rects[segmento];
      let elegido = null;
      for (const intento of [
        { escala: 2, pad: 24 },
        { escala: 1, pad: 24 },
      ]) {
        const texto = await reconocer(worker, pagina, rect, {
          psm: PSM.SINGLE_BLOCK,
          ...intento,
        });
        const interpretado = interpretarBloqueSegmento(texto, bloque.conKg);
        const completo = bloque.conKg
          ? interpretado.kg !== null && interpretado.pct !== null
          : interpretado.pct !== null;
        const puntaje =
          (completo ? 2 : 0) + (interpretado.cualitativo !== null ? 1 : 0);
        if (!elegido || puntaje > elegido.puntaje) {
          elegido = { interpretado, puntaje, completo };
        }
        if (completo && interpretado.cualitativo !== null) break;
      }
      if (!elegido?.completo) {
        throw new ErrorApp(
          422,
          'No se pudo leer correctamente uno de los valores segmentarios del PDF.'
        );
      }
      const claves = bloque.claves(segmento);
      if (claves.kg) valores[claves.kg] = elegido.interpretado.kg;
      if (claves.pct) valores[claves.pct] = elegido.interpretado.pct;
      if (elegido.interpretado.cualitativo) {
        cualitativos[segmento] = elegido.interpretado.cualitativo;
      }
    }
    segmentos[bloque.familia] = cualitativos;
  }
  return { valores, segmentos };
}

// ── Valoraciones y validación final ────────────────────────────────────────
const CAMPOS_ESTADO_RANGO = [
  'agua_corporal_l',
  'proteina_kg',
  'masa_osea_kg',
  'grasa_subcutanea_pct',
  'metabolismo_basal_kcal',
  'masa_libre_grasa_kg',
  'indice_masa_muscular_pct',
  'masa_grasa_subcutanea_kg',
  'masa_muscular_esqueletica_pct',
  'proporcion_hueso_pct',
  'proteinas_pct',
  'agua_corporal_total_pct',
  'smi',
  'relacion_cintura_cadera',
];

function estadoPorRango(valor, rango, { usarAlto = false } = {}) {
  if (valor === null || valor === undefined || !rango) return null;
  const min = Number(rango.min);
  const max = rango.max === null || rango.max === undefined ? null : Number(rango.max);
  if (Number.isFinite(min) && valor < min) return 'por debajo';
  if (max !== null && Number.isFinite(max) && valor > max) {
    return usarAlto ? 'alto' : 'por encima';
  }
  return 'normal';
}

function validarDatosImportados(datos) {
  for (const campo of CAMPOS_COMPOSICION) {
    const valor = datos[campo.clave];
    if (valor === null || valor === undefined) continue;
    if (campo.tipo === 'texto') {
      const texto = String(valor).trim();
      if (!texto) {
        datos[campo.clave] = null;
        continue;
      }
      if (campo.maxLength && texto.length > campo.maxLength) {
        throw new ErrorApp(
          422,
          `El texto de ${campo.etiqueta} leído del PDF excede la longitud permitida.`
        );
      }
      datos[campo.clave] = texto;
      continue;
    }
    const numero = Number(valor);
    if (
      !Number.isFinite(numero) ||
      (campo.tipo === 'entero' && !Number.isInteger(numero)) ||
      numero < campo.min ||
      numero > campo.max
    ) {
      throw new ErrorApp(
        422,
        `El valor de ${campo.etiqueta} leído del PDF está fuera del rango permitido.`
      );
    }
    datos[campo.clave] = numero;
  }
}

// ── Procesamiento completo ─────────────────────────────────────────────────
async function procesarPdf(bufferPdf) {
  const paginas = extraerPaginasPdf(bufferPdf);
  const [p1, p2] = paginas;

  let worker;
  try {
    worker = await createWorker('spa', OEM.LSTM_ONLY, {
      langPath: DIR_TESSDATA,
      gzip: true,
      cacheMethod: 'none',
    });
  } catch (error) {
    console.error('[Importar PDF] No se pudo iniciar el OCR:', error?.message ?? error);
    throw new ErrorApp(
      500,
      'El servicio de lectura de PDF no está disponible. Intente nuevamente más tarde.'
    );
  }

  try {
    // ── Encabezado ────────────────────────────────────────────────────────
    const textoAltura = await reconocer(
      worker,
      p1,
      { x: 460, y: 215, w: 100, h: 54 },
      { whitelist: '0123456789' }
    );
    const textoEdad = await reconocer(worker, p1, { x: 790, y: 208, w: 220, h: 74 });
    const textoGenero = await reconocer(worker, p1, { x: 1160, y: 208, w: 380, h: 74 });
    const textoFecha = await reconocer(worker, p1, { x: 1680, y: 208, w: 390, h: 74 });

    const alturaCm = primerNumero(textoAltura);
    const edadAnios = primerNumero(textoEdad);
    const genero = normalizarGenero(textoGenero);
    const fecha = parsearFecha(textoFecha);
    if (fecha === null || edadAnios === null || alturaCm === null) {
      throw new ErrorApp(
        422,
        'El PDF no parece ser un informe de composición corporal de la báscula (no se pudo leer el encabezado).'
      );
    }

    // ── Tabla principal de composición corporal (página 1) ────────────────
    const lineasMainValores = lineasExigidas(
      await reconocer(
        worker,
        p1,
        { x: 255, y: 475, w: 155, h: 490 },
        { psm: PSM.SINGLE_BLOCK }
      ),
      4,
      'la tabla de composición corporal'
    );
    const [aguaCorporalL, proteinaKg, masaOseaKg, masaGrasaKg] =
      lineasMainValores.map((linea) =>
        numeroExigido(linea, 'la tabla de composición corporal')
      );

    const lineasMainRangos = lineasExigidas(
      await reconocer(
        worker,
        p1,
        { x: 1150, y: 495, w: 220, h: 440 },
        { psm: PSM.SINGLE_BLOCK }
      ),
      4,
      'los rangos de composición corporal'
    );
    const [rangoAguaL, rangoProteinaKg, rangoMasaOseaKg, rangoMasaGrasaKg] =
      lineasMainRangos.map((linea) =>
        rangoExigido(linea, 'los rangos de composición corporal')
      );

    const masaLibresGrasaKg = numeroExigido(
      await reconocer(worker, p1, { x: 640, y: 570, w: 140, h: 60 }),
      'la masa magra blanda'
    );
    const masaLibreGrasaTopKg = numeroExigido(
      await reconocer(worker, p1, { x: 810, y: 690, w: 140, h: 70 }),
      'la masa libre de grasa'
    );

    // ── Análisis de la grasa muscular (barras) ────────────────────────────
    const pesoKg = numeroExigido(
      await reconocer(worker, p1, { x: 572, y: 1272, w: 170, h: 46 }),
      'el peso'
    );
    const masaGrasaBarraKg = numeroExigido(
      await reconocer(worker, p1, { x: 576, y: 1384, w: 170, h: 46 }),
      'la masa grasa corporal'
    );
    const masaMuscularEsqueleticaBarraKg = numeroExigido(
      await reconocer(worker, p1, { x: 652, y: 1496, w: 150, h: 46 }),
      'el músculo esquelético'
    );

    const lineasMagrasRangos = lineasExigidas(
      await reconocer(
        worker,
        p1,
        { x: 1135, y: 1255, w: 240, h: 275 },
        { psm: PSM.SINGLE_BLOCK }
      ),
      3,
      'los rangos de grasa muscular'
    );
    const [rangoPeso, _rangoGrasaBarra, rangoMusculoEsqueletico] =
      lineasMagrasRangos.map((linea) =>
        rangoExigido(linea, 'los rangos de grasa muscular')
      );

    // ── Diagnóstico de obesidad (página 1) ────────────────────────────────
    const imc = numeroExigido(
      await reconocer(worker, p1, { x: 566, y: 1870, w: 120, h: 42 }),
      'el IMC'
    );
    const grasaCorporalPct = numeroExigido(
      await reconocer(worker, p1, { x: 556, y: 1974, w: 120, h: 42 }),
      'el porcentaje de grasa corporal'
    );
    const grasaVisceralIndice = numeroExigido(
      await reconocer(worker, p1, { x: 402, y: 2098, w: 90, h: 60 }),
      'la grasa visceral'
    );

    const lineasDiagRangos = lineasExigidas(
      await reconocer(
        worker,
        p1,
        { x: 1160, y: 1850, w: 200, h: 160 },
        { psm: PSM.SINGLE_BLOCK }
      ),
      2,
      'los rangos de diagnóstico de obesidad'
    );
    const [rangoImc, rangoGrasaCorporal] = lineasDiagRangos.map((linea) =>
      rangoExigido(linea, 'los rangos de diagnóstico de obesidad')
    );

    // ── Datos adicionales (columna derecha de la página 1) ────────────────
    const grasaSubcutaneaPct = numeroExigido(
      await reconocer(worker, p1, { x: 1620, y: 950, w: 230, h: 62 }),
      'la grasa subcutánea'
    );
    const rangoGrasaSubcutanea = rangoExigido(
      await reconocer(worker, p1, { x: 1850, y: 950, w: 215, h: 62 }),
      'el rango de grasa subcutánea'
    );

    const metabolismoBasalKcal = numeroExigido(
      await reconocer(worker, p1, { x: 1620, y: 1068, w: 230, h: 62 }),
      'el metabolismo basal'
    );
    const rangoMetabolismoBasal = rangoExigido(
      await reconocer(worker, p1, { x: 1850, y: 1068, w: 215, h: 62 }),
      'el rango de metabolismo basal'
    );

    const masaLibreGrasaSidebarKg = numeroExigido(
      await reconocer(worker, p1, { x: 1620, y: 1168, w: 230, h: 62 }),
      'la masa libre de grasa'
    );
    const rangoMasaLibreGrasa = rangoExigido(
      await reconocer(worker, p1, { x: 1850, y: 1168, w: 230, h: 62 }),
      'el rango de masa libre de grasa'
    );

    const masaMuscularEsqueleticaSidebarKg = numeroExigido(
      await reconocer(worker, p1, { x: 1620, y: 1274, w: 230, h: 66 }),
      'el músculo esquelético'
    );
    const rangoMusculoEsqueleticoSidebar = rangoExigido(
      await reconocer(worker, p1, { x: 1850, y: 1274, w: 230, h: 66 }),
      'el rango de músculo esquelético'
    );

    const edadMetabolicaAnios = numeroExigido(
      await reconocer(worker, p1, { x: 1680, y: 1380, w: 140, h: 65 }),
      'la edad metabólica'
    );

    // ── Puntuación de condición física y control de peso ──────────────────
    const puntuacionCondicionFisica = numeroExigido(
      await reconocer(
        worker,
        p1,
        { x: 1790, y: 2825, w: 150, h: 85 },
        { escala: 1, pad: 24, whitelist: '0123456789./' }
      ),
      'la puntuación de condición física'
    );

    const lineasControl = lineasExigidas(
      await reconocer(
        worker,
        p1,
        { x: 1830, y: 3108, w: 160, h: 265 },
        { psm: PSM.SINGLE_BLOCK }
      ),
      4,
      'el control de peso'
    );
    const [pesoDeseadoKg, controlPesoKg, controlGrasaKg, controlMuscularKg] =
      lineasControl.map((linea) => numeroExigido(linea, 'el control de peso'));

    // ── Casillas: evaluación nutricional, diagnóstico, equilibrio y fuerza ─
    const evaluacionNutricional = {};
    const filasNutricion = [
      ['agua_corporal', 466],
      ['proteina', 555],
      ['masa_grasa', 642],
      ['masa_osea', 730],
    ];
    const columnasNutricion = [1612, 1776, 1971];
    const etiquetasNutricion = ['normal', 'deficiente', 'sobre'];
    for (const [clave, y] of filasNutricion) {
      const indice = opcionMarcada(p1, columnasNutricion, y);
      if (indice !== null) evaluacionNutricional[clave] = etiquetasNutricion[indice];
    }

    const estados = {};
    const indiceImc = opcionMarcada(p1, [1498, 1671, 1805, 1920], 1625);
    if (indiceImc !== null) {
      estados.imc = ['por debajo', 'normal', 'sobre', 'muy alto'][indiceImc];
    }
    const indicePbf = opcionMarcada(p1, [1599, 1729, 1909], 1741);
    if (indicePbf !== null) {
      estados.grasa_corporal_pct = ['normal', 'obesidad media', 'obesidad'][indicePbf];
    }

    const equilibrioTextual = {};
    const filasEquilibrio = [
      ['equilibrio_superior', 1967],
      ['equilibrio_inferior', 2076],
      ['equilibrio_superior_inferior', 2178],
    ];
    const columnasEquilibrio = [1574, 1758, 1985];
    const etiquetasEquilibrio = [
      'Equilibrado',
      'Ligeramente desequilibrado',
      'Extremadamente desequilibrado',
    ];
    for (const [clave, y] of filasEquilibrio) {
      const indice = opcionMarcada(p1, columnasEquilibrio, y);
      if (indice !== null) equilibrioTextual[clave] = etiquetasEquilibrio[indice];
    }

    const fuerzaCorporal = {};
    const filasFuerza = [
      ['superior', 2381],
      ['inferior', 2452],
      ['musculo', 2524],
    ];
    const columnasFuerza = [1574, 1706, 1889];
    const etiquetasFuerza = ['normal', 'insuficiente', 'desarrollado'];
    for (const [clave, y] of filasFuerza) {
      const indice = opcionMarcada(p1, columnasFuerza, y);
      if (indice !== null) fuerzaCorporal[clave] = etiquetasFuerza[indice];
    }

    // ── Datos adicionales (tabla de la página 2) ──────────────────────────
    const lineasP2Valores = lineasExigidas(
      await reconocer(
        worker,
        p2,
        { x: 1120, y: 1880, w: 180, h: 560 },
        { psm: PSM.SINGLE_BLOCK }
      ),
      8,
      'los datos adicionales'
    );
    const [
      indiceMasaMuscularPct,
      masaGrasaSubcutaneaKg,
      masaMuscularEsqueleticaPct,
      proporcionHuesoPct,
      proteinasPct,
      aguaCorporalTotalPct,
      smi,
      relacionCinturaCadera,
    ] = lineasP2Valores.map((linea) => numeroExigido(linea, 'los datos adicionales'));

    const lineasP2Rangos = lineasExigidas(
      await reconocer(
        worker,
        p2,
        { x: 1580, y: 1880, w: 280, h: 565 },
        { psm: PSM.SINGLE_BLOCK }
      ),
      8,
      'los rangos de los datos adicionales'
    );
    const [
      rangoIndiceMasaMuscular,
      rangoMasaGrasaSubcutanea,
      rangoMusculoEsqueleticoPct,
      rangoProporcionHueso,
      rangoProteinas,
      rangoAguaCorporalTotal,
      rangoSmi,
      rangoRelacionCinturaCadera,
    ] = lineasP2Rangos.map((linea) =>
      rangoExigido(linea, 'los rangos de los datos adicionales')
    );

    // ── Formas del cuerpo y recomendaciones (página 2) ────────────────────
    const clasificacionCorporal = detectarClasificacionCorporal(p2);
    const textoRecomendaciones = await reconocer(
      worker,
      p2,
      { x: 35, y: 2585, w: 2030, h: 240 },
      { psm: PSM.SINGLE_BLOCK }
    );
    const recomendaciones = textoRecomendaciones
      .split(/\r?\n/)
      .map((linea) => linea.replace(/^\|\s*/, '').trim())
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    // ── Bloques segmentarios (páginas 1 y 2) ──────────────────────────────
    const { valores: valoresSegmentos, segmentos } = await leerBloquesSegmentos(
      worker,
      paginas
    );

    // ── Ensamblado de los 68 campos ───────────────────────────────────────
    const datos = Object.fromEntries(
      CAMPOS_COMPOSICION.map((campo) => [campo.clave, null])
    );
    Object.assign(datos, {
      edad_anios: edadAnios,
      genero,
      altura_cm: alturaCm,
      puntuacion_condicion_fisica: puntuacionCondicionFisica,
      peso_kg: pesoKg,
      imc,
      grasa_corporal_pct: grasaCorporalPct,
      masa_grasa_kg: masaGrasaKg,
      grasa_visceral_indice: grasaVisceralIndice,
      grasa_subcutanea_pct: grasaSubcutaneaPct,
      masa_grasa_subcutanea_kg: masaGrasaSubcutaneaKg,
      masa_libre_grasa_kg: masaLibreGrasaTopKg,
      masa_magra_blanda_kg: masaLibresGrasaKg,
      masa_muscular_kg: null,
      masa_muscular_esqueletica_kg: masaMuscularEsqueleticaBarraKg,
      masa_muscular_esqueletica_pct: masaMuscularEsqueleticaPct,
      indice_masa_muscular_pct: indiceMasaMuscularPct,
      smi,
      masa_osea_kg: masaOseaKg,
      proporcion_hueso_pct: proporcionHuesoPct,
      agua_corporal_total_pct: aguaCorporalTotalPct,
      agua_corporal_l: aguaCorporalL,
      proteinas_pct: proteinasPct,
      proteina_kg: proteinaKg,
      metabolismo_basal_kcal: metabolismoBasalKcal,
      edad_metabolica_anios: edadMetabolicaAnios,
      peso_deseado_kg: pesoDeseadoKg,
      control_peso_kg: controlPesoKg,
      control_grasa_kg: controlGrasaKg,
      control_muscular_kg: controlMuscularKg,
      complexion: null,
      frecuencia_cardiaca_reposo_lpm: null,
      relacion_cintura_cadera: relacionCinturaCadera,
      clasificacion_corporal: clasificacionCorporal,
      recomendaciones: recomendaciones || null,
      ...equilibrioTextual,
      ...valoresSegmentos,
    });

    // ── Rangos informados por la escala ───────────────────────────────────
    const rangos = {
      agua_corporal_l: rangoAguaL,
      proteina_kg: rangoProteinaKg,
      masa_osea_kg: rangoMasaOseaKg,
      masa_grasa_kg: rangoMasaGrasaKg,
      peso_kg: rangoPeso,
      masa_muscular_esqueletica_kg: rangoMusculoEsqueleticoSidebar,
      imc: rangoImc,
      grasa_corporal_pct: rangoGrasaCorporal,
      grasa_subcutanea_pct: rangoGrasaSubcutanea,
      metabolismo_basal_kcal: rangoMetabolismoBasal,
      masa_libre_grasa_kg: rangoMasaLibreGrasa,
      indice_masa_muscular_pct: rangoIndiceMasaMuscular,
      masa_grasa_subcutanea_kg: rangoMasaGrasaSubcutanea,
      masa_muscular_esqueletica_pct: rangoMusculoEsqueleticoPct,
      proporcion_hueso_pct: rangoProporcionHueso,
      proteinas_pct: rangoProteinas,
      agua_corporal_total_pct: rangoAguaCorporalTotal,
      smi: rangoSmi,
      relacion_cintura_cadera: rangoRelacionCinturaCadera,
    };

    // Estados del análisis de la grasa muscular (por debajo / normal / alto).
    for (const [clave, valor, rango] of [
      ['peso_kg', pesoKg, rangos.peso_kg],
      ['masa_grasa_kg', masaGrasaKg, rangos.masa_grasa_kg],
      [
        'masa_muscular_esqueletica_kg',
        masaMuscularEsqueleticaBarraKg,
        rangos.masa_muscular_esqueletica_kg,
      ],
    ]) {
      const estado = estadoPorRango(valor, rango, { usarAlto: true });
      if (estado) estados[clave] = estado;
    }
    // Estados derivados del rango para los campos que solo imprimen rango.
    for (const clave of CAMPOS_ESTADO_RANGO) {
      const estado = estadoPorRango(datos[clave], rangos[clave]);
      if (estado) estados[clave] = estado;
    }

    const evaluacionesEscala = {
      estados,
      rangos,
      segmentos,
      evaluacion_nutricional: evaluacionNutricional,
      fuerza_corporal: fuerzaCorporal,
    };

    validarDatosImportados(datos);
    if (JSON.stringify(evaluacionesEscala).length > 16000) {
      throw new ErrorApp(
        422,
        'Las valoraciones de la escala leídas del PDF exceden el tamaño permitido.'
      );
    }

    // Evita advertencias por variables de control leídas y no usadas.
    void masaGrasaBarraKg;
    void masaLibreGrasaSidebarKg;
    void masaMuscularEsqueleticaSidebarKg;
    void _rangoGrasaBarra;

    return {
      fecha,
      datos,
      evaluaciones_escala: evaluacionesEscala,
    };
  } catch (error) {
    if (error instanceof ErrorApp) throw error;
    console.error('[Importar PDF] Error al procesar el informe:', error?.message ?? error);
    throw new ErrorApp(
      422,
      'No se pudo leer el PDF. Verifique que sea un informe de composición corporal de la báscula.'
    );
  } finally {
    try {
      await worker.terminate();
    } catch {
      // El worker ya se liberó o se cerró por error.
    }
  }
}
