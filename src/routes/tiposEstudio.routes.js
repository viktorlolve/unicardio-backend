import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  actualizar,
  crear,
  listar,
} from '../controllers/tiposEstudio.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/', checkRol('medico', 'staff'), listar);
router.post('/', checkRol('medico', 'staff'), crear);
router.patch('/:id', checkRol('medico', 'staff'), actualizar);

export default router;
