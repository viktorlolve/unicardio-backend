import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { notificacionResumen } from '../utils/serializar.js';

export const listar = asyncHandler(async (req, res) => {
  const limite = Math.min(Math.max(Number(req.query.limite) || 100, 1), 200);
  const notificaciones = await repo.notificaciones.listarParaUsuario(
    req.usuario.id,
    { limite }
  );
  res.json({ datos: notificaciones.map(notificacionResumen) });
});

export const contador = asyncHandler(async (req, res) => {
  const noLeidas = await repo.notificaciones.contarNoLeidas(req.usuario.id);
  res.json({ datos: { no_leidas: noLeidas } });
});

export const marcarLeida = asyncHandler(async (req, res) => {
  const notificacion = await repo.notificaciones.marcarLeida(
    req.params.id,
    req.usuario.id
  );
  if (!notificacion) {
    throw new ErrorApp(404, 'Notificación no encontrada.');
  }
  res.json({ datos: notificacionResumen(notificacion) });
});

export const marcarTodasLeidas = asyncHandler(async (req, res) => {
  const marcadas = await repo.notificaciones.marcarTodasLeidas(req.usuario.id);
  res.json({ datos: { marcadas } });
});
