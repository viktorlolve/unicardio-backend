import pg from 'pg';
import { env } from './env.js';

let pool = null;

/**
 * Pool de PostgreSQL (Supabase). La conexión solo se crea cuando el backend
 * corre en modo PostgreSQL (DATABASE_URL configurada).
 */
export function getPool() {
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL no está configurada.');
  }
  if (!pool) {
    const url = new URL(env.databaseUrl);
    const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    pool = new pg.Pool({
      connectionString: env.databaseUrl,
      ssl: local ? false : { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
    });
    pool.on('error', (err) => {
      console.error('[db] Error inesperado en el pool de PostgreSQL:', err.message);
    });
  }
  return pool;
}

export function query(texto, parametros = []) {
  return getPool().query(texto, parametros);
}

export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function cerrarPool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
