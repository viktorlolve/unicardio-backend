import { env } from '../config/env.js';
import { demoRepo } from './demo.js';

/**
 * Repositorio activo según la configuración:
 *  - Sin DATABASE_URL → modo demo en memoria.
 *  - Con DATABASE_URL → PostgreSQL (Supabase).
 */
export const repo = env.demoMode
  ? demoRepo
  : (await import('./postgres.js')).postgresRepo;

export const esDemo = env.demoMode;
