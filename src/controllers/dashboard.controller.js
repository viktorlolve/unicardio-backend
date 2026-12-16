import { repo } from '../repositories/index.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { medicoDe, pacientesVisibles } from '../utils/acceso.js';
import {
  citaResumen,
  examenResumen,
  pacienteResumen,
} from '../utils/serializar.js';
import { fechaVenezuela, mismoDiaVenezuela } from '../utils/fechas.js';

export const resumen = asyncHandler(async (req, res) => {
  const visibles = await pacientesVisibles(req.usuario);
  const idsPacientes = visibles.map((p) => p.id);
  const medico = medicoDe(req.usuario);
  const hoy = fechaVenezuela();
  const ahora = Date.now();

  let citas = [];
  if (req.usuario.rol === 'medico') {
    if (medico) {
      citas = await repo.citas.listar({
        medicoId: medico.id,
        soloReservadas: true,
      });
    }
  } else {
    citas = await repo.citas.listar({ soloReservadas: true });
  }

  const agendaHoy = citas
    .filter((c) => mismoDiaVenezuela(c.fecha_hora, hoy))
    .sort((a, b) => new Date(a.fecha_hora) - new Date(b.fecha_hora));

  const proximasCitas = citas
    .filter(
      (c) =>
        new Date(c.fecha_hora).getTime() >= ahora &&
        ['apartada', 'confirmada', 'recordatorio_enviado'].includes(c.estado)
    )
    .sort((a, b) => new Date(a.fecha_hora) - new Date(b.fecha_hora))
    .slice(0, 6);

  let examenesPendientesList = [];
  if (idsPacientes.length) {
    examenesPendientesList = (
      await repo.laboratorio.listarEstudios({
        pacienteIds: idsPacientes,
        estado: 'pendiente',
      })
    ).slice(0, 6);
  }

  let mensajesSinLeer = 0;
  if (medico) {
    mensajesSinLeer = await repo.mensajes.contarNoLeidosParaMedico(
      medico.id,
      req.usuario.id
    );
  }

  const pacientesRecientes = visibles
    .slice()
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
    .slice(0, 5)
    .map((paciente) => pacienteResumen(paciente));

  res.json({
    datos: {
      kpis: {
        citasHoy: agendaHoy.length,
        citasPorConfirmar: citas.filter((c) => c.estado === 'apartada').length,
        pacientes: visibles.length,
        examenesPendientes: examenesPendientesList.length,
        mensajesSinLeer,
      },
      agendaHoy: agendaHoy.map((cita) => citaResumen(cita)),
      proximasCitas: proximasCitas.map((cita) => citaResumen(cita)),
      examenesPendientes: examenesPendientesList.map((examen) =>
        examenResumen(examen)
      ),
      pacientesRecientes,
    },
  });
});
