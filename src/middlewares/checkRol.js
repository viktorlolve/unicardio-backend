import { ErrorApp } from '../utils/ErrorApp.js';

/** Restringe una ruta a los roles indicados. Debe usarse después de verifyJWT. */
export const checkRol =
  (...roles) =>
  (req, res, next) => {
    if (!req.usuario) return next(new ErrorApp(401, 'No autenticado.'));
    if (!roles.includes(req.usuario.rol)) {
      return next(new ErrorApp(403, 'No tiene permisos para realizar esta acción.'));
    }
    return next();
  };
