import { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import {
  activarCuenta,
  login,
  me,
  register,
  registroPaciente,
} from '../controllers/auth.controller.js';

const router = Router();

router.post('/login', login);
router.post('/activar-cuenta', activarCuenta);
router.post('/registro-paciente', registroPaciente);
router.get('/me', verifyJWT, me);
router.post('/register', verifyJWT, checkRol('medico', 'staff'), register);

export default router;
