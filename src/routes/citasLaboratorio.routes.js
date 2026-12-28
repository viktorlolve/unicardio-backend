import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  actualizarEstado,
  cancelar,
  crear,
  crearBloqueo,
  disponibilidad,
  eliminarBloqueo,
  guardarConfiguracion,
  listarBloqueos,
  listarPorFecha,
  mias,
  obtenerConfiguracion,
  reagendar,
} from '../controllers/citasLaboratorio.controller.js';

const router = Router();

// Disponibilidad: [paciente, público] — también la consume la landing.
router.get('/disponibilidad', disponibilidad);

router.use(verifyJWT);

router.post('/', checkRol('paciente'), crear);
router.get('/mias', checkRol('paciente'), mias);
router.get('/configuracion', checkRol('medico', 'staff'), obtenerConfiguracion);
router.put('/configuracion', checkRol('medico', 'staff'), guardarConfiguracion);
router.get('/bloqueos', checkRol('medico', 'staff'), listarBloqueos);
router.post('/bloqueos', checkRol('medico', 'staff'), crearBloqueo);
router.delete('/bloqueos/:id', checkRol('medico', 'staff'), eliminarBloqueo);
router.get('/', checkRol('medico', 'staff'), listarPorFecha);
router.patch('/:id/estado', checkRol('staff'), actualizarEstado);
router.post('/:id/reagendar', checkRol('medico', 'staff'), reagendar);
router.post('/:id/cancelar', checkRol('medico', 'staff'), cancelar);

export default router;
