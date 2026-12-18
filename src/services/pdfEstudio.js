import PDFDocument from 'pdfkit';
import { fechaDiaSQL } from '../utils/fechas.js';

/**
 * Generador genérico de PDF para cualquier estudio.
 *
 * Recorre `examenResumen(...).resultados` (que ya viene cruzado con
 * `tipos_estudio.definicion_campos`) y respeta:
 *  - `parametro.seccion`: agrupa bajo un título (vacío = sin título).
 *  - `parametro.grupo`: une los valores de un mismo grupo en una sola fila
 *    (ej. Serie eritrocitaria: tamaño · color · forma · inclusiones).
 */

const COLOR = {
  tinta: '#1F2937',
  suave: '#6B7280',
  linea: '#D1D5DB',
  lineaSuave: '#E5E7EB',
  carmesi: '#9B1B30',
  alerta: '#B91C1C',
  fondo: '#F8FAFC',
};

const MARGEN = 48;
const PIE_ALTO = 22;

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
      seccion = {
        titulo: claveSeccion || null,
        items: [],
        porGrupo: new Map(),
        hayFueraDeRango: false,
      };
      porSeccion.set(claveSeccion, seccion);
      secciones.push(seccion);
    }

    if (resultado.fuera_de_rango) seccion.hayFueraDeRango = true;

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
    });

    const trozos = [];
    doc.on('data', (trozo) => trozos.push(trozo));
    doc.on('end', () => resolve(Buffer.concat(trozos)));
    doc.on('error', reject);

    const anchoContenido = doc.page.width - MARGEN * 2;
    const bordeDerecho = MARGEN + anchoContenido;

    // Columnas de la tabla de resultados.
    const COL = {
      parametro: { x: MARGEN, ancho: 200 },
      resultado: { x: 254, ancho: 80 },
      unidad: { x: 340, ancho: 70 },
      referencia: { x: 416, ancho: 128 },
      resultadoGrupo: { x: 254, ancho: 293 },
    };

    let pagina = 1;

    const dibujarPie = () => {
      const y = doc.page.height - 36;
      // El pie vive dentro del margen inferior: se desactiva el límite un
      // instante para que pdfkit no intente crear otra página al dibujarlo.
      const margenInferior = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor(COLOR.suave)
        .text(
          'UnicardioHA · Documento generado electrónicamente',
          MARGEN,
          y,
          { width: anchoContenido, align: 'left', lineBreak: false }
        )
        .text(`Página ${pagina}`, MARGEN, y, {
          width: anchoContenido,
          align: 'right',
          lineBreak: false,
        });
      doc.page.margins.bottom = margenInferior;
    };

    doc.on('pageAdded', () => {
      pagina += 1;
      dibujarPie();
      doc.x = MARGEN;
      doc.y = MARGEN;
    });

    const asegurarEspacio = (alto) => {
      const limite = doc.page.height - doc.page.margins.bottom;
      if (doc.y + alto > limite) doc.addPage();
    };

    // ── Encabezado ────────────────────────────────────────────────
    doc
      .font('Helvetica-Bold')
      .fontSize(18)
      .fillColor(COLOR.carmesi)
      .text('UnicardioHA', MARGEN, MARGEN, { lineBreak: false });
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(COLOR.suave)
      .text('Unidad Cardiovascular e Hipertensión Arterial', MARGEN, MARGEN + 22, {
        lineBreak: false,
      });
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(COLOR.suave)
      .text('Informe de estudio clínico', MARGEN, MARGEN + 8, {
        width: anchoContenido,
        align: 'right',
        lineBreak: false,
      });

    doc
      .moveTo(MARGEN, MARGEN + 44)
      .lineTo(bordeDerecho, MARGEN + 44)
      .lineWidth(1.5)
      .strokeColor(COLOR.carmesi)
      .stroke();

    // ── Título del estudio ───────────────────────────────────────
    const nombreEstudio = estudio?.tipo?.nombre ?? 'Estudio clínico';
    doc
      .font('Helvetica-Bold')
      .fontSize(14)
      .fillColor(COLOR.tinta)
      .text(nombreEstudio.toUpperCase(), MARGEN, MARGEN + 60, {
        width: anchoContenido,
        align: 'center',
      });
    doc.y = MARGEN + 82;

    // ── Datos del paciente ───────────────────────────────────────
    const nombrePaciente =
      paciente?.usuario?.nombre ?? estudio?.paciente?.nombre ?? '—';
    const cedula = paciente?.usuario?.cedula ?? '';
    const fecha = formatearFecha(estudio?.fecha);
    const solicitante =
      estudio?.solicitante?.nombre ??
      estudio?.solicitante?.usuario?.nombre ??
      '—';

    const cajaY = doc.y;
    const cajaAlto = 46;
    asegurarEspacio(cajaAlto + 8);
    doc
      .roundedRect(MARGEN, doc.y, anchoContenido, cajaAlto, 4)
      .fillAndStroke(COLOR.fondo, COLOR.lineaSuave);

    const fila1 = cajaY + 10;
    const fila2 = cajaY + 27;
    const mitad = MARGEN + anchoContenido / 2;

    const dato = (etiqueta, valor, x, y, ancho) => {
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(COLOR.suave)
        .text(`${etiqueta}: `, x, y, { lineBreak: false });
      const etiquetaAncho = doc.widthOfString(`${etiqueta}: `);
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor(COLOR.tinta)
        .text(valor || '—', x + etiquetaAncho, y, {
          width: ancho - etiquetaAncho,
          lineBreak: false,
          ellipsis: true,
        });
    };

    dato('Paciente', nombrePaciente, MARGEN + 12, fila1, anchoContenido / 2 - 20);
    dato('Cédula', cedula, mitad, fila1, anchoContenido / 2 - 12);
    dato('Fecha', fecha, MARGEN + 12, fila2, anchoContenido / 2 - 20);
    dato('Solicitante', solicitante, mitad, fila2, anchoContenido / 2 - 12);

    doc.y = cajaY + cajaAlto + 16;

    // ── Resultados ───────────────────────────────────────────────
    const resultados = Array.isArray(estudio?.resultados) ? estudio.resultados : [];

    if (!resultados.length) {
      asegurarEspacio(30);
      doc
        .font('Helvetica-Oblique')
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
      const secciones = agruparResultados(resultados);

      const dibujarEncabezadoTabla = () => {
        asegurarEspacio(20);
        const y = doc.y;
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLOR.suave);
        doc.text('PARÁMETRO', COL.parametro.x, y, {
          width: COL.parametro.ancho,
          lineBreak: false,
        });
        doc.text('RESULTADO', COL.resultado.x, y, {
          width: COL.unidad.x - COL.resultado.x - 4,
          lineBreak: false,
        });
        doc.text('UNIDAD', COL.unidad.x, y, {
          width: COL.referencia.x - COL.unidad.x - 4,
          lineBreak: false,
        });
        doc.text('REFERENCIA', COL.referencia.x, y, {
          width: COL.referencia.ancho,
          lineBreak: false,
        });
        doc
          .moveTo(MARGEN, y + 12)
          .lineTo(bordeDerecho, y + 12)
          .lineWidth(0.8)
          .strokeColor(COLOR.carmesi)
          .stroke();
        doc.y = y + 17;
      };

      const dibujarFila = ({ etiqueta, valor, unidad, referencia, fuera, esGrupo }) => {
        const colValor = esGrupo ? COL.resultadoGrupo : COL.resultado;
        const textoValor = `${valor}${fuera ? ' *' : ''}`;

        doc.font('Helvetica').fontSize(9);
        const altoParametro = doc.heightOfString(etiqueta, { width: COL.parametro.ancho });
        doc.font(fuera ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
        const altoValor = doc.heightOfString(textoValor, { width: colValor.ancho });
        doc.font('Helvetica').fontSize(8);
        const altoReferencia = esGrupo
          ? 0
          : doc.heightOfString(referencia || '—', { width: COL.referencia.ancho });

        const altoFila = Math.max(14, altoParametro, altoValor, altoReferencia) + 6;
        asegurarEspacio(altoFila);
        const y = doc.y;

        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(COLOR.tinta)
          .text(etiqueta, COL.parametro.x, y + 1, { width: COL.parametro.ancho });

        doc
          .font(fuera ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(9)
          .fillColor(fuera ? COLOR.alerta : COLOR.tinta)
          .text(textoValor, colValor.x, y + 1, { width: colValor.ancho });

        if (!esGrupo) {
          doc
            .font('Helvetica')
            .fontSize(8)
            .fillColor(COLOR.suave)
            .text(unidad || '—', COL.unidad.x, y + 1.5, { width: COL.unidad.ancho });
          doc.text(referencia || '—', COL.referencia.x, y + 1.5, {
            width: COL.referencia.ancho,
          });
        }

        doc
          .moveTo(MARGEN, y + altoFila - 2)
          .lineTo(bordeDerecho, y + altoFila - 2)
          .lineWidth(0.4)
          .strokeColor(COLOR.lineaSuave)
          .stroke();
        doc.y = y + altoFila;
      };

      let hayFueraDeRango = false;

      for (const seccion of secciones) {
        if (!seccion.items.length) continue;
        if (seccion.hayFueraDeRango) hayFueraDeRango = true;

        // Separación antes de cada sección.
        if (doc.y > MARGEN + 110) doc.y += 8;

        if (seccion.titulo) {
          asegurarEspacio(30);
          const yTitulo = doc.y;
          doc
            .rect(MARGEN, yTitulo + 1, 3, 12)
            .fill(COLOR.carmesi);
          doc
            .font('Helvetica-Bold')
            .fontSize(10.5)
            .fillColor(COLOR.carmesi)
            .text(seccion.titulo, MARGEN + 9, yTitulo, {
              width: anchoContenido - 9,
            });
          doc
            .moveTo(MARGEN, doc.y + 4)
            .lineTo(bordeDerecho, doc.y + 4)
            .lineWidth(0.6)
            .strokeColor(COLOR.linea)
            .stroke();
          doc.y += 10;
        }

        const tieneCampos = seccion.items.some((item) => item.tipo === 'campo');
        if (tieneCampos) dibujarEncabezadoTabla();

        for (const item of seccion.items) {
          if (item.tipo === 'campo') {
            const resultado = item.resultado;
            const parametro = resultado.parametro ?? {};
            dibujarFila({
              etiqueta: parametro.nombre_parametro ?? parametro.id ?? 'Parámetro',
              valor: resultado.valor,
              unidad: parametro.unidad ?? '',
              referencia: rangoTexto(
                parametro.rango_referencia_min,
                parametro.rango_referencia_max
              ),
              fuera: Boolean(resultado.fuera_de_rango),
              esGrupo: false,
            });
          } else {
            const valores = item.resultados.map((resultado) => resultado.valor);
            const fuera = item.resultados.some((resultado) => resultado.fuera_de_rango);
            dibujarFila({
              etiqueta: item.titulo,
              valor: valores.join(' · '),
              unidad: '',
              referencia: '',
              fuera,
              esGrupo: true,
            });
          }
        }
      }

      if (hayFueraDeRango) {
        asegurarEspacio(20);
        doc.y += 8;
        doc
          .font('Helvetica-Oblique')
          .fontSize(7.5)
          .fillColor(COLOR.alerta)
          .text(
            '* Valor fuera del rango de referencia.',
            MARGEN,
            doc.y,
            { width: anchoContenido }
          );
      }
    }

    dibujarPie();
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
