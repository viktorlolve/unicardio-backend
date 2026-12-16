import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import rutas from './routes/index.js';
import { errorHandler, notFound } from './middlewares/errorHandler.js';

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(
  cors({
    origin: env.corsOrigin.split(',').map((origen) => origen.trim()),
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));
app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));

app.get('/health', (req, res) => {
  res.json({
    estado: 'ok',
    servicio: 'unicardioha-api',
    modo: env.demoMode ? 'demo' : 'postgres',
    hora: new Date().toISOString(),
  });
});

app.use('/api', rutas);

app.use(notFound);
app.use(errorHandler);

export default app;
