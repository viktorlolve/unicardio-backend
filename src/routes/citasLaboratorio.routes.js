import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  actualizarEstado,
  crear,
  disponibilidad,
  guardarConfiguracion,
  listarPorFecha,
  mias,
  obtenerConfiguracion,
} from '../controllers/citasLaboratorio.controller.js';

const router = Router();

// Disponibilidad: [paciente, público] — también la consume la landing.
router.get('/disponibilidad', disponibilidad);

router.use(verifyJWT);

router.post('/', checkRol('paciente'), crear);
router.get('/mias', checkRol('paciente'), mias);
router.get('/configuracion', checkRol('medico', 'staff'), obtenerConfiguracion);
router.put('/configuracion', checkRol('medico', 'staff'), guardarConfiguracion);
router.get('/', checkRol('medico', 'staff'), listarPorFecha);
router.patch('/:id/estado', checkRol('staff'), actualizarEstado);

export default router;
