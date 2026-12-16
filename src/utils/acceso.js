import { repo } from '../repositories/index.js';
import { ErrorApp } from './ErrorApp.js';

export const medicoDe = (usuario) => usuario?.medico ?? null;
export const pacienteDe = (usuario) => usuario?.paciente ?? null;

/**
 * Regla de visibilidad del historial clínico (siempre en backend).
 */
export function puedeVerPaciente(usuario, paciente) {
  if (!usuario || !paciente) return false;
  if (usuario.rol === 'staff') return true;
  if (usuario.rol === 'paciente') return paciente.user_id === usuario.id;
  if (usuario.rol !== 'medico') return false;

  const medico = medicoDe(usuario);
  if (!medico) return false;
  return (
    paciente.medico_tratante_id === medico.id ||
    paciente.compartir_con_otros_medicos === true
  );
}

export function exigirPacienteVisible(usuario, paciente) {
  if (!paciente) throw new ErrorApp(404, 'Paciente no encontrado.');
  if (!puedeVerPaciente(usuario, paciente)) {
    throw new ErrorApp(403, 'No tiene permiso para acceder al historial de este paciente.');
  }
  return paciente;
}

export function esMedicoTratante(usuario, paciente) {
  if (!usuario || usuario.rol !== 'medico' || !paciente) return false;
  const medico = medicoDe(usuario);
  return Boolean(medico) && paciente.medico_tratante_id === medico.id;
}

export function exigirMedicoTratante(usuario, paciente) {
  if (!esMedicoTratante(usuario, paciente)) {
    throw new ErrorApp(403, 'Solo el médico tratante puede realizar esta acción.');
  }
}

/** Pacientes visibles para el usuario autenticado. */
export async function pacientesVisibles(usuario) {
  return repo.pacientes.visiblesPara(usuario);
}
