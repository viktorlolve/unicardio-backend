import { repo } from '../repositories/index.js';
import {
  ahoraISO,
  fechaVenezuela,
  isoDesdeVenezuela,
  minutosAHora,
  minutosDesdeMedianoche,
  sumarDiasFecha,
} from '../utils/fechas.js';

/** Días hacia adelante que cubre la generación de cupos. */
export const DIAS_GENERACION = 60;

/**
 * Genera cupos `disponible` para un médico según su plantilla semanal,
 * saltando fechas bloqueadas y sin tocar citas ya reservadas.
 */
export async function generarCuposMedico(
  medicoId,
  { dias = DIAS_GENERACION, desdeHoy = fechaVenezuela() } = {}
) {
  const plantilla = await repo.disponibilidad.listarPlantilla(medicoId);
  if (!plantilla.length) return { creados: 0 };

  const sedePorDefecto =
    plantilla[0]?.sede_id ?? (await repo.medicos.sedePrincipal(medicoId));
  if (!sedePorDefecto) return { creados: 0 };

  const bloqueos = await repo.agendaBloqueos.listar({ medicoId });
  const ahoraMs = Date.now();
  let creados = 0;

  for (let i = 0; i < dias; i += 1) {
    const ymd = sumarDiasFecha(desdeHoy, i);
    const diaSemana = new Date(`${ymd}T12:00:00Z`).getUTCDay();
    if (diaSemana === 4) continue; // jueves: no hay consulta médica programada
    const bloqueado = bloqueos.some(
      (bloqueo) => bloqueo.fecha_inicio <= ymd && ymd <= bloqueo.fecha_fin
    );
    if (bloqueado) continue;

    const tramos = plantilla.filter(
      (fila) =>
        fila.dia_semana === diaSemana || fila.fecha_especifica === ymd
    );

    for (const tramo of tramos) {
      const inicio = minutosDesdeMedianoche(tramo.hora_inicio);
      const fin = minutosDesdeMedianoche(tramo.hora_fin);
      const duracion = Number(tramo.duracion_slot_minutos) || 30;
      if (duracion <= 0) continue;

      for (let minuto = inicio; minuto + duracion <= fin; minuto += duracion) {
        const fechaHora = isoDesdeVenezuela(ymd, minutosAHora(minuto));
        if (new Date(fechaHora).getTime() <= ahoraMs) continue;

        const cita = await repo.citas.crearSiNoExiste({
          medico_id: medicoId,
          sede_id: tramo.sede_id ?? sedePorDefecto,
          fecha_hora: fechaHora,
          duracion_minutos: duracion,
          estado: 'disponible',
          creado_por: null,
        });
        if (cita) creados += 1;
      }
    }
  }

  return { creados };
}

/**
 * "Regenerar cupos futuros": elimina solo cupos `disponible` desde ahora en
 * adelante (nunca reservados) y vuelve a generar según la plantilla vigente.
 */
export async function regenerarCuposMedico(medicoId) {
  const eliminados = await repo.citas.eliminarDisponiblesFuturos(
    medicoId,
    ahoraISO()
  );
  const { creados } = await generarCuposMedico(medicoId);
  return { eliminados, creados };
}

/** Genera cupos para todos los médicos (job nocturno). */
export async function generarCuposTodos() {
  const medicos = await repo.medicos.listar();
  let creados = 0;
  for (const item of medicos) {
    const medicoId = item.medico?.id ?? item.id;
    if (!medicoId) continue;
    const resultado = await generarCuposMedico(medicoId);
    creados += resultado.creados;
  }
  return { creados };
}
