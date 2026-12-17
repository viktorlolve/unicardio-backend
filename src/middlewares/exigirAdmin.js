import { ErrorApp } from '../utils/ErrorApp.js';

/** Restringe una ruta a usuarios con el flag `es_admin` (debe ir tras verifyJWT). */
export const exigirAdmin = (req, res, next) => {
  if (!req.usuario) return next(new ErrorApp(401, 'No autenticado.'));
  if (req.usuario.es_admin !== true) {
    return next(
      new ErrorApp(403, 'Solo un administrador puede realizar esta acción.')
    );
  }
  return next();
};
