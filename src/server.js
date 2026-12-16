import app from './app.js';
import { cerrarPool, query } from './config/db.js';
import { env } from './config/env.js';
import { iniciarJobs } from './jobs/index.js';

const servidor = app.listen(env.port, () => {
  console.log(`\n  UnicardioHA API escuchando en http://localhost:${env.port}`);
  console.log(`  Modo: ${env.demoMode ? 'DEMO (memoria)' : 'PostgreSQL'}`);
  console.log(`  Health: http://localhost:${env.port}/health\n`);

  if (!env.demoMode) {
    query('select 1')
      .then(() => console.log('  [DB] Conexión PostgreSQL verificada.'))
      .catch((error) =>
        console.error('  [DB] No se pudo conectar a PostgreSQL:', error.message)
      );
  }
});

if (env.enableJobs) {
  iniciarJobs();
}

const cerrar = (senal) => {
  console.log(`\n[UnicardioHA] Cerrando por ${senal}...`);
  servidor.close(() => {
    cerrarPool()
      .catch(() => {})
      .finally(() => process.exit(0));
  });
};

process.on('SIGINT', () => cerrar('SIGINT'));
process.on('SIGTERM', () => cerrar('SIGTERM'));
