/**
 * Definición clínica de las mediciones de composición corporal.
 *
 * Cubre los 15 valores originales de bioimpedancia y los valores adicionales
 * que informa la báscula de bioimpedancia (datos generales, composición
 * corporal, control de peso, equilibrio muscular, análisis segmentario,
 * proporción muscular, grasa segmentaria y recomendaciones).
 *
 * - `min` / `max`: límites de plausibilidad para la captura (validación en
 *   backend y en el formulario). No son rangos de referencia clínicos.
 * - `refMin` / `refMax`: rango de referencia fijo usado para señalar valores
 *   fuera de rango (⚠). Solo aplica a IMC, grasa visceral y agua corporal
 *   total; el resto de campos no tiene un rango fijo.
 * - `decimales`: precisión con la que se presenta el valor (por omisión 1).
 * - `familia` / `segmento`: en campos segmentarios, claves para leer las
 *   valoraciones de la escala (`evaluaciones_escala.segmentos`).
 * - `bloque`: campos de texto largo que se muestran como párrafo y no como
 *   fila de tabla (p. ej. recomendaciones).
 *
 * `evaluaciones_escala` (JSONB) guarda la información cualitativa y los
 * rangos personalizados que calcula el equipo:
 * {
 *   "estados":  { "<clave_campo>": "por encima" | "normal" | "elevado" | ... },
 *   "rangos":   { "<clave_campo>": { "min": 18.5, "max": 25, "texto": "18.5~25" } },
 *   "segmentos": {
 *     "equilibrio": { "brazo_izquierdo": "Cumplida", ... },
 *     "analisis": { ... },
 *     "proporcion_muscular": { ... },
 *     "grasa": { ... }
 *   },
 *   "evaluacion_nutricional": { "agua_corporal": "normal", ... },
 *   "fuerza_corporal": { "superior": "normal", ... }
 * }
 */

export const GRUPOS_COMPOSICION = [
  { clave: 'generales', titulo: 'Datos generales' },
  { clave: 'antropometria', titulo: 'Antropometría' },
  { clave: 'grasa', titulo: 'Compartimento graso' },
  { clave: 'musculo', titulo: 'Masa muscular y hueso' },
  { clave: 'hidratacion', titulo: 'Hidratación y metabolismo' },
  { clave: 'control_peso', titulo: 'Control de peso' },
  { clave: 'clinica', titulo: 'Valoración clínica' },
  {
    clave: 'equilibrio',
    titulo: 'Equilibrio muscular (masa magra blanda)',
    avanzado: true,
  },
  {
    clave: 'segmentario',
    titulo: 'Análisis segmentario de masa magra',
    avanzado: true,
  },
  {
    clave: 'proporcion_muscular',
    titulo: 'Proporción de masa muscular',
    avanzado: true,
  },
  { clave: 'grasa_segmentaria', titulo: 'Grasa segmentaria', avanzado: true },
];

export const SEGMENTOS_COMPOSICION = [
  { clave: 'brazo_izquierdo', etiqueta: 'Brazo izquierdo' },
  { clave: 'brazo_derecho', etiqueta: 'Brazo derecho' },
  { clave: 'tronco', etiqueta: 'Tronco' },
  { clave: 'pierna_izquierda', etiqueta: 'Pierna izquierda' },
  { clave: 'pierna_derecha', etiqueta: 'Pierna derecha' },
];

const SUGERENCIAS_GENERO = ['Hombre', 'Mujer', 'Otro'];
const SUGERENCIAS_COMPLEXION = [
  'Delgada',
  'Normal',
  'Atlética',
  'Robusta',
  'Sobrepeso',
  'Obesidad',
];

// ── Campos segmentarios ────────────────────────────────────────────────────
const equilibrioMuscular = SEGMENTOS_COMPOSICION.flatMap((segmento) => [
  {
    clave: `${segmento.clave}_masa_magra_blanda_kg`,
    etiqueta: `${segmento.etiqueta} (kg)`,
    unidad: 'kg',
    grupo: 'equilibrio',
    tipo: 'decimal',
    min: 0,
    max: 500,
    paso: 0.01,
    decimales: 2,
    familia: 'equilibrio',
    segmento: segmento.clave,
  },
  {
    clave: `${segmento.clave}_masa_magra_blanda_pct`,
    etiqueta: `${segmento.etiqueta} (%)`,
    unidad: '%',
    grupo: 'equilibrio',
    tipo: 'decimal',
    min: 0,
    max: 300,
    paso: 0.1,
    familia: 'equilibrio',
    segmento: segmento.clave,
  },
]);

const analisisSegmentario = SEGMENTOS_COMPOSICION.flatMap((segmento) => [
  {
    clave: `${segmento.clave}_masa_magra_kg`,
    etiqueta: `${segmento.etiqueta} (kg)`,
    unidad: 'kg',
    grupo: 'segmentario',
    tipo: 'decimal',
    min: 0,
    max: 500,
    paso: 0.01,
    decimales: 2,
    familia: 'analisis',
    segmento: segmento.clave,
  },
  {
    clave: `${segmento.clave}_masa_magra_pct`,
    etiqueta: `${segmento.etiqueta} (%)`,
    unidad: '%',
    grupo: 'segmentario',
    tipo: 'decimal',
    min: 0,
    max: 500,
    paso: 0.1,
    familia: 'analisis',
    segmento: segmento.clave,
  },
]);

const proporcionMuscular = SEGMENTOS_COMPOSICION.map((segmento) => ({
  clave: `${segmento.clave}_proporcion_muscular_pct`,
  etiqueta: segmento.etiqueta,
  unidad: '%',
  grupo: 'proporcion_muscular',
  tipo: 'decimal',
  min: 0,
  max: 100,
  paso: 0.1,
  familia: 'proporcion_muscular',
  segmento: segmento.clave,
}));

const grasaSegmentaria = SEGMENTOS_COMPOSICION.map((segmento) => ({
  clave: `${segmento.clave}_grasa_segmentaria_pct`,
  etiqueta: segmento.etiqueta,
  unidad: '%',
  grupo: 'grasa_segmentaria',
  tipo: 'decimal',
  min: 0,
  max: 100,
  paso: 0.1,
  familia: 'grasa',
  segmento: segmento.clave,
}));

export const CAMPOS_COMPOSICION = [
  // ── Datos generales ────────────────────────────────────────────────────
  {
    clave: 'edad_anios',
    etiqueta: 'Edad',
    unidad: 'años',
    grupo: 'generales',
    tipo: 'entero',
    min: 0,
    max: 120,
    paso: 1,
  },
  {
    clave: 'genero',
    etiqueta: 'Género',
    unidad: '',
    grupo: 'generales',
    tipo: 'texto',
    maxLength: 30,
    sugerencias: SUGERENCIAS_GENERO,
    placeholder: 'Hombre, Mujer u Otro',
  },
  {
    clave: 'altura_cm',
    etiqueta: 'Altura',
    unidad: 'cm',
    grupo: 'generales',
    tipo: 'decimal',
    min: 50,
    max: 250,
    paso: 0.1,
  },
  {
    clave: 'puntuacion_condicion_fisica',
    etiqueta: 'Puntuación condición física',
    unidad: '/100',
    grupo: 'generales',
    tipo: 'decimal',
    min: 0,
    max: 100,
    paso: 0.1,
  },

  // ── Antropometría ──────────────────────────────────────────────────────
  {
    clave: 'peso_kg',
    etiqueta: 'Peso',
    unidad: 'kg',
    grupo: 'antropometria',
    tipo: 'decimal',
    min: 1,
    max: 500,
    paso: 0.1,
    decimales: 2,
  },
  {
    clave: 'imc',
    etiqueta: 'IMC',
    unidad: 'kg/m²',
    grupo: 'antropometria',
    tipo: 'decimal',
    min: 5,
    max: 150,
    paso: 0.1,
    refMin: 18.5,
    refMax: 24.9,
  },

  // ── Compartimento graso ────────────────────────────────────────────────
  {
    clave: 'grasa_corporal_pct',
    etiqueta: 'Grasa corporal',
    unidad: '%',
    grupo: 'grasa',
    tipo: 'decimal',
    min: 0,
    max: 100,
    paso: 0.1,
  },
  {
    clave: 'masa_grasa_kg',
    etiqueta: 'Masa grasa corporal',
    unidad: 'kg',
    grupo: 'grasa',
    tipo: 'decimal',
    min: 0,
    max: 500,
    paso: 0.01,
    decimales: 2,
  },
  {
    clave: 'grasa_visceral_indice',
    etiqueta: 'Grasa visceral',
    unidad: 'índice',
    grupo: 'grasa',
    tipo: 'decimal',
    min: 1,
    max: 50,
    paso: 0.1,
    refMin: 1,
    refMax: 9,
    ayuda: 'Escala 1–50 según el equipo; referencia 1–9.',
  },
  {
    clave: 'grasa_subcutanea_pct',
    etiqueta: 'Grasa subcutánea',
    unidad: '%',
    grupo: 'grasa',
    tipo: 'decimal',
    min: 0,
    max: 100,
    paso: 0.1,
    ayuda: 'Índice de grasa subcutánea informado por el equipo.',
  },
  {
    clave: 'masa_grasa_subcutanea_kg',
    etiqueta: 'Masa de grasa subcutánea',
    unidad: 'kg',
    grupo: 'grasa',
    tipo: 'decimal',
    min: 0,
    max: 500,
    paso: 0.01,
    decimales: 2,
  },

  // ── Masa muscular y hueso ──────────────────────────────────────────────
  {
    clave: 'masa_libre_grasa_kg',
    etiqueta: 'Masa libre de grasa',
    unidad: 'kg',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 1,
    max: 500,
    paso: 0.1,
    decimales: 2,
  },
  {
    clave: 'masa_magra_blanda_kg',
    etiqueta: 'Masa magra blanda',
    unidad: 'kg',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 0,
    max: 500,
    paso: 0.01,
    decimales: 2,
  },
  {
    clave: 'masa_muscular_kg',
    etiqueta: 'Masa muscular',
    unidad: 'kg',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 1,
    max: 500,
    paso: 0.1,
    decimales: 2,
  },
  {
    clave: 'masa_muscular_esqueletica_kg',
    etiqueta: 'Músculo esquelético',
    unidad: 'kg',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 0,
    max: 500,
    paso: 0.01,
    decimales: 2,
  },
  {
    clave: 'masa_muscular_esqueletica_pct',
    etiqueta: 'Proporción de músculo esquelético',
    unidad: '%',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 0,
    max: 100,
    paso: 0.1,
  },
  {
    clave: 'indice_masa_muscular_pct',
    etiqueta: 'Índice de masa muscular',
    unidad: '%',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 0,
    max: 200,
    paso: 0.1,
  },
  {
    clave: 'smi',
    etiqueta: 'SMI',
    unidad: 'kg/m²',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 0,
    max: 50,
    paso: 0.1,
    ayuda: 'Índice de músculo esquelético (Skeletal Muscle Index).',
  },
  {
    clave: 'masa_osea_kg',
    etiqueta: 'Masa ósea',
    unidad: 'kg',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 0.1,
    max: 100,
    paso: 0.01,
    decimales: 2,
  },
  {
    clave: 'proporcion_hueso_pct',
    etiqueta: 'Proporción de hueso',
    unidad: '%',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 0,
    max: 100,
    paso: 0.1,
  },

  // ── Hidratación y metabolismo ──────────────────────────────────────────
  {
    clave: 'agua_corporal_total_pct',
    etiqueta: 'Agua corporal total',
    unidad: '%',
    grupo: 'hidratacion',
    tipo: 'decimal',
    min: 0,
    max: 100,
    paso: 0.1,
    refMin: 50,
    refMax: 65,
  },
  {
    clave: 'agua_corporal_l',
    etiqueta: 'Agua corporal',
    unidad: 'L',
    grupo: 'hidratacion',
    tipo: 'decimal',
    min: 0,
    max: 200,
    paso: 0.1,
  },
  {
    clave: 'proteinas_pct',
    etiqueta: 'Proteínas',
    unidad: '%',
    grupo: 'hidratacion',
    tipo: 'decimal',
    min: 0,
    max: 100,
    paso: 0.1,
  },
  {
    clave: 'proteina_kg',
    etiqueta: 'Proteína',
    unidad: 'kg',
    grupo: 'hidratacion',
    tipo: 'decimal',
    min: 0,
    max: 200,
    paso: 0.01,
    decimales: 2,
  },
  {
    clave: 'metabolismo_basal_kcal',
    etiqueta: 'Metabolismo basal (BMR)',
    unidad: 'kcal',
    grupo: 'hidratacion',
    tipo: 'decimal',
    min: 200,
    max: 20000,
    paso: 1,
  },
  {
    clave: 'edad_metabolica_anios',
    etiqueta: 'Edad metabólica',
    unidad: 'años',
    grupo: 'hidratacion',
    tipo: 'decimal',
    min: 1,
    max: 150,
    paso: 1,
  },

  // ── Control de peso ────────────────────────────────────────────────────
  {
    clave: 'peso_deseado_kg',
    etiqueta: 'Peso deseado',
    unidad: 'kg',
    grupo: 'control_peso',
    tipo: 'decimal',
    min: 0,
    max: 500,
    paso: 0.01,
    decimales: 2,
  },
  {
    clave: 'control_peso_kg',
    etiqueta: 'Control de peso',
    unidad: 'kg',
    grupo: 'control_peso',
    tipo: 'decimal',
    min: -500,
    max: 500,
    paso: 0.01,
    decimales: 2,
  },
  {
    clave: 'control_grasa_kg',
    etiqueta: 'Control de grasa',
    unidad: 'kg',
    grupo: 'control_peso',
    tipo: 'decimal',
    min: -500,
    max: 500,
    paso: 0.01,
    decimales: 2,
  },
  {
    clave: 'control_muscular_kg',
    etiqueta: 'Control muscular',
    unidad: 'kg',
    grupo: 'control_peso',
    tipo: 'decimal',
    min: -500,
    max: 500,
    paso: 0.01,
    decimales: 2,
  },

  // ── Valoración clínica ─────────────────────────────────────────────────
  {
    clave: 'complexion',
    etiqueta: 'Complexión física',
    unidad: '',
    grupo: 'clinica',
    tipo: 'texto',
    maxLength: 120,
    sugerencias: SUGERENCIAS_COMPLEXION,
    placeholder: 'Ej. Normal, atlética, robusta…',
  },
  {
    clave: 'frecuencia_cardiaca_reposo_lpm',
    etiqueta: 'Frecuencia cardíaca en reposo',
    unidad: 'lpm',
    grupo: 'clinica',
    tipo: 'entero',
    min: 20,
    max: 250,
    paso: 1,
  },
  {
    clave: 'relacion_cintura_cadera',
    etiqueta: 'Relación cintura-cadera',
    unidad: '',
    grupo: 'clinica',
    tipo: 'decimal',
    min: 0,
    max: 5,
    paso: 0.01,
    decimales: 2,
  },
  {
    clave: 'clasificacion_corporal',
    etiqueta: 'Clasificación corporal',
    unidad: '',
    grupo: 'clinica',
    tipo: 'texto',
    maxLength: 200,
    placeholder: 'Formas del cuerpo: clasificación informada por la escala',
  },
  {
    clave: 'recomendaciones',
    etiqueta: 'Recomendaciones de la escala',
    unidad: '',
    grupo: 'clinica',
    tipo: 'texto',
    maxLength: 4000,
    multilinea: true,
    bloque: true,
    placeholder: 'Recomendaciones textuales que imprime el informe de la báscula…',
  },

  // ── Equilibrio muscular (masa magra blanda segmentaria) ────────────────
  {
    clave: 'equilibrio_superior',
    etiqueta: 'Equilibrio superior',
    unidad: '',
    grupo: 'equilibrio',
    tipo: 'texto',
    maxLength: 120,
    placeholder: 'Ej. Equilibrado, ligeramente desequilibrado…',
  },
  {
    clave: 'equilibrio_inferior',
    etiqueta: 'Equilibrio inferior',
    unidad: '',
    grupo: 'equilibrio',
    tipo: 'texto',
    maxLength: 120,
    placeholder: 'Ej. Equilibrado, ligeramente desequilibrado…',
  },
  {
    clave: 'equilibrio_superior_inferior',
    etiqueta: 'Equilibrio superior-inferior',
    unidad: '',
    grupo: 'equilibrio',
    tipo: 'texto',
    maxLength: 120,
    placeholder: 'Ej. Equilibrado, ligeramente desequilibrado…',
  },
  ...equilibrioMuscular,

  // ── Análisis segmentario de masa magra ─────────────────────────────────
  ...analisisSegmentario,

  // ── Proporción de masa muscular ────────────────────────────────────────
  ...proporcionMuscular,

  // ── Grasa segmentaria ──────────────────────────────────────────────────
  ...grasaSegmentaria,
];

export const CLAVES_COMPOSICION = CAMPOS_COMPOSICION.map((campo) => campo.clave);

/** Campo numérico o de texto a partir de su clave. */
export const campoComposicion = (clave) =>
  CAMPOS_COMPOSICION.find((campo) => campo.clave === clave) ?? null;

/** Convierte un valor crudo a número (o null si está vacío / no es numérico). */
export function numeroONull(valor) {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'string' && valor.trim() === '') return null;
  const numero = typeof valor === 'number' ? valor : Number(String(valor).trim().replace(',', '.'));
  return Number.isFinite(numero) ? numero : null;
}

/** Indica si un valor numérico está fuera del rango de referencia clínico. */
export function campoFueraDeRango(campo, valor) {
  const numero = numeroONull(valor);
  if (numero === null || !campo) return false;
  if (campo.refMin !== null && campo.refMin !== undefined && numero < campo.refMin) return true;
  if (campo.refMax !== null && campo.refMax !== undefined && numero > campo.refMax) return true;
  return false;
}

/** Claves de la medición que están fuera del rango de referencia. */
export function clavesFueraDeRango(medicion) {
  if (!medicion) return [];
  return CAMPOS_COMPOSICION.filter((campo) =>
    campoFueraDeRango(campo, medicion[campo.clave])
  ).map((campo) => campo.clave);
}

/**
 * Rango personalizado y valoración cualitativa que informa el equipo de
 * bioimpedancia para un campo (`evaluaciones_escala`). Devuelve null si no hay
 * datos para ese campo.
 */
export function evaluacionEscala(medicion, campo) {
  const datos = medicion?.evaluaciones_escala;
  if (!datos || typeof datos !== 'object' || !campo) return null;
  const rango = datos.rangos?.[campo.clave] ?? null;
  const estado =
    campo.familia && campo.segmento
      ? (datos.segmentos?.[campo.familia]?.[campo.segmento] ?? null)
      : (datos.estados?.[campo.clave] ?? null);
  if (!rango && !estado) return null;
  return { rango, estado };
}

/** Grupos con los campos y valores ya resueltos (para PDF y UI). */
export function evaluarMedicion(medicion) {
  return GRUPOS_COMPOSICION.map((grupo) => ({
    ...grupo,
    campos: CAMPOS_COMPOSICION.filter((campo) => campo.grupo === grupo.clave).map(
      (campo) => {
        const bruto = medicion?.[campo.clave] ?? null;
        const valor =
          campo.tipo === 'texto'
            ? bruto === null || bruto === undefined || String(bruto).trim() === ''
              ? null
              : String(bruto).trim()
            : numeroONull(bruto);
        return {
          ...campo,
          valor,
          fuera_de_rango: campo.tipo === 'texto' ? false : campoFueraDeRango(campo, valor),
          escala: evaluacionEscala(medicion, campo),
        };
      }
    ),
  }));
}
