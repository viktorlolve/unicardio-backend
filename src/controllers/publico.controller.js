import { repo } from '../repositories/index.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { disponibilidadLaboratorioDelMes } from '../services/laboratorio.js';

/**
 * Precios públicos para la landing (sin autenticación).
 * Nunca expone definicion_campos ni datos internos: solo nombre, categoría y precio.
 */
export const preciosPublicos = asyncHandler(async (req, res) => {
  const tipos = await repo.laboratorio.listarTipos({ incluirInactivos: false });
  const datos = tipos
    .filter((tipo) => tipo.activo !== false && tipo.mostrar_publico !== false)
    .map((tipo) => ({
      nombre: tipo.nombre,
      categoria: tipo.categoria,
      precio: tipo.precio ?? null,
    }));

  res.json({ datos });
});

/**
 * Días del mes con cupos restantes de laboratorio (sin datos de pacientes).
 */
export const disponibilidadLaboratorioPublica = asyncHandler(async (req, res) => {
  const datos = await disponibilidadLaboratorioDelMes(req.query.mes);
  res.json({ datos });
});
