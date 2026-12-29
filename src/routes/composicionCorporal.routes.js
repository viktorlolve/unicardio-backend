import express, { Router } from 'express';
import { verifyJWT } from '../middlewares/verifyJWT.js';
import { checkRol } from '../middlewares/checkRol.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import {
  actualizar,
  crear,
  descargarPdf,
  eliminar,
  importarPdf,
  listar,
} from '../controllers/composicionCorporal.controller.js';

const router = Router();
router.use(verifyJWT);

const recibirPdf = express.raw({
  type: ['application/pdf', 'application/octet-stream'],
  limit: '10mb',
});

/** Lee el cuerpo binario del PDF y traduce los errores del lector de cuerpo. */
function leerPdfBinario(req, res, next) {
  recibirPdf(req, res, (err) => {
    if (!err) return next();
    if (err.type === 'entity.too.large') {
      return next(new ErrorApp(413, 'El archivo PDF no debe superar 10 MB.'));
    }
    return next(new ErrorApp(400, 'No se pudo leer el archivo PDF enviado.'));
  });
}

router.get('/', listar);
router.get('/:id/pdf', descargarPdf);
router.post(
  '/importar-pdf',
  checkRol('medico', 'staff'),
  leerPdfBinario,
  importarPdf
);
router.post('/', checkRol('medico', 'staff'), crear);
router.patch('/:id', checkRol('medico', 'staff'), actualizar);
router.delete('/:id', checkRol('medico', 'staff'), eliminar);

export default router;
