import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  agenda,
  apartar,
  cancelar,
  completar,
  confirmar,
  disponibles,
  hoy,
  mias,
  noAsistio,
  reagendar,
} from '../controllers/citas.controller.js';

const router = Router();
router.use(verifyJWT);

router.get('/disponibles', disponibles);
router.get('/mias', checkRol('paciente'), mias);
router.get('/hoy', checkRol('medico', 'staff'), hoy);
router.get('/agenda', checkRol('medico', 'staff'), agenda);

router.post('/:id/apartar', checkRol('paciente'), apartar);
router.post('/:id/confirmar', checkRol('medico', 'staff'), confirmar);
router.post('/:id/cancelar', checkRol('paciente', 'medico', 'staff'), cancelar);
router.post('/:id/completar', checkRol('medico', 'staff'), completar);
router.post('/:id/no-asistio', checkRol('medico', 'staff'), noAsistio);
router.post('/:id/reagendar', checkRol('medico', 'staff'), reagendar);

export default router;
