import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import { crear, estadoStorage, listar, urlCarga } from '../controllers/documentos.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/estado-storage', estadoStorage);
router.get('/', listar);
router.post('/url-carga', checkRol('medico'), urlCarga);
router.post('/', checkRol('medico'), crear);

export default router;
