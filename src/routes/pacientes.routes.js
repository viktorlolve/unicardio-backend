import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  actualizar,
  compartirHistorial,
  crear,
  detalle,
  guardarHistoriaClinica,
  historial,
  listar,
  miPerfil,
  obtenerHistoriaClinica,
  preRegistro,
} from '../controllers/pacientes.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/mi-perfil', checkRol('paciente'), miPerfil);
router.get('/', checkRol('medico', 'staff'), listar);
router.post('/pre-registro', checkRol('medico', 'staff'), preRegistro);
router.post('/', checkRol('medico', 'staff'), crear);
router.get('/:id/historial', checkRol('medico'), historial);
router.get(
  '/:id/historia-clinica-base',
  checkRol('medico'),
  obtenerHistoriaClinica
);
router.patch(
  '/:id/historia-clinica-base',
  checkRol('medico'),
  guardarHistoriaClinica
);
router.get('/:id', checkRol('medico', 'staff', 'paciente'), detalle);
router.patch('/:id', checkRol('medico', 'staff'), actualizar);
router.patch('/:id/compartir-historial', checkRol('medico'), compartirHistorial);

export default router;
