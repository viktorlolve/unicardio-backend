import cron from 'node-cron';
import { env } from '../config/env.js';
import { repo } from '../repositories/index.js';
import {
  ahoraISO,
  fechaVenezuela,
  horaVenezuela,
  isoDesdeVenezuela,
  sumarDiasFecha,
  sumarHoras,
} from '../utils/fechas.js';
import { fechaHoraCitaTexto, notificar } from '../utils/notificaciones.js';
import { generarCuposTodos } from '../services/agenda.js';

/** Libera bloques apartados cuyo hold venció. */
export async function liberarHolds() {
  const liberadas = await repo.citas.liberarHoldsVencidos();
  if (liberadas > 0) {
    console.log(`[jobs] ${liberadas} bloque(s) liberados por hold vencido.`);
  }
  return liberadas;
}

function usuarioPacienteDeCita(cita) {
  return cita.paciente?.user_id ?? cita.paciente?.usuario?.id ?? null;
}

async function crearNotificacionRecordatorio(cita, recordatorio) {
  const usuarioId = usuarioPacienteDeCita(cita);
  if (!usuarioId) return false;
  const existe = await repo.notificaciones.existeParaCita(
    usuarioId,
    'recordatorio_cita',
    cita.id,
    recordatorio
  );
  if (existe) return false;

  const esMismoDia = recordatorio === 'mismo_dia';
  await notificar(usuarioId, {
    tipo: 'recordatorio_cita',
    titulo: esMismoDia ? 'Tienes una cita hoy' : 'Recordatorio de cita',
    mensaje: esMismoDia
      ? `Hoy tienes tu cita a las ${horaVenezuela(cita.fecha_hora)}.`
      : `Tienes una cita el ${fechaHoraCitaTexto(cita.fecha_hora)}.`,
    data: {
      cita_id: cita.id,
      recordatorio,
      ruta: '/paciente/citas',
    },
  });
  return true;
}

/**
 * Marca recordatorio para citas confirmadas dentro de las próximas 48 h y crea
 * la notificación in-app (48 h). Además crea la notificación del mismo día.
 */
export async function marcarRecordatorios() {
  const ahora = ahoraISO();
  const limite = sumarHoras(ahora, 48);
  const marcadas = await repo.citas.marcarRecordatorios(ahora, limite);
  const citas = Array.isArray(marcadas) ? marcadas : [];
  if (citas.length > 0) {
    console.log(
      `[jobs] ${citas.length} recordatorio(s) marcados (envío push/email: Fase 1).`
    );
  }

  let notificadas = 0;
  for (const cita of citas) {
    if (await crearNotificacionRecordatorio(cita, '48h')) notificadas += 1;
  }

  // Recordatorio del mismo día: citas confirmadas que ocurren hoy (aún por venir).
  const hoy = fechaVenezuela(ahora);
  const inicioManana = isoDesdeVenezuela(sumarDiasFecha(hoy, 1), '00:00');
  const finHoy = new Date(new Date(inicioManana).getTime() - 1).toISOString();
  const citasHoy = await repo.citas.listar({
    estados: ['confirmada', 'recordatorio_enviado'],
    desde: ahora,
    hasta: finHoy,
    soloReservadas: true,
  });
  for (const cita of citasHoy) {
    if (await crearNotificacionRecordatorio(cita, 'mismo_dia')) notificadas += 1;
  }

  if (notificadas > 0) {
    console.log(`[jobs] ${notificadas} notificación(es) de recordatorio creadas.`);
  }
  return citas.length;
}

/** Genera cupos futuros para todos los médicos según su plantilla vigente. */
export async function generarCuposNocturno() {
  const { creados } = await generarCuposTodos();
  console.log(`[jobs] ${creados} cupo(s) generados en la corrida nocturna.`);
  return creados;
}

export function iniciarJobs() {
  cron.schedule(
    '* * * * *',
    () => {
      liberarHolds().catch((error) =>
        console.error('[jobs] Error liberando holds:', error.message)
      );
    },
    { timezone: env.timezone }
  );
  cron.schedule(
    '0 8 * * *',
    () => {
      marcarRecordatorios().catch((error) =>
        console.error('[jobs] Error marcando recordatorios:', error.message)
      );
    },
    { timezone: env.timezone }
  );
  cron.schedule(
    '30 2 * * *',
    () => {
      generarCuposNocturno().catch((error) =>
        console.error('[jobs] Error generando cupos:', error.message)
      );
    },
    { timezone: env.timezone }
  );
  console.log(
    '[jobs] Cron activo: expiración de holds, recordatorios y generación nocturna de cupos.'
  );
}
