import PDFDocument from 'pdfkit';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { fechaDiaSQL, fechaVenezuela, horaVenezuela } from '../utils/fechas.js';
import { calcularEdad } from '../utils/serializar.js';

/**
 * Generador de PDF para cualquier estudio clínico.
 *
 * Recorre `examenResumen(...).resultados` (ya cruzado con
 * `tipos_estudio.definicion_campos`) y respeta:
 *  - `parametro.seccion`: agrupa bajo un título (vacío = sin título).
 *  - `parametro.grupo`: une los valores de un mismo grupo en una sola fila
 *    (ej. Morfología eritrocitaria: tamaño · color · forma).
 */

const COLOR = {
  tinta: '#1F2937',
  suave: '#6B7280',
  tenue: '#9CA3AF',
  linea: '#D8DCE3',
  lineaSuave: '#E8EAED',
  carmesi: '#9B1B30',
  carmesiOscuro: '#6E1322',
  alerta: '#A3342B',
  fondo: '#F8F7F6',
  fondoTabla: '#FBFAF9',
  bandaOk: '#EDF5F0',
  okTexto: '#2F6B4F',
  bandaAlerta: '#FBEFEC',
};

const CATEGORIA = {
  laboratorio: { etiqueta: 'Laboratorio clínico', color: COLOR.carmesi },
  imagen: { etiqueta: 'Imagenología', color: '#2B5F8A' },
  biometria: { etiqueta: 'Composición corporal', color: '#3F7D5C' },
  consulta: { etiqueta: 'Consulta médica', color: '#52525B' },
};

const MARGEN = 48;
const PIE_ALTO = 24;
const FRANJA_SUPERIOR = 5;

// ── Tipografía ──────────────────────────────────────────────────────────
// Se usa una fuente embebida (IBM Plex Sans) en lugar de la Helvetica base
// de PDF: la Helvetica base-14 no tiene glifos para µ, ³, ⁶, ≥, ≤, por lo
// que unidades como "10³/µL" se veían corruptas. Si los archivos de fuente
// no están presentes (p. ej. no se copiaron al desplegar), se cae de vuelta
// a Helvetica para que el documento siga generándose sin romperse.
const DIR_FUENTES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'assets',
  'fonts'
);

function registrarFuentes(doc) {
  const archivo = (nombre) => path.join(DIR_FUENTES, nombre);
  const existe = existsSync(archivo('IBMPlexSans-Regular.ttf'));
  if (!existe) {
    return {
      base: 'Helvetica',
      medium: 'Helvetica-Bold',
      semibold: 'Helvetica-Bold',
      bold: 'Helvetica-Bold',
      italic: 'Helvetica-Oblique',
    };
  }
  doc.registerFont('Sans', archivo('IBMPlexSans-Regular.ttf'));
  doc.registerFont('Sans-Medium', archivo('IBMPlexSans-Medium.ttf'));
  doc.registerFont('Sans-SemiBold', archivo('IBMPlexSans-SemiBold.ttf'));
  doc.registerFont('Sans-Bold', archivo('IBMPlexSans-Bold.ttf'));
  doc.registerFont('Sans-Italic', archivo('IBMPlexSans-Italic.ttf'));
  return {
    base: 'Sans',
    medium: 'Sans-Medium',
    semibold: 'Sans-SemiBold',
    bold: 'Sans-Bold',
    italic: 'Sans-Italic',
  };
}

// ── Logo ────────────────────────────────────────────────────────────────
// Igual que con la fuente: si el archivo de marca no está presente, el
// encabezado cae de vuelta a un lockup de texto en vez de romper el PDF.
const LOGO_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'assets',
  'branding',
  'logo-horizontal.png'
);

function formatearFecha(valor) {
  const ymd = fechaDiaSQL(valor);
  if (!ymd) return '—';
  const [anio, mes, dia] = ymd.split('-');
  return `${dia}/${mes}/${anio}`;
}

function rangoTexto(min, max) {
  const hayMin = min !== null && min !== undefined && min !== '';
  const hayMax = max !== null && max !== undefined && max !== '';
  if (hayMin && hayMax) return `${min} – ${max}`;
  if (hayMin) return `≥ ${min}`;
  if (hayMax) return `≤ ${max}`;
  return '—';
}

function limpiarNombreArchivo(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase();
}

/** Construye secciones -> items (campos sueltos o grupos). */
function agruparResultados(resultados = []) {
  const secciones = [];
  const porSeccion = new Map();

  for (const resultado of resultados) {
    const parametro = resultado.parametro ?? {};
    const claveSeccion = parametro.seccion ?? '';
    let seccion = porSeccion.get(claveSeccion);
    if (!seccion) {
      seccion = { titulo: claveSeccion || null, items: [], porGrupo: new Map() };
      porSeccion.set(claveSeccion, seccion);
      secciones.push(seccion);
    }

    const claveGrupo = parametro.grupo ?? '';
    if (!claveGrupo) {
      seccion.items.push({ tipo: 'campo', resultado });
      continue;
    }

    let grupo = seccion.porGrupo.get(claveGrupo);
    if (!grupo) {
      grupo = { tipo: 'grupo', titulo: claveGrupo, resultados: [] };
      seccion.porGrupo.set(claveGrupo, grupo);
      seccion.items.push(grupo);
    }
    grupo.resultados.push(resultado);
  }

  return secciones;
}

/** '11.2' -> 11.2; null si no es numérico. */
function aNumero(valor) {
  const texto = String(valor ?? '').trim().replace(',', '.');
  if (!texto) return null;
  const numero = Number(texto);
  return Number.isNaN(numero) ? null : numero;
}

export function generarPdfEstudio({ estudio, paciente }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: MARGEN, bottom: MARGEN + PIE_ALTO, left: MARGEN, right: MARGEN },
      info: {
        Title: estudio?.tipo?.nombre
          ? `${estudio.tipo.nombre} — ${paciente?.usuario?.nombre ?? ''}`
          : 'Estudio clínico',
        Author: 'UnicardioHA',
        Subject: 'Resultado de estudio clínico',
        Creator: 'UnicardioHA',
      },
      bufferPages: true,
    });

    const F = registrarFuentes(doc);

    const trozos = [];
    doc.on('data', (trozo) => trozos.push(trozo));
    doc.on('end', () => resolve(Buffer.concat(trozos)));
    doc.on('error', reject);

    const anchoContenido = doc.page.width - MARGEN * 2;
    const bordeDerecho = MARGEN + anchoContenido;

    // Columnas de la tabla de resultados.
    const COL = {
      parametro: { x: MARGEN, ancho: 168 },
      resultado: { x: MARGEN + 176, ancho: 100 },
      estado: { x: MARGEN + 284, ancho: 46 },
      referencia: { x: MARGEN + 338, ancho: bordeDerecho - (MARGEN + 338) },
    };
    COL.resultadoGrupo = {
      x: COL.resultado.x,
      ancho: bordeDerecho - COL.resultado.x,
    };

    // ── Franja superior + pie de página (en cada página) ───────────────
    const dibujarFranjaSuperior = () => {
      doc.rect(0, 0, doc.page.width, FRANJA_SUPERIOR).fill(COLOR.carmesi);
    };

    const dibujarPie = (numeroPagina, totalPaginas) => {
      const y = doc.page.height - 34;
      const margenInferior = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc
        .font(F.base)
        .fontSize(7.5)
        .fillColor(COLOR.tenue)
        .text(
          `UnicardioHA · Documento generado electrónicamente · ${docId}`,
          MARGEN,
          y,
          { width: anchoContenido, align: 'left', lineBreak: false }
        )
        .text(`Página ${numeroPagina} de ${totalPaginas}`, MARGEN, y, {
          width: anchoContenido,
          align: 'right',
          lineBreak: false,
        });
      doc
        .moveTo(MARGEN, y - 8)
        .lineTo(bordeDerecho, y - 8)
        .lineWidth(0.6)
        .strokeColor(COLOR.lineaSuave)
        .stroke();
      doc.page.margins.bottom = margenInferior;
    };

    doc.on('pageAdded', () => {
      dibujarFranjaSuperior();
      doc.x = MARGEN;
      doc.y = MARGEN;
    });

    const asegurarEspacio = (alto) => {
      const limite = doc.page.height - doc.page.margins.bottom;
      if (doc.y + alto > limite) doc.addPage();
    };

    // ── Identificadores del documento ───────────────────────────────────
    const docId = `UC-${String(estudio?.id ?? '').replace(/-/g, '').slice(0, 8).toUpperCase() || '—'}`;
    const emitidoFecha = formatearFecha(new Date());
    const emitidoHora = horaVenezuela();

    dibujarFranjaSuperior();

    // ── Encabezado ───────────────────────────────────────────────────────
    const yEncabezado = MARGEN;
    let logoDibujado = false;
    if (existsSync(LOGO_PATH)) {
      try {
        doc.image(LOGO_PATH, MARGEN, yEncabezado - 4, { height: 32 });
        logoDibujado = true;
      } catch {
        logoDibujado = false;
      }
    }
    if (!logoDibujado) {
      doc
        .font(F.bold)
        .fontSize(17)
        .fillColor(COLOR.carmesi)
        .text('UnicardioHA', MARGEN, yEncabezado, { lineBreak: false });
      doc
        .font(F.base)
        .fontSize(8.5)
        .fillColor(COLOR.suave)
        .text(
          'Unidad Cardiovascular e Hipertensión Arterial',
          MARGEN,
          yEncabezado + 21,
          { lineBreak: false }
        );
    }

    doc
      .font(F.semibold)
      .fontSize(8)
      .fillColor(COLOR.carmesi)
      .text('INFORME DE RESULTADOS', MARGEN, yEncabezado + 1, {
        width: anchoContenido,
        align: 'right',
        lineBreak: false,
        characterSpacing: 0.4,
      });
    doc
      .font(F.base)
      .fontSize(7.5)
      .fillColor(COLOR.suave)
      .text(`N.º de documento: ${docId}`, MARGEN, yEncabezado + 14, {
        width: anchoContenido,
        align: 'right',
        lineBreak: false,
      })
      .text(`Emitido: ${emitidoFecha} · ${emitidoHora}`, MARGEN, yEncabezado + 25, {
        width: anchoContenido,
        align: 'right',
        lineBreak: false,
      });

    doc
      .moveTo(MARGEN, yEncabezado + 44)
      .lineTo(bordeDerecho, yEncabezado + 44)
      .lineWidth(1.3)
      .strokeColor(COLOR.carmesi)
      .stroke();

    doc.y = yEncabezado + 50;

    // ── Título del estudio + categoría ──────────────────────────────────
    const nombreEstudio = estudio?.tipo?.nombre ?? 'Estudio clínico';
    const infoCategoria =
      CATEGORIA[estudio?.categoria] ?? CATEGORIA[estudio?.tipo?.categoria] ?? null;

    doc
      .font(F.bold)
      .fontSize(16)
      .fillColor(COLOR.tinta)
      .text(nombreEstudio, MARGEN, doc.y, { width: anchoContenido - 150 });

    if (infoCategoria) {
      const etiqueta = infoCategoria.etiqueta.toUpperCase();
      doc.font(F.semibold).fontSize(7.5);
      const anchoPildora = doc.widthOfString(etiqueta, { characterSpacing: 0.3 }) + 16;
      const xPildora = bordeDerecho - anchoPildora;
      const yPildora = yEncabezado + 51;
      doc.roundedRect(xPildora, yPildora, anchoPildora, 15, 7.5).fill(infoCategoria.color);
      doc
        .fillColor('#FFFFFF')
        .text(etiqueta, xPildora, yPildora + 4, {
          width: anchoPildora,
          align: 'center',
          lineBreak: false,
          characterSpacing: 0.3,
        });
    }

    doc.y += 11;

    // ── Panel de datos del paciente / solicitud ─────────────────────────
    const nombrePaciente =
      paciente?.usuario?.nombre ?? estudio?.paciente?.nombre ?? '—';
    const cedula = paciente?.usuario?.cedula ?? '—';
    const fechaEstudio = formatearFecha(estudio?.fecha);
    const solicitante =
      estudio?.solicitante?.nombre ??
      estudio?.solicitante?.usuario?.nombre ??
      '—';
    const edad = paciente?.fecha_nacimiento
      ? calcularEdad(paciente.fecha_nacimiento)
      : null;
    const edadTexto = edad !== null && edad !== undefined ? `${edad} años` : '—';
    const categoriaTexto = infoCategoria?.etiqueta ?? '—';

    const panelY = doc.y;
    const colAncho = anchoContenido / 2;
    const filaAlto = 25;
    const panelAlto = filaAlto * 3;
    asegurarEspacio(panelAlto + 10);

    doc
      .roundedRect(MARGEN, panelY, anchoContenido, panelAlto, 5)
      .fillAndStroke(COLOR.fondo, COLOR.lineaSuave);
    doc
      .moveTo(MARGEN + colAncho, panelY + 6)
      .lineTo(MARGEN + colAncho, panelY + panelAlto - 6)
      .lineWidth(0.6)
      .strokeColor(COLOR.lineaSuave)
      .stroke();
    for (let i = 1; i < 3; i += 1) {
      doc
        .moveTo(MARGEN + 14, panelY + filaAlto * i)
        .lineTo(MARGEN + anchoContenido - 14, panelY + filaAlto * i)
        .lineWidth(0.5)
        .strokeColor(COLOR.lineaSuave)
        .stroke();
    }

    const celda = (etiqueta, valor, col, fila) => {
      const x = MARGEN + 14 + col * colAncho;
      const y = panelY + fila * filaAlto + 6;
      const ancho = colAncho - 24;
      doc
        .font(F.semibold)
        .fontSize(6.8)
        .fillColor(COLOR.tenue)
        .text(etiqueta.toUpperCase(), x, y, {
          width: ancho,
          lineBreak: false,
          characterSpacing: 0.3,
        });
      doc
        .font(F.medium)
        .fontSize(9.5)
        .fillColor(COLOR.tinta)
        .text(valor || '—', x, y + 10, {
          width: ancho,
          height: 11,
          ellipsis: true,
        });
    };

    celda('Paciente', nombrePaciente, 0, 0);
    celda('Cédula', cedula, 1, 0);
    celda('Fecha del estudio', fechaEstudio, 0, 1);
    celda('Edad', edadTexto, 1, 1);
    celda('Médico solicitante', solicitante, 0, 2);
    celda('Tipo de estudio', categoriaTexto, 1, 2);

    doc.y = panelY + panelAlto + 10;

    // ── Resultados ───────────────────────────────────────────────────────
    const resultados = Array.isArray(estudio?.resultados) ? estudio.resultados : [];

    if (!resultados.length) {
      asegurarEspacio(30);
      doc
        .font(F.italic)
        .fontSize(9.5)
        .fillColor(COLOR.suave)
        .text(
          'Este estudio todavía no tiene resultados cargados.',
          MARGEN,
          doc.y,
          { width: anchoContenido, align: 'center' }
        );
      doc.y += 12;
    } else {
      const totalFuera = resultados.filter((r) => r.fuera_de_rango).length;

      // ── Franja de estado general ───────────────────────────────────
      asegurarEspacio(22);
      const yBanda = doc.y;
      const bandaAlto = 18;
      doc
        .roundedRect(MARGEN, yBanda, anchoContenido, bandaAlto, 4)
        .fill(totalFuera ? COLOR.bandaAlerta : COLOR.bandaOk);
      const mensajeBanda = totalFuera
        ? `${totalFuera} de ${resultados.length} parámetro${totalFuera === 1 ? '' : 's'} fuera del rango de referencia — revise los valores marcados.`
        : `Todos los parámetros (${resultados.length}) están dentro de los rangos de referencia.`;
      doc
        .font(F.semibold)
        .fontSize(8)
        .fillColor(totalFuera ? COLOR.alerta : COLOR.okTexto)
        .text(mensajeBanda, MARGEN + 12, yBanda + 5, {
          width: anchoContenido - 24,
          lineBreak: false,
          ellipsis: true,
        });
      doc.y = yBanda + bandaAlto + 10;

      const secciones = agruparResultados(resultados);

      const dibujarEncabezadoTabla = () => {
        asegurarEspacio(18);
        const y = doc.y;
        doc
          .rect(MARGEN, y - 2, anchoContenido, 15)
          .fill(COLOR.fondoTabla);
        doc.font(F.semibold).fontSize(7).fillColor(COLOR.suave);
        doc.text('PARÁMETRO', COL.parametro.x + 2, y, {
          width: COL.parametro.ancho,
          lineBreak: false,
          characterSpacing: 0.3,
        });
        doc.text('RESULTADO', COL.resultado.x, y, {
          width: COL.resultado.ancho,
          lineBreak: false,
          characterSpacing: 0.3,
        });
        doc.text('ESTADO', COL.estado.x, y, {
          width: COL.estado.ancho,
          lineBreak: false,
          characterSpacing: 0.3,
        });
        doc.text('REFERENCIA', COL.referencia.x, y, {
          width: COL.referencia.ancho,
          lineBreak: false,
          characterSpacing: 0.3,
        });
        doc
          .moveTo(MARGEN, y + 12)
          .lineTo(bordeDerecho, y + 12)
          .lineWidth(1)
          .strokeColor(COLOR.carmesi)
          .stroke();
        doc.y = y + 16;
      };

      // Barra miniatura de rango de referencia (tendencia de reportes de
      // laboratorio modernos): sitúa el valor entre el mínimo y el máximo.
      const dibujarBarraRango = (x, y, ancho, valorNum, min, max, fuera) => {
        const alto = 3;
        doc.roundedRect(x, y, ancho, alto, alto / 2).fill(COLOR.lineaSuave);
        if (valorNum === null || min === null || max === null || max <= min) return;
        const fraccion = Math.min(1, Math.max(0, (valorNum - min) / (max - min)));
        const cx = x + fraccion * ancho;
        doc
          .circle(cx, y + alto / 2, 2.6)
          .fill(fuera ? COLOR.alerta : COLOR.carmesiOscuro);
      };

      // Ícono de flecha (sin relleno de color de fondo): triángulo hacia
      // arriba para ALTO, hacia abajo para BAJO.
      const dibujarFlecha = (x, y, haciaArriba) => {
        const a = 5.5; // ancho
        const h = 5; // alto
        if (haciaArriba) {
          doc.moveTo(x + a / 2, y).lineTo(x, y + h).lineTo(x + a, y + h).closePath();
        } else {
          doc.moveTo(x, y).lineTo(x + a, y).lineTo(x + a / 2, y + h).closePath();
        }
        doc.fill(COLOR.alerta);
      };

      const dibujarFila = (item, repetirEncabezado) => {
        const esGrupo = item.tipo === 'grupo';
        let etiqueta;
        let valorTexto;
        let unidad = '';
        let referenciaTxt = '';
        let fuera = false;
        let valorNum = null;
        let min = null;
        let max = null;
        let direccion = null;

        if (esGrupo) {
          etiqueta = item.titulo;
          valorTexto = item.resultados.map((r) => r.valor).join(' · ');
          fuera = item.resultados.some((r) => r.fuera_de_rango);
        } else {
          const resultado = item.resultado;
          const parametro = resultado.parametro ?? {};
          etiqueta = parametro.nombre_parametro ?? parametro.id ?? 'Parámetro';
          valorTexto = resultado.valor;
          unidad = parametro.unidad ?? '';
          min = parametro.rango_referencia_min ?? null;
          max = parametro.rango_referencia_max ?? null;
          referenciaTxt = rangoTexto(min, max);
          fuera = Boolean(resultado.fuera_de_rango);
          valorNum = aNumero(resultado.valor);
          if (fuera && valorNum !== null) {
            direccion = max !== null && valorNum > max ? 'ALTO' : 'BAJO';
          }
        }

        const colValor = esGrupo ? COL.resultadoGrupo : COL.resultado;
        const hayBarra = !esGrupo && valorNum !== null && min !== null && max !== null;

        doc.font(F.base).fontSize(9);
        const altoParametro = doc.heightOfString(etiqueta, { width: COL.parametro.ancho });
        doc.font(fuera ? F.semibold : F.base).fontSize(9.5);
        const altoValor = doc.heightOfString(`${valorTexto}`, { width: colValor.ancho });
        doc.font(F.base).fontSize(8);
        const altoReferencia = esGrupo
          ? 0
          : doc.heightOfString(referenciaTxt || '—', { width: COL.referencia.ancho });

        const altoFila =
          Math.max(12, altoParametro, altoValor, altoReferencia) + (hayBarra ? 11 : 5);
        const limite = doc.page.height - doc.page.margins.bottom;
        if (doc.y + altoFila > limite) {
          doc.addPage();
          if (repetirEncabezado) repetirEncabezado();
        }
        const y = doc.y;

        doc
          .font(F.base)
          .fontSize(9)
          .fillColor(COLOR.tinta)
          .text(etiqueta, COL.parametro.x, y + 2, { width: COL.parametro.ancho });

        const textoValor = unidad ? `${valorTexto}  ` : `${valorTexto}`;
        doc
          .font(fuera ? F.semibold : F.medium)
          .fontSize(9.5)
          .fillColor(fuera ? COLOR.alerta : COLOR.tinta)
          .text(textoValor, colValor.x, y + 1.5, { width: colValor.ancho, lineBreak: false });
        if (unidad) {
          const anchoValorTexto = doc.widthOfString(textoValor);
          doc
            .font(F.base)
            .fontSize(7.8)
            .fillColor(COLOR.suave)
            .text(unidad, colValor.x + anchoValorTexto, y + 3.5, {
              width: Math.max(0, colValor.ancho - anchoValorTexto),
              lineBreak: false,
            });
        }

        if (!esGrupo) {
          if (direccion) {
            dibujarFlecha(COL.estado.x, y + 4, direccion === 'ALTO');
            doc
              .font(F.semibold)
              .fontSize(7)
              .fillColor(COLOR.alerta)
              .text(direccion, COL.estado.x + 9, y + 2.3, {
                width: COL.estado.ancho - 9,
                lineBreak: false,
                characterSpacing: 0.2,
              });
          }

          doc
            .font(F.base)
            .fontSize(8)
            .fillColor(COLOR.suave)
            .text(referenciaTxt || '—', COL.referencia.x, y + 1.5, {
              width: COL.referencia.ancho,
            });
          if (hayBarra) {
            dibujarBarraRango(
              COL.referencia.x,
              y + 11.5,
              Math.min(110, COL.referencia.ancho - 4),
              valorNum,
              min,
              max,
              fuera
            );
          }
        }

        doc
          .moveTo(MARGEN, y + altoFila - 2)
          .lineTo(bordeDerecho, y + altoFila - 2)
          .lineWidth(0.5)
          .strokeColor(COLOR.lineaSuave)
          .stroke();
        doc.y = y + altoFila;
      };

      for (const seccion of secciones) {
        if (!seccion.items.length) continue;

        if (doc.y > MARGEN + 150) doc.y += 6;

        if (seccion.titulo) {
          asegurarEspacio(24);
          const yTitulo = doc.y;
          doc
            .fillOpacity(0.07)
            .rect(MARGEN, yTitulo - 2, anchoContenido, 16)
            .fill(COLOR.carmesi)
            .fillOpacity(1);
          doc.rect(MARGEN, yTitulo, 3, 11).fill(COLOR.carmesi);
          doc
            .font(F.semibold)
            .fontSize(9.5)
            .fillColor(COLOR.carmesiOscuro)
            .text(seccion.titulo.toUpperCase(), MARGEN + 10, yTitulo, {
              width: anchoContenido - 14,
              characterSpacing: 0.2,
            });
          doc.y = yTitulo + 18;
        }

        const tieneCampos = seccion.items.some((item) => item.tipo === 'campo');
        if (tieneCampos) dibujarEncabezadoTabla();

        for (const item of seccion.items) {
          dibujarFila(item, tieneCampos ? dibujarEncabezadoTabla : null);
        }
      }

      asegurarEspacio(14);
      doc.y += 4;
      doc
        .font(F.italic)
        .fontSize(7.2)
        .fillColor(COLOR.tenue)
        .text(
          'La flecha hacia arriba o hacia abajo junto al resultado indica que el valor está por encima (ALTO) o por debajo (BAJO) ' +
            'del rango de referencia establecido por este laboratorio.',
          MARGEN,
          doc.y,
          { width: anchoContenido }
        );
    }

    // ── Pie de página en todas las páginas ──────────────────────────────
    const rango = doc.bufferedPageRange();
    const total = rango.start + rango.count;
    for (let i = rango.start; i < total; i += 1) {
      doc.switchToPage(i);
      dibujarPie(i - rango.start + 1, rango.count);
    }

    doc.end();
  });
}

export function nombreArchivoPdf(estudio) {
  const tipo = limpiarNombreArchivo(estudio?.tipo?.nombre || 'estudio');
  const fecha = fechaDiaSQL(estudio?.fecha) || 'sin-fecha';
  const paciente = limpiarNombreArchivo(
    estudio?.paciente?.nombre || estudio?.paciente?.usuario?.nombre || 'paciente'
  );
  return `${tipo}-${paciente}-${fecha}.pdf`;
}