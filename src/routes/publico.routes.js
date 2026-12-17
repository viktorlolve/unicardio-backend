import { Router } from 'express';
import {
  disponibilidadLaboratorioPublica,
  preciosPublicos,
} from '../controllers/publico.controller.js';

const router = Router();

// Rutas públicas (sin JWT): las consume la landing sin iniciar sesión.
router.get('/precios', preciosPublicos);
router.get('/disponibilidad-laboratorio', disponibilidadLaboratorioPublica);

export default router;
