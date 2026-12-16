import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  cargarResultados,
  catalogo,
  crearExamen,
  detalleExamen,
  listarExamenes,
} from '../controllers/laboratorio.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/catalogo', checkRol('medico', 'staff'), catalogo);
router.get('/examenes', listarExamenes);
router.get('/examenes/:id', detalleExamen);
router.post('/examenes', checkRol('medico', 'staff'), crearExamen);
router.post(
  '/examenes/:id/resultados',
  checkRol('medico', 'staff'),
  cargarResultados
);

export default router;
