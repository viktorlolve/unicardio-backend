import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { ErrorApp } from '../utils/ErrorApp.js';

export function notFound(req, res, next) {
  next(new ErrorApp(404, `Ruta no encontrada: ${req.method} ${req.originalUrl}`));
}

/** Traduce errores conocidos de PostgreSQL a respuestas HTTP claras. */
function traducirErrorPostgres(err) {
  if (!err || !err.code) return null;
  if (err.code === '23505') {
    if (err.constraint === 'usuarios_email_key') {
      return new ErrorApp(409, 'Ya existe un usuario con ese correo.');
    }
    if (err.constraint === 'uq_medico_fecha_hora') {
      return new ErrorApp(409, 'Ya existe una cita en ese horario para el médico.');
    }
    return new ErrorApp(409, 'Ya existe un registro con esos datos.');
  }
  if (err.code === '23503') {
    return new ErrorApp(400, 'La referencia indicada no existe.');
  }
  if (err.code === '23514') {
    return new ErrorApp(400, 'Valor no permitido para uno de los campos.');
  }
  if (err.code === '22P02') {
    return new ErrorApp(400, 'Identificador o valor con formato inválido.');
  }
  return null;
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Datos inválidos.',
      detalles: err.issues.map((issue) => ({
        campo: issue.path.join('.'),
        mensaje: issue.message,
      })),
    });
  }

  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'El cuerpo de la solicitud no es JSON válido.' });
  }

  const traducido = traducirErrorPostgres(err);
  if (traducido) {
    return res.status(traducido.status).json({ error: traducido.message });
  }

  const status = err.status || 500;
  const esErrorApp = err instanceof ErrorApp;
  if (status >= 500 && (!esErrorApp || status === 500)) {
    console.error('[Error interno]', err);
  }

  const respuesta = {
    error:
      status >= 500 && env.nodeEnv === 'production' && !esErrorApp
        ? 'Error interno del servidor.'
        : err.message,
  };
  if (err.detalles) respuesta.detalles = err.detalles;
  return res.status(status).json(respuesta);
}
