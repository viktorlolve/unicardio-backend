import 'dotenv/config';

const aBooleano = (valor, porDefecto = false) => {
  if (valor === undefined || valor === '') return porDefecto;
  return ['1', 'true', 'yes', 'si'].includes(String(valor).toLowerCase());
};

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  jwtSecret: process.env.JWT_SECRET || 'unicardioha-dev-secret-cambiar-en-produccion',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  databaseUrl: process.env.DATABASE_URL || null,
  supabaseUrl: process.env.SUPABASE_URL || null,
  supabaseServiceKey: process.env.SUPABASE_SERVICE_KEY || null,
  supabaseBucket: process.env.SUPABASE_BUCKET || null,
  demoMode: !process.env.DATABASE_URL,
  enableJobs: aBooleano(process.env.ENABLE_JOBS, true),
  holdMinutos: Number(process.env.HOLD_MINUTOS || 30),
  timezone: 'America/Caracas',
};

if (env.demoMode) {
  console.warn(
    '[UnicardioHA] Modo DEMO en memoria activo. Los datos se reinician al reiniciar el servidor.\n' +
      '             Configure DATABASE_URL y conecte Supabase antes de usar en producción.'
  );
}

if (env.nodeEnv === 'production' && env.jwtSecret.includes('dev-secret')) {
  throw new Error('JWT_SECRET debe configurarse en producción.');
}
