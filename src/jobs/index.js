import cron from 'node-cron';
import { env } from '../config/env.js';
import { repo } from '../repositories/index.js';
import { ahoraISO, sumarHoras } from '../utils/fechas.js';

/** Libera bloques apartados cuyo hold venció. */
export async function liberarHolds() {
  const liberadas = await repo.citas.liberarHoldsVencidos();
  if (liberadas > 0) {
    console.log(`[jobs] ${liberadas} bloque(s) liberados por hold vencido.`);
  }
  return liberadas;
}

/** Marca recordatorio para citas confirmadas dentro de las próximas 48 h. */
export async function marcarRecordatorios() {
  const ahora = ahoraISO();
  const limite = sumarHoras(ahora, 48);
  const marcadas = await repo.citas.marcarRecordatorios(ahora, limite);
  if (marcadas > 0) {
    console.log(`[jobs] ${marcadas} recordatorio(s) marcados (envío push/email: Fase 1).`);
  }
  return marcadas;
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
  console.log('[jobs] Cron activo: expiración de holds y recordatorios.');
}
