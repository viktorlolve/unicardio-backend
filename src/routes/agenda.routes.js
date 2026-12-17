import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  crearBloqueo,
  eliminarBloqueo,
  guardarDisponibilidad,
  listarBloqueos,
  obtenerDisponibilidad,
  regenerarDisponibilidad,
} from '../controllers/agenda.controller.js';

const rolesAgenda = checkRol('medico', 'staff');

export const disponibilidadRouter = Router();
disponibilidadRouter.use(verifyJWT, rolesAgenda);
disponibilidadRouter.get('/', obtenerDisponibilidad);
disponibilidadRouter.put('/', guardarDisponibilidad);
disponibilidadRouter.post('/regenerar', regenerarDisponibilidad);

export const agendaBloqueosRouter = Router();
agendaBloqueosRouter.use(verifyJWT, rolesAgenda);
agendaBloqueosRouter.get('/', listarBloqueos);
agendaBloqueosRouter.post('/', crearBloqueo);
agendaBloqueosRouter.delete('/:id', eliminarBloqueo);
