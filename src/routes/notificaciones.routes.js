import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import {
  contador,
  listar,
  marcarLeida,
  marcarTodasLeidas,
} from '../controllers/notificaciones.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/', listar);
router.get('/no-leidas/contador', contador);
router.patch('/leer-todas', marcarTodasLeidas);
router.patch('/:id/leida', marcarLeida);

export default router;
