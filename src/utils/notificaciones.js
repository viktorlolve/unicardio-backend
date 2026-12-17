import { repo } from '../repositories/index.js';
import { fechaVenezuela, horaVenezuela } from './fechas.js';

/** Texto legible de una cita en hora de Venezuela. */
export function fechaHoraCitaTexto(fechaHora) {
  return `${fechaVenezuela(fechaHora)} a las ${horaVenezuela(fechaHora)}`;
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
