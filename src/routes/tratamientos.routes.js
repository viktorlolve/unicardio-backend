import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  activo,
  actualizar,
  crear,
  listar,
} from '../controllers/tratamientos.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/activo', checkRol('paciente'), activo);
router.get('/', listar);
router.post('/', checkRol('medico'), crear);
router.patch('/:id', checkRol('medico'), actualizar);

export default router;
