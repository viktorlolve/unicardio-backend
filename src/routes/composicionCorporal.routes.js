import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  actualizar,
  crear,
  descargarPdf,
  eliminar,
  listar,
} from '../controllers/composicionCorporal.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/', listar);
router.get('/:id/pdf', descargarPdf);
router.post('/', checkRol('medico', 'staff'), crear);
router.patch('/:id', checkRol('medico', 'staff'), actualizar);
router.delete('/:id', checkRol('medico', 'staff'), eliminar);

export default router;
