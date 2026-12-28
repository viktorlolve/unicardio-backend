import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { fechaVenezuela, sumarDiasFecha } from '../utils/fechas.js';

export const CLAVE_CUPO_LABORATORIO = 'laboratorio_cupo_maximo_diario';
export const CUPO_LABORATORIO_DEFECTO = 30;
export const CUPO_LABORATORIO_MAXIMO = 500;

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
 */
export async function disponibilidadLaboratorioDelMes(mesParam) {
  const mes = validarMes(mesParam);
  const cupo = await obtenerCupoMaximoDiario();
  const dias = diasDelMes(mes);
  const conteos = await repo.citasLaboratorio.contarPorFechas(
    dias[0],
    dias[dias.length - 1]
  );

  return dias.map((fecha) => ({
    fecha,
    cupos_restantes: Math.max(0, cupo - (conteos[fecha] ?? 0)),
  }));
}

/** Primer día posterior a `desdeFecha` con cupo disponible (hasta 90 días). */
export async function buscarProximoDiaConCupo(desdeFecha, cupo) {
  if (cupo <= 0) return null;
  const desde = sumarDiasFecha(desdeFecha, 1);
  const hasta = sumarDiasFecha(desdeFecha, 90);
  const conteos = await repo.citasLaboratorio.contarPorFechas(desde, hasta);

  let fecha = desde;
  for (let i = 0; i < 90; i += 1) {
    if ((conteos[fecha] ?? 0) < cupo) return fecha;
    fecha = sumarDiasFecha(fecha, 1);
  }
  return null;
}
