import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  actualizar,
  crear,
  descargarPdf,
  listar,
  ultimo,
} from '../controllers/estudios.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/', listar);
router.get('/ultimo', checkRol('medico', 'staff'), ultimo);
router.get('/:id/pdf', descargarPdf);
router.post('/', checkRol('medico', 'staff'), crear);
router.patch('/:id', checkRol('medico', 'staff'), actualizar);

export default router;
