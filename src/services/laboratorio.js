import { randomUUID } from 'node:crypto';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { fechaVenezuela, sumarDiasFecha } from '../utils/fechas.js';

export const CLAVE_CUPO_LABORATORIO = 'laboratorio_cupo_maximo_diario';
export const CLAVE_DIAS_LABORATORIO = 'laboratorio_dias_atencion';
export const CLAVE_BLOQUEOS_LABORATORIO = 'laboratorio_bloqueos';

export const CUPO_LABORATORIO_DEFECTO = 30;
export const CUPO_LABORATORIO_MAXIMO = 500;
/** 0 = domingo, 1 = lunes … 6 = sábado. Por defecto se atiende de lunes a sábado. */
export const DIAS_LABORATORIO_DEFECTO = [1, 2, 3, 4, 5, 6];

/** Cupo máximo diario de citas de laboratorio (configuracion.valor es JSONB). */
export async function obtenerCupoMaximoDiario() {
  const valor = await repo.configuracion.obtener(
    CLAVE_CUPO_LABORATORIO,
    CUPO_LABORATORIO_DEFECTO
  );
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero < 0) return CUPO_LABORATORIO_DEFECTO;
  return Math.floor(numero);
}

export async function guardarCupoMaximoDiario(cupo) {
  const numero = Number(cupo);
  if (
    !Number.isInteger(numero) ||
    numero < 0 ||
    numero > CUPO_LABORATORIO_MAXIMO
  ) {
    throw new ErrorApp(
      400,
      `El cupo máximo diario debe ser un número entero entre 0 y ${CUPO_LABORATORIO_MAXIMO}.`
    );
  }
  await repo.configuracion.guardar(CLAVE_CUPO_LABORATORIO, numero);
  return numero;
}

function normalizarDias(dias) {
  if (!Array.isArray(dias)) return null;
  const numeros = [...new Set(dias.map((dia) => Number(dia)))];
  if (
    numeros.length === 0 ||
    numeros.some((dia) => !Number.isInteger(dia) || dia < 0 || dia > 6)
  ) {
    return null;
  }
  return numeros.sort((a, b) => a - b);
}

export async function obtenerDiasAtencion() {
  const valor = await repo.configuracion.obtener(
    CLAVE_DIAS_LABORATORIO,
    DIAS_LABORATORIO_DEFECTO
  );
  return normalizarDias(valor) ?? [...DIAS_LABORATORIO_DEFECTO];
}

export async function guardarDiasAtencion(dias) {
  const normalizados = normalizarDias(dias);
  if (!normalizados) {
    throw new ErrorApp(
      400,
      'Seleccione al menos un día de atención válido (lunes a domingo).'
    );
  }
  await repo.configuracion.guardar(CLAVE_DIAS_LABORATORIO, normalizados);
  return normalizados;
}

function normalizarBloqueos(valor) {
  if (!Array.isArray(valor)) return [];
  return valor
    .filter(
      (bloqueo) =>
        bloqueo &&
        typeof bloqueo.fecha_inicio === 'string' &&
        typeof bloqueo.fecha_fin === 'string'
    )
    .map((bloqueo) => ({ ...bloqueo }));
}

export async function obtenerBloqueosLaboratorio() {
  const valor = await repo.configuracion.obtener(
    CLAVE_BLOQUEOS_LABORATORIO,
    []
  );
  return normalizarBloqueos(valor);
}

export async function listarBloqueosLaboratorio() {
  const bloqueos = await obtenerBloqueosLaboratorio();
  return bloqueos.sort(
    (a, b) =>
      b.fecha_inicio.localeCompare(a.fecha_inicio) ||
      b.fecha_fin.localeCompare(a.fecha_fin)
  );
}

async function guardarBloqueosLaboratorio(bloqueos) {
  await repo.configuracion.guardar(CLAVE_BLOQUEOS_LABORATORIO, bloqueos);
}

export async function crearBloqueoLaboratorio({
  fecha_inicio,
  fecha_fin,
  motivo,
  creado_por,
}) {
  const bloqueos = await obtenerBloqueosLaboratorio();
  const bloqueo = {
    id: randomUUID(),
    fecha_inicio,
    fecha_fin,
    motivo: motivo || null,
    creado_por: creado_por ?? null,
    created_at: new Date().toISOString(),
  };
  await guardarBloqueosLaboratorio([...bloqueos, bloqueo]);
  return bloqueo;
}

export async function eliminarBloqueoLaboratorio(id) {
  const bloqueos = await obtenerBloqueosLaboratorio();
  const indice = bloqueos.findIndex((bloqueo) => bloqueo.id === id);
  if (indice === -1) return false;
  bloqueos.splice(indice, 1);
  await guardarBloqueosLaboratorio(bloqueos);
  return true;
}

export function diaSemanaDeFecha(fecha) {
  return new Date(`${fecha}T12:00:00Z`).getUTCDay();
}

export function fechaEstaBloqueada(fecha, bloqueos = []) {
  return bloqueos.some(
    (bloqueo) =>
      bloqueo.fecha_inicio <= fecha && fecha <= bloqueo.fecha_fin
  );
}

export function estadoDiaConDatos(fecha, diasAtencion, bloqueos) {
  const atiende = diasAtencion.includes(diaSemanaDeFecha(fecha));
  if (!atiende) {
    return { habilitado: false, motivo_cierre: 'no_laborable' };
  }
  if (fechaEstaBloqueada(fecha, bloqueos)) {
    return { habilitado: false, motivo_cierre: 'bloqueado' };
  }
  return { habilitado: true, motivo_cierre: null };
}

export async function estadoDiaLaboratorio(fecha) {
  const [diasAtencion, bloqueos] = await Promise.all([
    obtenerDiasAtencion(),
    obtenerBloqueosLaboratorio(),
  ]);
  return estadoDiaConDatos(fecha, diasAtencion, bloqueos);
}

export async function resumenConfiguracionLaboratorio() {
  const [cupoMaximo, diasAtencion, bloqueos] = await Promise.all([
    obtenerCupoMaximoDiario(),
    obtenerDiasAtencion(),
    obtenerBloqueosLaboratorio(),
  ]);
  const hoy = fechaVenezuela();
  const conteos = await repo.citasLaboratorio.contarPorFechas(hoy, hoy);
  const citasHoy = conteos[hoy] ?? 0;
  const estadoHoy = estadoDiaConDatos(hoy, diasAtencion, bloqueos);
  return {
    cupo_maximo_diario: cupoMaximo,
    cupo_por_defecto: CUPO_LABORATORIO_DEFECTO,
    cupo_maximo_permitido: CUPO_LABORATORIO_MAXIMO,
    dias_atencion: diasAtencion,
    dias_atencion_por_defecto: [...DIAS_LABORATORIO_DEFECTO],
    fecha_hoy: hoy,
    hoy_habilitado: estadoHoy.habilitado,
    hoy_motivo_cierre: estadoHoy.motivo_cierre,
    citas_activas_hoy: citasHoy,
    cupos_restantes_hoy: estadoHoy.habilitado
      ? Math.max(0, cupoMaximo - citasHoy)
      : 0,
  };
}

export function mesActualVenezuela() {
  return fechaVenezuela().slice(0, 7);
}

export function validarMes(mes) {
  if (mes === undefined || mes === null || String(mes).trim() === '') {
    return mesActualVenezuela();
  }
  const texto = String(mes).trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(texto)) {
    throw new ErrorApp(400, 'Mes inválido. Use el formato YYYY-MM.');
  }
  return texto;
}

export function diasDelMes(mes) {
  const [anio, numeroMes] = mes.split('-').map(Number);
  const total = new Date(Date.UTC(anio, numeroMes, 0)).getUTCDate();
  return Array.from(
    { length: total },
    (_, indice) => `${mes}-${String(indice + 1).padStart(2, '0')}`
  );
}

/**
 * Disponibilidad de laboratorio por día del mes: solo fechas y cupos
 * restantes, sin ningún dato de pacientes (apto para la landing pública).
 * Con `detalle` se agregan los campos que explican si el día está cerrado
 * por día no laborable o por bloqueo puntual.
 */
export async function disponibilidadLaboratorioDelMes(
  mesParam,
  { detalle = false } = {}
) {
  const mes = validarMes(mesParam);
  const [cupo, diasAtencion, bloqueos] = await Promise.all([
    obtenerCupoMaximoDiario(),
    obtenerDiasAtencion(),
    obtenerBloqueosLaboratorio(),
  ]);
  const dias = diasDelMes(mes);
  const conteos = await repo.citasLaboratorio.contarPorFechas(
    dias[0],
    dias[dias.length - 1]
  );

  return dias.map((fecha) => {
    const estado = estadoDiaConDatos(fecha, diasAtencion, bloqueos);
    const cuposRestantes = estado.habilitado
      ? Math.max(0, cupo - (conteos[fecha] ?? 0))
      : 0;
    const item = { fecha, cupos_restantes: cuposRestantes };
    if (detalle) {
      item.habilitado = estado.habilitado;
      item.motivo_cierre = estado.motivo_cierre;
    }
    return item;
  });
}

/** Primer día posterior a `desdeFecha` con cupo disponible (hasta 90 días). */
export async function buscarProximoDiaConCupo(
  desdeFecha,
  cupo,
  { diasAtencion, bloqueos } = {}
) {
  if (cupo <= 0) return null;
  const [dias, bloqueosConfig] = await Promise.all([
    diasAtencion
      ? Promise.resolve(diasAtencion)
      : obtenerDiasAtencion(),
    bloqueos
      ? Promise.resolve(bloqueos)
      : obtenerBloqueosLaboratorio(),
  ]);
  const desde = sumarDiasFecha(desdeFecha, 1);
  const hasta = sumarDiasFecha(desdeFecha, 90);
  const conteos = await repo.citasLaboratorio.contarPorFechas(desde, hasta);

  let fecha = desde;
  for (let i = 0; i < 90; i += 1) {
    const estado = estadoDiaConDatos(fecha, dias, bloqueosConfig);
    if (estado.habilitado && (conteos[fecha] ?? 0) < cupo) return fecha;
    fecha = sumarDiasFecha(fecha, 1);
  }
  return null;
}
