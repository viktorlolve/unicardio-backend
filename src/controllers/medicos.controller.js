import { repo } from '../repositories/index.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { medicoResumen } from '../utils/serializar.js';

export const listar = asyncHandler(async (req, res) => {
  const items = await repo.medicos.listar();
  const datos = items.map(({ medico, pacientes, sede }) => ({
    ...medicoResumen(medico),
    pacientes,
    sede,
  }));

  res.json({ datos });
});
