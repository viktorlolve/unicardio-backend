import { repo } from '../repositories/index.js';
import { fechaVenezuela, horaVenezuela } from './fechas.js';

/** Devuelve una fecha YYYY-MM-DD en hora de Venezuela formateada como dd/mm/yyyy. */
export function fechaVenezuelaLegible(fechaISO = new Date()) {
  const ymd = fechaVenezuela(fechaISO);
  const [anio, mes, dia] = ymd.split('-');
  return `${dia}/${mes}/${anio}`;
}

/** Texto legible de una cita en hora de Venezuela (fecha en dd/mm/yyyy). */
export function fechaHoraCitaTexto(fechaHora) {
  return `${fechaVenezuelaLegible(fechaHora)} a las ${horaVenezuela(fechaHora)}`;
}

/** Crea una notificación in-app para un usuario (si existe). */
export async function notificar(
  usuarioId,
  { tipo, titulo, mensaje = null, data = {} }
) {
  if (!usuarioId) return null;
  return repo.notificaciones.crear({
    usuario_id: usuarioId,
    tipo,
    titulo,
    mensaje,
    data,
  });
}
