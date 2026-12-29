import PDFDocument from 'pdfkit';
import { fechaDiaSQL, horaVenezuela } from '../utils/fechas.js';
import { calcularEdad } from '../utils/serializar.js';
import { evaluarMedicion } from '../utils/composicionCorporal.js';

/**
 * Informe PDF de una medición de composición corporal (bioimpedancia):
 * encabezado de marca, panel del paciente, indicadores destacados, tabla
 * agrupada con los 15 valores, notas clínicas e historial comparativo.
 */

const COLOR = {
  tinta: '#1F2937',
  suave: '#6B7280',
  tenue: '#9CA3AF',
  linea: '#D8DCE3',
  lineaSuave: '#E8EAED',
  carmesi: '#9B1B30',
  carmesiOscuro: '#6E1322',
  verde: '#3F7D5C',
  verdeOscuro: '#2F5F46',
  verdeSuave: '#EAF3EE',
  lineaVerde: '#C9DFD2',
  fondo: '#F8F7F6',
  fondoTabla: '#FBFAF9',
  alerta: '#A3342B',
  bandaAlerta: '#FBEFEC',
  lineaAlerta: '#E7C4BE',
  bandaOk: '#EDF5F0',
  okTexto: '#2F6B4F',
};

const MARGEN = 48;
const PIE_ALTO = 24;
const FRANJA_SUPERIOR = 5;
const CLAVES_DESTACADAS = ['peso_kg', 'imc', 'grasa_corporal_pct', 'edad_metabolica_anios'];

// ── Tipografía (misma estrategia que pdfEstudio: IBM Plex Sans si existe,
//    si no, Helvetica base-14 para no romper la generación). ──────────────
function registrarFuentes(doc) {
  return {
    base: 'Helvetica',
    medium: 'Helvetica',
    semibold: 'Helvetica-Bold',
    bold: 'Helvetica-Bold',
    italic: 'Helvetica-Oblique',
  };
}

function formatearFecha(valor) {
  const ymd = fechaDiaSQL(valor);
  if (!ymd) return '—';
  const [anio, mes, dia] = ymd.split('-');
  return `${dia}/${mes}/${anio}`;
}

function formatearValor(campo, valor) {
  if (valor === null || valor === undefined || valor === '') return '—';
  if (campo?.tipo === 'texto') return String(valor);
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return '—';
  const redondeado = Math.round(numero * 10) / 10;
  return Number.isInteger(redondeado)
    ? String(redondeado)
    : redondeado.toFixed(1).replace('.', ',');
}

function rangoTexto(campo) {
  const min = campo?.refMin;
  const max = campo?.refMax;
  if (min !== null && min !== undefined && max !== null && max !== undefined) {
    return `${formatearValor(campo, min)} – ${formatearValor(campo, max)}`;
  }
  if (min !== null && min !== undefined) return `≥ ${formatearValor(campo, min)}`;
  if (max !== null && max !== undefined) return `≤ ${formatearValor(campo, max)}`;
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

export function generarPdfComposicionCorporal({ medicion, historial = [], paciente }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: MARGEN, bottom: MARGEN + PIE_ALTO, left: MARGEN, right: MARGEN },
      info: {
        Title: `Composición corporal — ${paciente?.usuario?.nombre ?? paciente?.nombre ?? ''}`.trim(),
        Author: 'UnicardioHA',
        Subject: 'Informe de composición corporal',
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
    const docId = `CC-${String(medicion?.id ?? '').replace(/-/g, '').slice(0, 8).toUpperCase() || '—'}`;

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

    const limiteInferior = () =>
      doc.page.height - doc.page.margins.bottom;

    const asegurarEspacio = (alto) => {
      if (doc.y + alto > limiteInferior()) doc.addPage();
    };

    /** Línea divisoria fina. */
    const linea = (x1, y, x2, color = COLOR.lineaSuave, grosor = 0.5) => {
      doc
        .moveTo(x1, y)
        .lineTo(x2, y)
        .lineWidth(grosor)
        .strokeColor(color)
        .stroke();
    };

    /** Triángulo vectorial de alerta (arriba = ALTO, abajo = BAJO). */
    const dibujarFlecha = (x, y, haciaArriba, color = COLOR.alerta) => {
      const a = 5;
      const h = 4.5;
      if (haciaArriba) {
        doc.moveTo(x + a / 2, y).lineTo(x, y + h).lineTo(x + a, y + h).closePath();
      } else {
        doc.moveTo(x, y).lineTo(x + a, y).lineTo(x + a / 2, y + h).closePath();
      }
      doc.fill(color);
    };

    dibujarFranjaSuperior();

    // ── Encabezado de marca ─────────────────────────────────────────────
    const yEncabezado = MARGEN;
    doc
      .font(F.bold)
      .fontSize(17)
      .fillColor(COLOR.carmesi)
      .text('UnicardioHA', MARGEN, yEncabezado, { lineBreak: false });
    doc
      .font(F.base)
      .fontSize(8.5)
      .fillColor(COLOR.suave)
      .text('Unidad Cardiovascular e Hipertensión Arterial', MARGEN, yEncabezado + 21, {
        lineBreak: false,
      });

    doc
      .font(F.semibold)
      .fontSize(8)
      .fillColor(COLOR.carmesi)
      .text('INFORME DE COMPOSICIÓN CORPORAL', MARGEN, yEncabezado + 1, {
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
      .text(
        `Emitido: ${formatearFecha(new Date())} · ${horaVenezuela()}`,
        MARGEN,
        yEncabezado + 25,
        { width: anchoContenido, align: 'right', lineBreak: false }
      );

    doc
      .moveTo(MARGEN, yEncabezado + 44)
      .lineTo(bordeDerecho, yEncabezado + 44)
      .lineWidth(1.3)
      .strokeColor(COLOR.carmesi)
      .stroke();

    doc.y = yEncabezado + 54;

    // ── Título + píldora de categoría ───────────────────────────────────
    doc
      .font(F.bold)
      .fontSize(16)
      .fillColor(COLOR.tinta)
      .text('Peso y composición corporal', MARGEN, doc.y, { width: anchoContenido - 130 });

    const etiquetaPildora = 'BIOMETRÍA';
    doc.font(F.semibold).fontSize(7.5);
    const anchoPildora = doc.widthOfString(etiquetaPildora, { characterSpacing: 0.3 }) + 16;
    const xPildora = bordeDerecho - anchoPildora;
    const yPildora = yEncabezado + 55;
    doc.roundedRect(xPildora, yPildora, anchoPildora, 15, 7.5).fill(COLOR.verde);
    doc
      .fillColor('#FFFFFF')
      .text(etiquetaPildora, xPildora, yPildora + 4, {
        width: anchoPildora,
        align: 'center',
        lineBreak: false,
        characterSpacing: 0.3,
      });

    doc.y = Math.max(doc.y, yPildora + 22);

    // ── Datos del paciente ──────────────────────────────────────────────
    const grupos = evaluarMedicion(medicion);
    const camposPorClave = new Map(
      grupos.flatMap((grupo) => grupo.campos).map((campo) => [campo.clave, campo])
    );
    const todosLosCampos = grupos.flatMap((grupo) => grupo.campos);
    const fueraDeRango = todosLosCampos.filter((campo) => campo.fuera_de_rango);

    const nombrePaciente =
      paciente?.usuario?.nombre ?? paciente?.nombre ?? medicion?.paciente?.nombre ?? '—';
    const cedula = paciente?.usuario?.cedula ?? paciente?.cedula ?? '—';
    const edad =
      paciente?.fecha_nacimiento && fechaDiaSQL(medicion?.fecha ?? new Date())
        ? calcularEdad(paciente.fecha_nacimiento)
        : null;
    const edadTexto = edad !== null && edad !== undefined ? `${edad} años` : '—';
    const complexion = camposPorClave.get('complexion')?.valor ?? '—';
    const registradoPor = medicion?.registrado_por_nombre ?? '—';

    const panelY = doc.y;
    const colAncho = anchoContenido / 2;
    const filaAlto = 25;
    const panelAlto = filaAlto * 3;
    asegurarEspacio(panelAlto + 12);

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
      linea(MARGEN + 14, panelY + filaAlto * i, MARGEN + anchoContenido - 14);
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
        .text(String(valor || '—'), x, y + 10, {
          width: ancho,
          height: 11,
          ellipsis: true,
        });
    };

    celda('Paciente', nombrePaciente, 0, 0);
    celda('Cédula', cedula, 1, 0);
    celda('Fecha de la medición', formatearFecha(medicion?.fecha), 0, 1);
    celda('Edad', edadTexto, 1, 1);
    celda('Complexión física', complexion, 0, 2);
    celda('Registrado por', registradoPor, 1, 2);

    doc.y = panelY + panelAlto + 10;

    // ── Franja de estado general ────────────────────────────────────────
    asegurarEspacio(26);
    const yBanda = doc.y;
    const bandaAlto = 18;
    doc
      .roundedRect(MARGEN, yBanda, anchoContenido, bandaAlto, 4)
      .fill(fueraDeRango.length ? COLOR.bandaAlerta : COLOR.bandaOk);
    const mensajeBanda = fueraDeRango.length
      ? `${fueraDeRango.length} valor${fueraDeRango.length === 1 ? '' : 'es'} fuera del rango de referencia — revise los campos marcados.`
      : 'IMC, grasa visceral y agua corporal total dentro de los rangos de referencia.';
    doc
      .font(F.semibold)
      .fontSize(8)
      .fillColor(fueraDeRango.length ? COLOR.alerta : COLOR.okTexto)
      .text(mensajeBanda, MARGEN + 12, yBanda + 5, {
        width: anchoContenido - 24,
        lineBreak: false,
        ellipsis: true,
      });
    doc.y = yBanda + bandaAlto + 12;

    // ── Indicadores destacados ──────────────────────────────────────────
    const tituloSeccion = (texto) => {
      asegurarEspacio(24);
      const y = doc.y;
      doc.rect(MARGEN, y + 1, 3, 10).fill(COLOR.verde);
      doc
        .font(F.semibold)
        .fontSize(9.5)
        .fillColor(COLOR.verdeOscuro)
        .text(texto.toUpperCase(), MARGEN + 9, y, {
          width: anchoContenido - 10,
          lineBreak: false,
          characterSpacing: 0.3,
        });
      doc.y = y + 18;
    };

    tituloSeccion('Indicadores destacados');
    const gap = 10;
    const cardAncho = (anchoContenido - gap * 3) / 4;
    const cardAlto = 62;
    const yCards = doc.y;
    CLAVES_DESTACADAS.forEach((clave, indice) => {
      const campo = camposPorClave.get(clave);
      if (!campo) return;
      const x = MARGEN + indice * (cardAncho + gap);
      const fondo = campo.fuera_de_rango ? COLOR.bandaAlerta : COLOR.verdeSuave;
      const borde = campo.fuera_de_rango ? COLOR.lineaAlerta : COLOR.lineaVerde;
      doc.roundedRect(x, yCards, cardAncho, cardAlto, 5).fillAndStroke(fondo, borde);
      doc
        .font(F.semibold)
        .fontSize(6.5)
        .fillColor(COLOR.suave)
        .text(campo.etiqueta.toUpperCase(), x + 9, yCards + 9, {
          width: cardAncho - 18,
          lineBreak: false,
          ellipsis: true,
          characterSpacing: 0.3,
        });
      doc
        .font(F.bold)
        .fontSize(17)
        .fillColor(campo.fuera_de_rango ? COLOR.alerta : COLOR.tinta)
        .text(formatearValor(campo, campo.valor), x + 9, yCards + 22, {
          width: cardAncho - 18,
          lineBreak: false,
        });
      const sub = campo.fuera_de_rango
        ? `Fuera de rango · Ref. ${rangoTexto(campo)}`
        : campo.refMin !== null && campo.refMin !== undefined
          ? `${campo.unidad} · Ref. ${rangoTexto(campo)}`
          : campo.unidad || 'Sin unidad';
      doc
        .font(F.base)
        .fontSize(6.8)
        .fillColor(campo.fuera_de_rango ? COLOR.alerta : COLOR.suave)
        .text(sub, x + 9, yCards + 46, {
          width: cardAncho - 18,
          lineBreak: false,
          ellipsis: true,
        });
    });
    doc.y = yCards + cardAlto + 14;

    // ── Tabla agrupada con los 15 valores ───────────────────────────────
    tituloSeccion('Mediciones completas');

    const COL = {
      parametro: { x: MARGEN + 10, ancho: 190 },
      resultado: { x: MARGEN + 207, ancho: 85 },
      unidad: { x: MARGEN + 296, ancho: 70 },
      referencia: { x: MARGEN + 370, ancho: bordeDerecho - (MARGEN + 370) - 8 },
    };

    const dibujarEncabezadoTabla = () => {
      asegurarEspacio(20);
      const y = doc.y;
      doc.rect(MARGEN, y, anchoContenido, 16).fill(COLOR.fondoTabla);
      doc.font(F.semibold).fontSize(7).fillColor(COLOR.suave);
      doc.text('PARÁMETRO', COL.parametro.x, y + 5, {
        width: COL.parametro.ancho,
        lineBreak: false,
        characterSpacing: 0.3,
      });
      doc.text('RESULTADO', COL.resultado.x, y + 5, {
        width: COL.resultado.ancho,
        lineBreak: false,
        characterSpacing: 0.3,
      });
      doc.text('UNIDAD', COL.unidad.x, y + 5, {
        width: COL.unidad.ancho,
        lineBreak: false,
        characterSpacing: 0.3,
      });
      doc.text('REFERENCIA', COL.referencia.x, y + 5, {
        width: COL.referencia.ancho,
        lineBreak: false,
        characterSpacing: 0.3,
      });
      linea(MARGEN, y + 16, bordeDerecho, COLOR.verde, 1);
      doc.y = y + 17;
    };

    const ALTO_FILA = 17;
    const dibujarFila = (campo, y) => {
      if (campo.fuera_de_rango) {
        doc.rect(MARGEN, y, anchoContenido, ALTO_FILA).fill(COLOR.bandaAlerta);
      }
      const textoValor = formatearValor(campo, campo.valor);
      doc
        .font(campo.fuera_de_rango ? F.semibold : F.base)
        .fontSize(9)
        .fillColor(COLOR.tinta)
        .text(campo.etiqueta, COL.parametro.x, y + 4.5, {
          width: COL.parametro.ancho,
          lineBreak: false,
          ellipsis: true,
        });
      doc
        .font(campo.fuera_de_rango ? F.bold : F.medium)
        .fontSize(9.5)
        .fillColor(campo.fuera_de_rango ? COLOR.alerta : COLOR.tinta)
        .text(textoValor, COL.resultado.x, y + 4, {
          width: COL.resultado.ancho,
          lineBreak: false,
        });
      if (campo.fuera_de_rango && campo.valor !== null) {
        const anchoTexto = doc.widthOfString(textoValor);
        const haciaArriba =
          campo.refMax !== null && campo.refMax !== undefined
            ? Number(campo.valor) > campo.refMax
            : false;
        dibujarFlecha(
          Math.min(COL.resultado.x + anchoTexto + 6, COL.resultado.x + COL.resultado.ancho),
          y + 5.5,
          haciaArriba
        );
      }
      doc
        .font(F.base)
        .fontSize(8)
        .fillColor(COLOR.suave)
        .text(campo.unidad || '—', COL.unidad.x, y + 4.5, {
          width: COL.unidad.ancho,
          lineBreak: false,
          ellipsis: true,
        });
      doc
        .font(F.base)
        .fontSize(8)
        .fillColor(COLOR.suave)
        .text(rangoTexto(campo), COL.referencia.x, y + 4.5, {
          width: COL.referencia.ancho,
          lineBreak: false,
          ellipsis: true,
        });
      linea(MARGEN, y + ALTO_FILA, bordeDerecho);
    };

    for (const grupo of grupos) {
      if (!grupo.campos.length) continue;
      asegurarEspacio(18 + 17 + 17);
      const yGrupo = doc.y;
      doc.fillOpacity(0.08).rect(MARGEN, yGrupo, anchoContenido, 16).fill(COLOR.verde).fillOpacity(1);
      doc.rect(MARGEN, yGrupo, 3, 16).fill(COLOR.verde);
      doc
        .font(F.semibold)
        .fontSize(8)
        .fillColor(COLOR.verdeOscuro)
        .text(grupo.titulo.toUpperCase(), MARGEN + 10, yGrupo + 4.5, {
          width: anchoContenido - 14,
          lineBreak: false,
          characterSpacing: 0.3,
        });
      doc.y = yGrupo + 19;

      dibujarEncabezadoTabla();
      for (const campo of grupo.campos) {
        if (doc.y + ALTO_FILA > limiteInferior()) {
          doc.addPage();
          dibujarEncabezadoTabla();
        }
        dibujarFila(campo, doc.y);
        doc.y += ALTO_FILA;
      }
      doc.y += 6;
    }

    // Nota de rangos
    asegurarEspacio(16);
    doc
      .font(F.italic)
      .fontSize(7)
      .fillColor(COLOR.tenue)
      .text(
        'Los rangos de referencia mostrados aplican al IMC (18,5 – 24,9), la grasa visceral (1 – 9) y el agua corporal total (50 – 65 %). ' +
          'El resto de los valores se informa sin rango fijo y debe interpretarse en contexto clínico. ' +
          'Los valores en rojo con triángulo están fuera del rango de referencia.',
        MARGEN,
        doc.y,
        { width: anchoContenido }
      );
    doc.y += 12;

    // ── Notas clínicas ──────────────────────────────────────────────────
    if (medicion?.notas && String(medicion.notas).trim()) {
      asegurarEspacio(46);
      tituloSeccion('Notas clínicas');
      const textoNotas = String(medicion.notas).trim();
      doc.font(F.base).fontSize(8.8);
      const altoNotas = doc.heightOfString(textoNotas, { width: anchoContenido - 20 }) + 16;
      if (doc.y + altoNotas > limiteInferior()) doc.addPage();
      const yNotas = doc.y;
      doc.roundedRect(MARGEN, yNotas, anchoContenido, altoNotas, 4).fillAndStroke(COLOR.fondo, COLOR.lineaSuave);
      doc
        .font(F.base)
        .fontSize(8.8)
        .fillColor(COLOR.tinta)
        .text(textoNotas, MARGEN + 10, yNotas + 8, { width: anchoContenido - 20 });
      doc.y = yNotas + altoNotas + 14;
    }

    // ── Historial de mediciones ─────────────────────────────────────────
    const filasHistorial = (Array.isArray(historial) ? historial : []).slice(0, 8);
    if (filasHistorial.length) {
      asegurarEspacio(70);
      tituloSeccion('Historial de mediciones');
      const COLS_H = [
        { clave: 'fecha', titulo: 'FECHA', x: MARGEN + 8, ancho: 62 },
        { clave: 'peso_kg', titulo: 'PESO (KG)', x: MARGEN + 78, ancho: 62 },
        { clave: 'imc', titulo: 'IMC', x: MARGEN + 146, ancho: 48 },
        { clave: 'grasa_corporal_pct', titulo: 'GRASA (%)', x: MARGEN + 200, ancho: 66 },
        { clave: 'masa_muscular_kg', titulo: 'M. MUSCULAR (KG)', x: MARGEN + 272, ancho: 86 },
        { clave: 'agua_corporal_total_pct', titulo: 'AGUA (%)', x: MARGEN + 364, ancho: 54 },
        {
          clave: 'grasa_visceral_indice',
          titulo: 'G. VISCERAL',
          x: MARGEN + 424,
          ancho: bordeDerecho - (MARGEN + 424) - 6,
        },
      ];
      const HALTO = 18;
      const dibujarEncabezadoHistorial = () => {
        if (doc.y + 20 > limiteInferior()) doc.addPage();
        const y = doc.y;
        doc.rect(MARGEN, y, anchoContenido, 17).fill(COLOR.fondoTabla);
        doc.font(F.semibold).fontSize(6.6).fillColor(COLOR.suave);
        for (const col of COLS_H) {
          doc.text(col.titulo, col.x, y + 6, {
            width: col.ancho,
            lineBreak: false,
            characterSpacing: 0.2,
            ellipsis: true,
          });
        }
        linea(MARGEN, y + 17, bordeDerecho, COLOR.verde, 0.8);
        doc.y = y + 18;
      };
      dibujarEncabezadoHistorial();
      for (const fila of filasHistorial) {
        if (doc.y + HALTO > limiteInferior()) {
          doc.addPage();
          dibujarEncabezadoHistorial();
        }
        const y = doc.y;
        const esActual = fila.id && fila.id === medicion?.id;
        if (esActual) doc.rect(MARGEN, y, anchoContenido, HALTO).fill(COLOR.verdeSuave);
        for (const col of COLS_H) {
          const esFecha = col.clave === 'fecha';
          const texto = esFecha
            ? formatearFecha(fila.fecha)
            : formatearValor({ tipo: 'decimal' }, fila[col.clave]);
          doc
            .font(esActual ? F.semibold : F.base)
            .fontSize(esFecha ? 7.8 : 8.2)
            .fillColor(COLOR.tinta)
            .text(texto, col.x, y + 5, {
              width: col.ancho,
              lineBreak: false,
              ellipsis: true,
            });
        }
        linea(MARGEN, y + HALTO, bordeDerecho);
        doc.y += HALTO;
      }
      doc.y += 4;
      doc
        .font(F.italic)
        .fontSize(7)
        .fillColor(COLOR.tenue)
        .text('La fila resaltada corresponde a la medición de este informe.', MARGEN, doc.y, {
          width: anchoContenido,
        });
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

export function nombreArchivoComposicion(medicion) {
  const fecha = fechaDiaSQL(medicion?.fecha) || 'sin-fecha';
  const paciente = limpiarNombreArchivo(
    medicion?.paciente?.nombre ?? medicion?.paciente_nombre ?? 'paciente'
  );
  return `composicion-corporal-${paciente || 'paciente'}-${fecha}.pdf`;
}
