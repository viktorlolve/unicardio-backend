import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import { resumen } from '../controllers/dashboard.controller.js';
import { listar as listarMedicos } from '../controllers/medicos.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/resumen', checkRol('medico', 'staff'), resumen);
router.get('/medicos', listarMedicos);

export default router;
