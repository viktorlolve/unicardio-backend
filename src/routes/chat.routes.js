import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  crear,
  enviar,
  mensajes,
  mias,
} from '../controllers/chat.controller.js';

const router = Router();
router.use(verifyJWT, checkRol('medico', 'paciente'));

router.get('/mias', mias);
router.post('/', crear);
router.get('/:id/mensajes', mensajes);
router.post('/:id/mensajes', enviar);

export default router;
