export const TZ = 'America/Caracas';

export const ahoraISO = () => new Date().toISOString();

export const sumarMinutos = (fecha, minutos) =>
  new Date(new Date(fecha).getTime() + minutos * 60_000).toISOString();

export const sumarHoras = (fecha, horas) => sumarMinutos(fecha, horas * 60);

/** Devuelve YYYY-MM-DD en hora de Venezuela. */
export function fechaVenezuela(fechaISO = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(fechaISO));
}

/** Devuelve HH:mm en hora de Venezuela. */
export function horaVenezuela(fechaISO = new Date()) {
  return new Intl.DateTimeFormat('es-VE', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(fechaISO));
}

export function mismoDiaVenezuela(fechaISO, ymd) {
  return fechaVenezuela(fechaISO) === ymd;
}

/** Construye un ISO UTC a partir de una fecha/hora local de Venezuela (UTC-4). */
export function isoDesdeVenezuela(ymd, hora = '00:00') {
  const [anio, mes, dia] = ymd.split('-').map(Number);
  const [h, m] = hora.split(':').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia, h + 4, m, 0, 0)).toISOString();
}

/**
 * Extrae YYYY-MM-DD de una columna `date` (string) o de un ISO completo.
 * Devuelve null si el valor no representa una fecha válida.
 */
export function fechaDiaSQL(valor) {
  if (!valor) return null;
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    return valor.toISOString().slice(0, 10);
  }
  const texto = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  const coincidencia = texto.match(/^(\d{4}-\d{2}-\d{2})T/);
  return coincidencia ? coincidencia[1] : null;
}

/**
 * Presenta una fecha sin hora como mediodía UTC para que, al formatearla en
 * America/Caracas, no retroceda un día por el desfase de zona horaria.
 */
export function fechaDiaAPI(valor) {
  const ymd = fechaDiaSQL(valor);
  return ymd ? `${ymd}T12:00:00.000Z` : null;
}

export function esFechaValida(valor) {
  const texto = String(valor ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T12:00:00Z`);
  return (
    !Number.isNaN(fecha.getTime()) &&
    fecha.toISOString().slice(0, 10) === texto
  );
}

export function sumarDiasFecha(valor, dias) {
  const ymd = fechaDiaSQL(valor);
  if (!ymd) return null;
  const fecha = new Date(`${ymd}T12:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

export function minutosDesdeMedianoche(hora) {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + m;
}

export function minutosAHora(minutos) {
  const h = Math.floor(minutos / 60) % 24;
  const m = minutos % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
