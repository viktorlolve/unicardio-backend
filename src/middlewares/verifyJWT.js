import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';

export async function verifyJWT(req, res, next) {
  const encabezado = req.headers.authorization || '';
  if (!encabezado.startsWith('Bearer ')) {
    return next(new ErrorApp(401, 'Token de acceso requerido.'));
  }

  const token = encabezado.slice(7).trim();
  if (!token) return next(new ErrorApp(401, 'Token de acceso requerido.'));

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    return next(new ErrorApp(401, 'Token inválido o vencido.'));
  }

  try {
    const usuario = await repo.auth.buscarUsuarioPorId(payload.sub);

    if (!usuario) {
      return next(new ErrorApp(401, 'Sesión no válida.'));
    }
    if (usuario.activo === false) {
      return next(new ErrorApp(401, 'La cuenta está desactivada.'));
    }
    if (usuario.token_version !== payload.token_version) {
      return next(new ErrorApp(401, 'La sesión fue revocada. Inicie sesión nuevamente.'));
    }

    req.usuario = usuario;
    return next();
  } catch (error) {
    return next(error);
  }
}
