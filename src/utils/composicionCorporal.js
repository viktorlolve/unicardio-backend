/**
 * Definición clínica de las mediciones de composición corporal.
 *
 * - `min` / `max`: límites de plausibilidad para la captura (validación en
 *   backend y en el formulario). No son rangos de referencia clínicos.
 * - `refMin` / `refMax`: rango de referencia usado solo para señalar valores
 *   fuera de rango (⚠). Solo aplica a IMC, grasa visceral y agua corporal
 *   total; el resto de campos no tiene un rango fijo.
 */

export const GRUPOS_COMPOSICION = [
  { clave: 'antropometria', titulo: 'Antropometría' },
  { clave: 'grasa', titulo: 'Compartimento graso' },
  { clave: 'musculo', titulo: 'Masa magra y muscular' },
  { clave: 'hidratacion', titulo: 'Hidratación y metabolismo' },
  { clave: 'clinica', titulo: 'Valoración clínica' },
];

export const CAMPOS_COMPOSICION = [
  {
    clave: 'peso_kg',
    etiqueta: 'Peso',
    unidad: 'kg',
    grupo: 'antropometria',
    tipo: 'decimal',
    min: 1,
    max: 500,
    paso: 0.1,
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
  },
  {
    clave: 'masa_libre_grasa_kg',
    etiqueta: 'Masa libre de grasa',
    unidad: 'kg',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 1,
    max: 500,
    paso: 0.1,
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
  },
  {
    clave: 'masa_muscular_esqueletica_pct',
    etiqueta: 'Masa muscular esquelética',
    unidad: '%',
    grupo: 'musculo',
    tipo: 'decimal',
    min: 0,
    max: 100,
    paso: 0.1,
  },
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
    clave: 'masa_osea_kg',
    etiqueta: 'Masa ósea',
    unidad: 'kg',
    grupo: 'hidratacion',
    tipo: 'decimal',
    min: 0.1,
    max: 100,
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
  {
    clave: 'complexion',
    etiqueta: 'Complexión física',
    unidad: '',
    grupo: 'clinica',
    tipo: 'texto',
    maxLength: 120,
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
        };
      }
    ),
  }));
}
