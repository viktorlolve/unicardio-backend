import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { exigirAdmin } from '../middlewares/exigirAdmin.js';
import {
  actualizarActivo,
  actualizarPush,
  crearMedico,
  crearStaff,
  listar,
  revocarSesion,
} from '../controllers/usuarios.controller.js';

const router = Router();
router.use(verifyJWT);

// Cualquier usuario autenticado puede actualizar su propia preferencia push.
router.patch('/mi-cuenta/notificaciones-push', actualizarPush);

// Gestión de usuarios: solo administradores (flag es_admin en base de datos).
router.use(exigirAdmin);
router.get('/', listar);
router.post('/medico', crearMedico);
router.post('/staff', crearStaff);
router.patch('/:id/activo', actualizarActivo);
router.post('/:id/revocar-sesion', revocarSesion);

export default router;
