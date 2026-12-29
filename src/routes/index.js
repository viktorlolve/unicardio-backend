import { Router } from 'express';
import authRoutes from './auth.routes.js';
import pacientesRoutes from './pacientes.routes.js';
import citasRoutes from './citas.routes.js';
import documentosRoutes from './documentos.routes.js';
import tratamientosRoutes from './tratamientos.routes.js';
import chatRoutes from './chat.routes.js';
import laboratorioRoutes from './laboratorio.routes.js';
import tiposEstudioRoutes from './tiposEstudio.routes.js';
import estudiosRoutes from './estudios.routes.js';
import dashboardRoutes from './dashboard.routes.js';
import publicoRoutes from './publico.routes.js';
import citasLaboratorioRoutes from './citasLaboratorio.routes.js';
import usuariosRoutes from './usuarios.routes.js';
import notificacionesRoutes from './notificaciones.routes.js';
import composicionCorporalRoutes from './composicionCorporal.routes.js';
import {
  agendaBloqueosRouter,
  agendaRouter,
  disponibilidadRouter,
} from './agenda.routes.js';
import { listar as listarMedicos } from '../controllers/medicos.controller.js';
import { verifyJWT } from '../middlewares/verifyJWT.js';

const router = Router();

router.use('/auth', authRoutes);
router.use('/publico', publicoRoutes);
router.use('/pacientes', pacientesRoutes);
router.use('/citas', citasRoutes);
router.use('/citas-laboratorio', citasLaboratorioRoutes);
router.use('/documentos', documentosRoutes);
router.use('/tratamientos', tratamientosRoutes);
router.use('/conversaciones', chatRoutes);
router.use('/laboratorio', laboratorioRoutes);
router.use('/tipos-estudio', tiposEstudioRoutes);
router.use('/estudios', estudiosRoutes);
router.use('/composicion-corporal', composicionCorporalRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/usuarios', usuariosRoutes);
router.use('/notificaciones', notificacionesRoutes);
router.use('/agenda', agendaRouter);
router.use('/disponibilidad', disponibilidadRouter);
router.use('/agenda-bloqueos', agendaBloqueosRouter);
router.get('/medicos', verifyJWT, listarMedicos);

export default router;
