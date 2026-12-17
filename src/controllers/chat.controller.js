import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { medicoDe, pacienteDe, puedeVerPaciente } from '../utils/acceso.js';
import { conversacionResumen, mensajeResumen } from '../utils/serializar.js';
import { notificar } from '../utils/notificaciones.js';

const crearSchema = z.object({
  paciente_id: z.string().uuid('Paciente inválido.').optional(),
});

const mensajeSchema = z.object({
  contenido: z
    .string()
    .trim()
    .min(1, 'El mensaje no puede estar vacío.')
    .max(2000, 'El mensaje es demasiado largo.'),
});

async function conversacionDelUsuario(usuario, id) {
  const conversacion = await repo.conversaciones.buscarPorId(id, usuario.id);
  if (!conversacion) throw new ErrorApp(404, 'Conversación no encontrada.');

  if (usuario.rol === 'medico') {
    const medico = medicoDe(usuario);
    if (medico && conversacion.medico_id === medico.id) return conversacion;
  }
  if (usuario.rol === 'paciente') {
    const paciente = pacienteDe(usuario);
    if (paciente && conversacion.paciente_id === paciente.id) return conversacion;
  }
  throw new ErrorApp(403, 'No tiene acceso a esta conversación.');
}

export const mias = asyncHandler(async (req, res) => {
  if (req.usuario.rol === 'staff') {
    return res.json({ datos: [] });
  }

  const conversaciones = await repo.conversaciones.listarParaUsuario(req.usuario);
  res.json({
    datos: conversaciones.map((c) => conversacionResumen(c)),
  });
});

export const crear = asyncHandler(async (req, res) => {
  const body = crearSchema.parse(req.body ?? {});
  let paciente;
  let medico;

  if (req.usuario.rol === 'paciente') {
    paciente = pacienteDe(req.usuario);
    if (!paciente) throw new ErrorApp(404, 'Perfil de paciente no encontrado.');
    if (paciente.medico_tratante_id) {
      medico = await repo.medicos.buscarPorId(paciente.medico_tratante_id);
    }
  } else if (req.usuario.rol === 'medico') {
    medico = medicoDe(req.usuario);
    if (!body.paciente_id) {
      throw new ErrorApp(400, 'Debe indicar un paciente válido.');
    }
    paciente = await repo.pacientes.buscarPorId(body.paciente_id);
    if (!paciente) throw new ErrorApp(400, 'Debe indicar un paciente válido.');
    if (!puedeVerPaciente(req.usuario, paciente)) {
      throw new ErrorApp(403, 'No tiene permiso para conversar con este paciente.');
    }
  } else {
    throw new ErrorApp(403, 'El personal administrativo no participa en el chat clínico.');
  }

  if (!medico) throw new ErrorApp(400, 'El paciente no tiene médico tratante asignado.');

  const existente = await repo.conversaciones.buscarPorPar(
    paciente.id,
    medico.id,
    req.usuario.id
  );
  if (existente) {
    return res.json({ datos: conversacionResumen(existente) });
  }

  const conversacion = await repo.conversaciones.crear(
    { paciente_id: paciente.id, medico_id: medico.id },
    req.usuario.id
  );

  res.status(201).json({ datos: conversacionResumen(conversacion) });
});

export const mensajes = asyncHandler(async (req, res) => {
  const conversacion = await conversacionDelUsuario(req.usuario, req.params.id);
  await repo.mensajes.marcarLeidos(conversacion.id, req.usuario.id);
  const lista = await repo.mensajes.listar(conversacion.id);

  res.json({
    datos: {
      conversacion: conversacionResumen(conversacion),
      mensajes: lista.map((mensaje) => mensajeResumen(mensaje)),
    },
  });
});

export const enviar = asyncHandler(async (req, res) => {
  const conversacion = await conversacionDelUsuario(req.usuario, req.params.id);
  const { contenido } = mensajeSchema.parse(req.body);

  const mensaje = await repo.mensajes.crear({
    conversacion_id: conversacion.id,
    autor_id: req.usuario.id,
    autor_rol: req.usuario.rol,
    contenido,
  });

  const esPacienteAutor = req.usuario.rol === 'paciente';
  let destinatarioId = null;
  let ruta = '/paciente/chat';
  if (esPacienteAutor) {
    destinatarioId =
      conversacion.medico?.user_id ??
      (await repo.medicos.buscarPorId(conversacion.medico_id))?.user_id ??
      null;
    ruta = `/medico/chat/${conversacion.id}`;
  } else {
    destinatarioId =
      conversacion.paciente?.user_id ??
      (await repo.pacientes.buscarPorId(conversacion.paciente_id))?.user_id ??
      null;
    ruta = '/paciente/chat';
  }

  if (destinatarioId && destinatarioId !== req.usuario.id) {
    const vistaPrevia =
      contenido.length > 120 ? `${contenido.slice(0, 117)}...` : contenido;
    await notificar(destinatarioId, {
      tipo: 'mensaje_chat',
      titulo: 'Nuevo mensaje de chat',
      mensaje: vistaPrevia,
      data: { conversacion_id: conversacion.id, ruta },
    });
  }

  res.status(201).json({ datos: mensajeResumen(mensaje) });
});
