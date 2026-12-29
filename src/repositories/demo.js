import { randomUUID } from 'node:crypto';
import { db } from '../data/store.js';
import { ahoraISO, fechaDiaSQL, fechaVenezuela, mismoDiaVenezuela } from '../utils/fechas.js';
import { normalizarCedula } from '../utils/cedula.js';
import { CAMPOS_COMPOSICION } from '../utils/composicionCorporal.js';

/**
 * Repositorio en memoria (modo demo). Expone el mismo contrato que el
 * repositorio PostgreSQL y devuelve las filas enriquecidas con sus relaciones
 * listas para los serializadores.
 */

const activo = (fila) => Boolean(fila) && !fila.eliminado_en;

const usuarioBasico = (usuarioId) => {
  const u = db.usuarios.find((item) => item.id === usuarioId);
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    cedula: u.cedula ?? null,
    nombre: u.nombre,
    telefono: u.telefono ?? null,
    rol: u.rol,
    tratamiento_honorifico: u.tratamiento_honorifico ?? null,
    genero: u.genero ?? null,
    direccion: u.direccion ?? null,
  };
};

const enrichMedico = (medico) => {
  if (!medico) return null;
  return { ...medico, usuario: usuarioBasico(medico.user_id) };
};

const enrichPaciente = (paciente) => {
  if (!paciente) return null;
  const medico = paciente.medico_tratante_id
    ? db.medicos.find((m) => m.id === paciente.medico_tratante_id)
    : null;
  return {
    ...paciente,
    fecha_nacimiento: fechaDiaSQL(paciente.fecha_nacimiento),
    sector_ocupacional: paciente.sector_ocupacional ?? null,
    alergias: Array.isArray(paciente.alergias) ? [...paciente.alergias] : [],
    cirugias: Array.isArray(paciente.cirugias) ? [...paciente.cirugias] : [],
    usuario: usuarioBasico(paciente.user_id),
    medico_tratante: enrichMedico(medico),
  };
};

const enrichCita = (cita) => {
  if (!cita) return null;
  const paciente = cita.paciente_id
    ? db.pacientes.find((p) => p.id === cita.paciente_id)
    : null;
  const medico = db.medicos.find((m) => m.id === cita.medico_id);
  const sede = db.sedes.find((s) => s.id === cita.sede_id) ?? null;
  return {
    ...cita,
    paciente: enrichPaciente(paciente),
    medico: enrichMedico(medico),
    sede,
  };
};

const enrichCitaLaboratorio = (cita) => {
  if (!cita) return null;
  const paciente = db.pacientes.find((p) => p.id === cita.paciente_id);
  return {
    ...cita,
    fecha: fechaDiaSQL(cita.fecha),
    paciente: enrichPaciente(paciente),
  };
};

const enrichDocumento = (documento) => {
  if (!documento) return null;
  const paciente = db.pacientes.find((p) => p.id === documento.paciente_id);
  return {
    ...documento,
    fecha: fechaDiaSQL(documento.fecha),
    paciente: enrichPaciente(paciente),
    subido_por_usuario: usuarioBasico(documento.subido_por),
  };
};

const enrichTratamiento = (tratamiento) => {
  if (!tratamiento) return null;
  const paciente = db.pacientes.find((p) => p.id === tratamiento.paciente_id);
  const medico = db.medicos.find((m) => m.id === tratamiento.medico_id);
  return {
    ...tratamiento,
    fecha_inicio: fechaDiaSQL(tratamiento.fecha_inicio),
    paciente: enrichPaciente(paciente),
    medico: enrichMedico(medico),
  };
};

const enrichEstudio = (estudio) => {
  if (!estudio) return null;
  const tipo = db.tipos_estudio.find((t) => t.id === estudio.tipo_estudio_id) ?? null;
  const paciente = db.pacientes.find((p) => p.id === estudio.paciente_id);
  const medico = db.medicos.find((m) => m.id === estudio.medico_id);
  return {
    ...estudio,
    fecha: fechaDiaSQL(estudio.fecha),
    visible_para_paciente: estudio.visible_para_paciente ?? true,
    tipo: tipo
      ? {
          ...tipo,
          visible_para_paciente_default:
            tipo.visible_para_paciente_default ?? tipo.categoria !== 'consulta',
        }
      : null,
    paciente: enrichPaciente(paciente),
    solicitante: enrichMedico(medico),
  };
};

const CAMPOS_MEDICION_CC = CAMPOS_COMPOSICION.map((campo) => campo.clave);

const enrichMedicionComposicion = (medicion) => {
  if (!medicion) return null;
  const usuario = medicion.registrado_por
    ? db.usuarios.find((u) => u.id === medicion.registrado_por)
    : null;
  return {
    ...medicion,
    fecha: fechaDiaSQL(medicion.fecha),
    evaluaciones_escala:
      medicion.evaluaciones_escala &&
      typeof medicion.evaluaciones_escala === 'object' &&
      !Array.isArray(medicion.evaluaciones_escala)
        ? structuredClone(medicion.evaluaciones_escala)
        : null,
    registrado_por_nombre: usuario?.nombre ?? null,
  };
};

const enrichMensaje = (mensaje) => {
  if (!mensaje) return null;
  const autor = db.usuarios.find((u) => u.id === mensaje.autor_id);
  return {
    ...mensaje,
    autor: autor ? { id: autor.id, nombre: autor.nombre, rol: autor.rol } : null,
  };
};

const enrichConversacion = (conversacion, viewerId = null) => {
  if (!conversacion) return null;
  const paciente = db.pacientes.find((p) => p.id === conversacion.paciente_id);
  const medico = db.medicos.find((m) => m.id === conversacion.medico_id);
  const mensajes = db.mensajes
    .filter((m) => m.conversacion_id === conversacion.id)
    .slice()
    .sort(
      (a, b) =>
        new Date(a.created_at) - new Date(b.created_at) ||
        String(a.id).localeCompare(String(b.id))
    );
  const ultimo = mensajes.length ? enrichMensaje(mensajes[mensajes.length - 1]) : null;
  const noLeidos = viewerId
    ? mensajes.filter((m) => m.autor_id !== viewerId && !m.leido).length
    : 0;
  return {
    ...conversacion,
    paciente: enrichPaciente(paciente),
    medico: enrichMedico(medico),
    ultimo_mensaje: ultimo,
    no_leidos: noLeidos,
  };
};

const enrichUsuario = (usuario) => {
  if (!usuario) return null;
  const medico = db.medicos.find((m) => m.user_id === usuario.id) ?? null;
  const paciente =
    db.pacientes.find((p) => p.user_id === usuario.id && !p.eliminado_en) ?? null;
  return {
    ...usuario,
    cuenta_activada: usuario.cuenta_activada === true,
    medico,
    paciente,
  };
};

export const demoRepo = {
  auth: {
    async buscarUsuarioPorEmail(email) {
      const normalizado = String(email || '').toLowerCase();
      const usuario = db.usuarios.find(
        (u) => (u.email || '').toLowerCase() === normalizado
      );
      return enrichUsuario(usuario ?? null);
    },

    async buscarUsuarioPorCedula(cedula) {
      const normalizada = normalizarCedula(cedula);
      const usuario = db.usuarios.find(
        (u) => normalizarCedula(u.cedula) === normalizada
      );
      return enrichUsuario(usuario ?? null);
    },

    async buscarUsuarioPorIdentificador(identificador) {
      const texto = String(identificador ?? '').trim();
      if (!texto) return null;
      if (texto.includes('@')) return demoRepo.auth.buscarUsuarioPorEmail(texto);
      return demoRepo.auth.buscarUsuarioPorCedula(texto);
    },

    async buscarUsuarioPorId(id) {
      return enrichUsuario(db.usuarios.find((u) => u.id === id) ?? null);
    },

    async existeEmail(email) {
      const normalizado = String(email || '').toLowerCase();
      return db.usuarios.some((u) => (u.email || '').toLowerCase() === normalizado);
    },

    async existeCedula(cedula) {
      const normalizada = normalizarCedula(cedula);
      return db.usuarios.some(
        (u) => normalizarCedula(u.cedula) === normalizada
      );
    },

    async crearUsuario(datos) {
      const usuario = {
        id: randomUUID(),
        email: datos.email,
        cedula: datos.cedula ?? null,
        password_hash: datos.password_hash,
        rol: datos.rol,
        nombre: datos.nombre,
        telefono: datos.telefono ?? null,
        token_version: 0,
        activo: datos.activo ?? true,
        cuenta_activada: true,
        // es_admin nunca se acepta desde el body: nace siempre en false.
        es_admin: false,
        notificaciones_push_estado: 'no_preguntado',
        created_at: ahoraISO(),
      };
      db.usuarios.push(usuario);
      return enrichUsuario(usuario);
    },

    async buscarUsuarioPorCedulaSinActivar(cedula) {
      const normalizada = normalizarCedula(cedula);
      const usuario = db.usuarios.find(
        (u) => normalizarCedula(u.cedula) === normalizada && u.cuenta_activada === false
      );
      return enrichUsuario(usuario ?? null);
    },

    async activarCuenta(usuarioId, datos) {
      const usuario = db.usuarios.find((u) => u.id === usuarioId && u.cuenta_activada === false);
      if (!usuario) return null;
      usuario.password_hash = datos.password_hash;
      if (datos.email !== undefined) usuario.email = datos.email;
      usuario.cuenta_activada = true;
      return enrichUsuario(usuario);
    },

    async crearUsuarioPreRegistro(datos) {
      const ahora = ahoraISO();
      const nuevoUsuario = {
        id: randomUUID(),
        email: datos.email ?? null,
        cedula: datos.cedula,
        password_hash: null,
        rol: 'paciente',
        nombre: datos.nombre,
        telefono: datos.telefono ?? null,
        token_version: 0,
        activo: true,
        cuenta_activada: false,
        es_admin: false,
        notificaciones_push_estado: 'no_preguntado',
        created_at: ahora,
      };
      db.usuarios.push(nuevoUsuario);
      return enrichUsuario(nuevoUsuario);
    },

    async crearMedico(datos) {
      const medico = {
        id: randomUUID(),
        user_id: datos.user_id,
        especialidad: datos.especialidad ?? null,
        cedula_profesional: datos.cedula_profesional ?? null,
        created_at: ahoraISO(),
      };
      db.medicos.push(medico);
      const sede = db.sedes[0];
      if (sede) {
        db.medico_sede.push({ medico_id: medico.id, sede_id: sede.id });
      }
      return enrichMedico(medico);
    },

    async listarUsuarios({ rol } = {}) {
      return db.usuarios
        .filter((u) => !rol || u.rol === rol)
        .slice()
        .sort(
          (a, b) =>
            a.rol.localeCompare(b.rol) ||
            String(a.nombre).localeCompare(String(b.nombre), 'es')
        )
        .map(enrichUsuario);
    },

    async actualizarUsuario(id, campos) {
      const usuario = db.usuarios.find((u) => u.id === id);
      if (!usuario) return null;
      if (campos.activo !== undefined) usuario.activo = Boolean(campos.activo);
      if (campos.notificaciones_push_estado !== undefined) {
        usuario.notificaciones_push_estado = campos.notificaciones_push_estado;
      }
      return enrichUsuario(usuario);
    },

    async incrementarTokenVersion(id) {
      const usuario = db.usuarios.find((u) => u.id === id);
      if (!usuario) return null;
      usuario.token_version = (usuario.token_version ?? 0) + 1;
      return enrichUsuario(usuario);
    },
  },

  medicos: {
    async listar() {
      return db.medicos.map((medico) => ({
        medico: enrichMedico(medico),
        pacientes: db.pacientes.filter(
          (p) => p.medico_tratante_id === medico.id && !p.eliminado_en
        ).length,
        sede: db.medico_sede
          .filter((ms) => ms.medico_id === medico.id)
          .map((ms) => db.sedes.find((s) => s.id === ms.sede_id))
          .filter(Boolean)
          .map((s) => ({ id: s.id, nombre: s.nombre })),
      }));
    },

    async buscarPorId(id) {
      return enrichMedico(db.medicos.find((m) => m.id === id) ?? null);
    },

    async buscarPorUsuario(usuarioId) {
      return enrichMedico(
        db.medicos.find((m) => m.user_id === usuarioId) ?? null
      );
    },

    async existe(id) {
      return db.medicos.some((m) => m.id === id);
    },

    async primero() {
      return enrichMedico(db.medicos[0] ?? null);
    },

    async sedePrincipal(medicoId) {
      const vinculo = db.medico_sede.find((ms) => ms.medico_id === medicoId);
      if (vinculo) return vinculo.sede_id;
      return db.sedes[0]?.id ?? null;
    },
  },

  pacientes: {
    async visiblesPara(usuario) {
      if (!usuario) return [];
      if (usuario.rol === 'staff') {
        return db.pacientes.filter(activo).map(enrichPaciente);
      }
      if (usuario.rol === 'paciente') {
        return db.pacientes
          .filter((p) => p.user_id === usuario.id && activo(p))
          .map(enrichPaciente);
      }
      if (usuario.rol !== 'medico') return [];
      const medicoId = usuario.medico?.id ?? null;
      if (!medicoId) return [];
      return db.pacientes
        .filter(
          (p) =>
            activo(p) &&
            (p.medico_tratante_id === medicoId ||
              p.compartir_con_otros_medicos === true)
        )
        .map(enrichPaciente);
    },

    async buscarPorId(id) {
      return enrichPaciente(
        db.pacientes.find((p) => p.id === id && activo(p)) ?? null
      );
    },

    async buscarPorUsuario(usuarioId) {
      return enrichPaciente(
        db.pacientes.find(
          (p) => p.user_id === usuarioId && activo(p)
        ) ?? null
      );
    },

    async crear({ usuario, usuarioId, paciente }) {
      const ahora = ahoraISO();
      let nuevoUsuario = usuarioId
        ? db.usuarios.find((u) => u.id === usuarioId)
        : null;
      if (!nuevoUsuario) {
        nuevoUsuario = {
          id: randomUUID(),
          email: usuario.email,
          cedula: usuario.cedula ?? null,
          password_hash: usuario.password_hash,
          rol: 'paciente',
          nombre: usuario.nombre,
          telefono: usuario.telefono ?? null,
          tratamiento_honorifico: usuario.tratamiento_honorifico ?? null,
          genero: usuario.genero ?? null,
          direccion: usuario.direccion ?? null,
          token_version: 0,
          activo: true,
          cuenta_activada: true,
          created_at: ahora,
        };
        db.usuarios.push(nuevoUsuario);
      }

      const nuevoPaciente = {
        id: randomUUID(),
        user_id: nuevoUsuario.id,
        medico_tratante_id: paciente.medico_tratante_id ?? null,
        compartir_con_otros_medicos: Boolean(
          paciente.compartir_con_otros_medicos
        ),
        fecha_nacimiento: paciente.fecha_nacimiento
          ? fechaDiaSQL(paciente.fecha_nacimiento)
          : null,
        telefono_contacto:
          paciente.telefono_contacto ?? usuario.telefono ?? null,
        creado_por: paciente.creado_por ?? null,
        sector_ocupacional: paciente.sector_ocupacional ?? null,
        alergias: Array.isArray(paciente.alergias) ? [...paciente.alergias] : [],
        cirugias: Array.isArray(paciente.cirugias) ? [...paciente.cirugias] : [],
        created_at: ahora,
        updated_at: ahora,
        eliminado_en: null,
      };
      db.pacientes.push(nuevoPaciente);
      return enrichPaciente(nuevoPaciente);
    },

    async actualizar(id, campos) {
      const paciente = db.pacientes.find((p) => p.id === id && activo(p));
      if (!paciente) return null;

      if (campos.medico_tratante_id !== undefined) {
        paciente.medico_tratante_id = campos.medico_tratante_id || null;
      }
      if (campos.compartir_con_otros_medicos !== undefined) {
        paciente.compartir_con_otros_medicos = Boolean(
          campos.compartir_con_otros_medicos
        );
      }
      if (campos.fecha_nacimiento !== undefined) {
        paciente.fecha_nacimiento = campos.fecha_nacimiento
          ? fechaDiaSQL(campos.fecha_nacimiento)
          : null;
      }
      if (campos.telefono_contacto !== undefined) {
        const telefono = campos.telefono_contacto || null;
        paciente.telefono_contacto = telefono;
        const usuario = db.usuarios.find((u) => u.id === paciente.user_id);
        if (usuario) usuario.telefono = telefono;
      }
      paciente.updated_at = ahoraISO();
      return enrichPaciente(paciente);
    },

    async buscarHistoriaClinica(pacienteId) {
      const ficha = db.historia_clinica_base.find(
        (item) => item.paciente_id === pacienteId
      );
      return ficha ? { ...ficha } : null;
    },

    async guardarHistoriaClinica(pacienteId, datos, usuarioId) {
      const ahora = ahoraISO();
      let ficha = db.historia_clinica_base.find(
        (item) => item.paciente_id === pacienteId
      );
      if (!ficha) {
        ficha = {
          id: randomUUID(),
          paciente_id: pacienteId,
          created_at: ahora,
        };
        db.historia_clinica_base.push(ficha);
      }
      ficha.tipo_sangre = datos.tipo_sangre ?? null;
      ficha.alergias = datos.alergias ?? null;
      ficha.antecedentes_personales = datos.antecedentes_personales ?? null;
      ficha.antecedentes_familiares = datos.antecedentes_familiares ?? null;
      ficha.factores_riesgo = Array.isArray(datos.factores_riesgo)
        ? [...datos.factores_riesgo]
        : [];
      ficha.actualizado_por = usuarioId ?? null;
      ficha.updated_at = ahora;
      return { ...ficha };
    },
  },

  configuracion: {
    async obtener(clave, porDefecto = null) {
      const fila = (db.configuracion ?? []).find((item) => item.clave === clave);
      if (!fila) return porDefecto;
      return fila.valor ?? porDefecto;
    },

    async guardar(clave, valor) {
      if (!Array.isArray(db.configuracion)) db.configuracion = [];
      const fila = db.configuracion.find((item) => item.clave === clave);
      if (fila) {
        fila.valor = valor;
      } else {
        db.configuracion.push({ clave, valor });
      }
      return valor;
    },
  },

  disponibilidad: {
    async listarPlantilla(medicoId) {
      return (db.disponibilidad ?? [])
        .filter((d) => d.medico_id === medicoId && d.dia_semana !== null && d.dia_semana !== undefined)
        .slice()
        .sort(
          (a, b) =>
            a.dia_semana - b.dia_semana ||
            String(a.hora_inicio).localeCompare(String(b.hora_inicio))
        )
        .map((d) => ({ ...d }));
    },

    async reemplazarPlantilla(medicoId, { sedeId, bloques }) {
      if (!Array.isArray(db.disponibilidad)) db.disponibilidad = [];
      db.disponibilidad = db.disponibilidad.filter(
        (d) => !(d.medico_id === medicoId && d.dia_semana !== null && d.dia_semana !== undefined)
      );
      const ahora = ahoraISO();
      for (const bloque of bloques) {
        db.disponibilidad.push({
          id: randomUUID(),
          medico_id: medicoId,
          sede_id: bloque.sede_id ?? sedeId,
          dia_semana: bloque.dia_semana,
          fecha_especifica: null,
          hora_inicio: bloque.hora_inicio,
          hora_fin: bloque.hora_fin,
          duracion_slot_minutos: bloque.duracion_slot_minutos,
          created_at: ahora,
        });
      }
      return demoRepo.disponibilidad.listarPlantilla(medicoId);
    },
  },

  agendaBloqueos: {
    async listar({ medicoId } = {}) {
      return (db.agenda_bloqueos ?? [])
        .filter((b) => !medicoId || b.medico_id === medicoId)
        .slice()
        .sort(
          (a, b) =>
            String(b.fecha_inicio).localeCompare(String(a.fecha_inicio)) ||
            String(b.fecha_fin).localeCompare(String(a.fecha_fin))
        )
        .map((b) => ({
          ...b,
          fecha_inicio: fechaDiaSQL(b.fecha_inicio),
          fecha_fin: fechaDiaSQL(b.fecha_fin),
        }));
    },

    async buscarPorId(id) {
      const bloqueo = (db.agenda_bloqueos ?? []).find((b) => b.id === id);
      if (!bloqueo) return null;
      return {
        ...bloqueo,
        fecha_inicio: fechaDiaSQL(bloqueo.fecha_inicio),
        fecha_fin: fechaDiaSQL(bloqueo.fecha_fin),
      };
    },

    async crear(datos) {
      const bloqueo = {
        id: randomUUID(),
        medico_id: datos.medico_id,
        fecha_inicio: fechaDiaSQL(datos.fecha_inicio),
        fecha_fin: fechaDiaSQL(datos.fecha_fin),
        motivo: datos.motivo ?? null,
        creado_por: datos.creado_por ?? null,
        created_at: ahoraISO(),
      };
      if (!Array.isArray(db.agenda_bloqueos)) db.agenda_bloqueos = [];
      db.agenda_bloqueos.push(bloqueo);
      return { ...bloqueo };
    },

    async eliminar(id) {
      if (!Array.isArray(db.agenda_bloqueos)) return false;
      const indice = db.agenda_bloqueos.findIndex((b) => b.id === id);
      if (indice === -1) return false;
      db.agenda_bloqueos.splice(indice, 1);
      return true;
    },
  },

  notificaciones: {
    async crear(datos) {
      const notificacion = {
        id: randomUUID(),
        usuario_id: datos.usuario_id,
        tipo: datos.tipo,
        titulo: datos.titulo,
        mensaje: datos.mensaje ?? null,
        data:
          datos.data && typeof datos.data === 'object' ? { ...datos.data } : {},
        leida: false,
        created_at: ahoraISO(),
      };
      if (!Array.isArray(db.notificaciones)) db.notificaciones = [];
      db.notificaciones.push(notificacion);
      return { ...notificacion, data: { ...notificacion.data } };
    },

    async listarParaUsuario(usuarioId, { limite = 100 } = {}) {
      return (db.notificaciones ?? [])
        .filter((n) => n.usuario_id === usuarioId)
        .slice()
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, limite)
        .map((n) => ({ ...n, data: { ...(n.data ?? {}) } }));
    },

    async contarNoLeidas(usuarioId) {
      return (db.notificaciones ?? []).filter(
        (n) => n.usuario_id === usuarioId && !n.leida
      ).length;
    },

    async marcarLeida(id, usuarioId) {
      const notificacion = (db.notificaciones ?? []).find(
        (n) => n.id === id && n.usuario_id === usuarioId
      );
      if (!notificacion) return null;
      notificacion.leida = true;
      return { ...notificacion, data: { ...(notificacion.data ?? {}) } };
    },

    async marcarTodasLeidas(usuarioId) {
      let marcadas = 0;
      for (const notificacion of db.notificaciones ?? []) {
        if (notificacion.usuario_id === usuarioId && !notificacion.leida) {
          notificacion.leida = true;
          marcadas += 1;
        }
      }
      return marcadas;
    },

    async existeParaCita(usuarioId, tipo, citaId, marca) {
      return (db.notificaciones ?? []).some(
        (n) =>
          n.usuario_id === usuarioId &&
          n.tipo === tipo &&
          n.data?.cita_id === citaId &&
          n.data?.recordatorio === marca
      );
    },
  },

  citasLaboratorio: {
    async listar({ pacienteId, fecha, desde, hasta } = {}) {
      const fechaFiltro = fecha ? fechaDiaSQL(fecha) : null;
      const desdeFiltro = desde ? fechaDiaSQL(desde) : null;
      const hastaFiltro = hasta ? fechaDiaSQL(hasta) : null;

      let citas = (db.citas_laboratorio ?? []).filter(activo);
      if (pacienteId) citas = citas.filter((c) => c.paciente_id === pacienteId);
      if (fechaFiltro) citas = citas.filter((c) => fechaDiaSQL(c.fecha) === fechaFiltro);
      if (desdeFiltro) {
        citas = citas.filter((c) => fechaDiaSQL(c.fecha) >= desdeFiltro);
      }
      if (hastaFiltro) {
        citas = citas.filter((c) => fechaDiaSQL(c.fecha) <= hastaFiltro);
      }

      citas = citas
        .slice()
        .sort(
          (a, b) =>
            String(fechaDiaSQL(a.fecha)).localeCompare(String(fechaDiaSQL(b.fecha))) ||
            new Date(a.created_at) - new Date(b.created_at)
        );
      return citas.map(enrichCitaLaboratorio);
    },

    async buscarPorId(id) {
      return enrichCitaLaboratorio(
        (db.citas_laboratorio ?? []).find((c) => c.id === id && activo(c)) ?? null
      );
    },

    async contarPorFechas(desde, hasta) {
      const desdeFiltro = fechaDiaSQL(desde);
      const hastaFiltro = fechaDiaSQL(hasta);
      const conteos = {};
      for (const cita of db.citas_laboratorio ?? []) {
        if (!activo(cita) || cita.estado === 'cancelada') continue;
        const fecha = fechaDiaSQL(cita.fecha);
        if (fecha < desdeFiltro || fecha > hastaFiltro) continue;
        conteos[fecha] = (conteos[fecha] ?? 0) + 1;
      }
      return conteos;
    },

    async crearConCupo(datos, cupo) {
      const fecha = fechaDiaSQL(datos.fecha);
      const ocupadas = (db.citas_laboratorio ?? []).filter(
        (c) => activo(c) && c.estado !== 'cancelada' && fechaDiaSQL(c.fecha) === fecha
      ).length;
      if (ocupadas >= cupo) return { creada: false, id: null };

      const ahora = ahoraISO();
      const cita = {
        id: randomUUID(),
        paciente_id: datos.paciente_id,
        fecha,
        estado: 'confirmada',
        creado_por: datos.creado_por ?? null,
        created_at: ahora,
        updated_at: ahora,
        eliminado_en: null,
      };
      if (!Array.isArray(db.citas_laboratorio)) db.citas_laboratorio = [];
      db.citas_laboratorio.push(cita);
      return { creada: true, id: cita.id };
    },

    async actualizarEstado(id, estado) {
      const cita = (db.citas_laboratorio ?? []).find(
        (c) => c.id === id && activo(c)
      );
      if (!cita) return null;
      cita.estado = estado;
      cita.updated_at = ahoraISO();
      return enrichCitaLaboratorio(cita);
    },

    async reagendarConCupo(id, fecha, cupo) {
      const cita = (db.citas_laboratorio ?? []).find(
        (c) => c.id === id && activo(c)
      );
      if (!cita) return { reagendada: false };
      const nuevaFecha = fechaDiaSQL(fecha);
      const ocupadas = (db.citas_laboratorio ?? []).filter(
        (c) =>
          activo(c) &&
          c.id !== cita.id &&
          c.estado !== 'cancelada' &&
          fechaDiaSQL(c.fecha) === nuevaFecha
      ).length;
      if (ocupadas >= cupo) return { reagendada: false };
      cita.fecha = nuevaFecha;
      cita.updated_at = ahoraISO();
      return { reagendada: true };
    },
  },

  citas: {
    async buscarPorId(id) {
      return enrichCita(db.citas.find((c) => c.id === id && activo(c)) ?? null);
    },

    async listar(filtros = {}) {
      const {
        pacienteId,
        pacienteIds,
        medicoId,
        sedeId,
        estados,
        soloReservadas,
        desde,
        hasta,
        limite,
      } = filtros;
      const ids = pacienteIds ? new Set(pacienteIds) : null;
      const desdeMs = desde ? new Date(desde).getTime() : null;
      const hastaMs = hasta ? new Date(hasta).getTime() : null;

      let citas = db.citas.filter((c) => activo(c));
      if (pacienteId) citas = citas.filter((c) => c.paciente_id === pacienteId);
      if (ids) citas = citas.filter((c) => ids.has(c.paciente_id));
      if (medicoId) citas = citas.filter((c) => c.medico_id === medicoId);
      if (sedeId) citas = citas.filter((c) => c.sede_id === sedeId);
      if (estados?.length) citas = citas.filter((c) => estados.includes(c.estado));
      if (soloReservadas) citas = citas.filter((c) => c.estado !== 'disponible');
      if (desdeMs !== null) {
        citas = citas.filter((c) => new Date(c.fecha_hora).getTime() >= desdeMs);
      }
      if (hastaMs !== null) {
        citas = citas.filter((c) => new Date(c.fecha_hora).getTime() <= hastaMs);
      }

      citas = citas
        .slice()
        .sort((a, b) => new Date(a.fecha_hora) - new Date(b.fecha_hora));
      if (limite) citas = citas.slice(0, limite);
      return citas.map(enrichCita);
    },

    async disponibles({ medicoId, sedeId } = {}) {
      return demoRepo.citas.listar({
        medicoId,
        sedeId,
        estados: ['disponible'],
        desde: ahoraISO(),
        limite: 1000,
      });
    },

    async crear(datos) {
      const ahora = ahoraISO();
      const cita = {
        id: randomUUID(),
        medico_id: datos.medico_id,
        paciente_id: datos.paciente_id ?? null,
        sede_id: datos.sede_id,
        fecha_hora: datos.fecha_hora,
        duracion_minutos: datos.duracion_minutos ?? 30,
        estado: datos.estado ?? 'disponible',
        hold_expira_en: datos.hold_expira_en ?? null,
        confirmada_por: datos.confirmada_por ?? null,
        confirmada_en: datos.confirmada_en ?? null,
        motivo_consulta: datos.motivo_consulta ?? null,
        creado_por: datos.creado_por ?? null,
        created_at: ahora,
        updated_at: ahora,
        eliminado_en: null,
      };
      db.citas.push(cita);
      return enrichCita(cita);
    },

    async actualizar(id, campos) {
      const cita = db.citas.find((c) => c.id === id && activo(c));
      if (!cita) return null;
      const permitidos = [
        'estado',
        'paciente_id',
        'motivo_consulta',
        'hold_expira_en',
        'confirmada_por',
        'confirmada_en',
        'updated_at',
      ];
      for (const campo of permitidos) {
        if (campos[campo] !== undefined) cita[campo] = campos[campo];
      }
      return enrichCita(cita);
    },

    async buscarPorFechaHora(medicoId, fechaHoraISO) {
      const objetivo = new Date(fechaHoraISO).getTime();
      return enrichCita(
        db.citas.find(
          (c) =>
            c.medico_id === medicoId &&
            activo(c) &&
            new Date(c.fecha_hora).getTime() === objetivo
        ) ?? null
      );
    },

    async agendaHoy({ medicoId } = {}) {
      const hoy = fechaVenezuela();
      let citas = db.citas.filter(
        (c) => activo(c) && c.estado !== 'disponible' && mismoDiaVenezuela(c.fecha_hora, hoy)
      );
      if (medicoId) citas = citas.filter((c) => c.medico_id === medicoId);
      citas = citas.slice().sort((a, b) => new Date(a.fecha_hora) - new Date(b.fecha_hora));
      return citas.map(enrichCita);
    },

    async eliminarDisponiblesFuturos(medicoId, desdeISO) {
      const desdeMs = new Date(desdeISO).getTime();
      let eliminados = 0;
      for (let i = db.citas.length - 1; i >= 0; i -= 1) {
        const cita = db.citas[i];
        if (
          cita.medico_id === medicoId &&
          activo(cita) &&
          cita.estado === 'disponible' &&
          new Date(cita.fecha_hora).getTime() >= desdeMs
        ) {
          db.citas.splice(i, 1);
          eliminados += 1;
        }
      }
      return eliminados;
    },

    async crearSiNoExiste(datos) {
      const fechaMs = new Date(datos.fecha_hora).getTime();
      const existe = db.citas.some(
        (c) =>
          c.medico_id === datos.medico_id &&
          new Date(c.fecha_hora).getTime() === fechaMs
      );
      if (existe) return null;
      return demoRepo.citas.crear(datos);
    },

    async reagendar({
      citaViejaId,
      citaNuevaId,
      estadoNuevo,
      holdExpiraEn = null,
      confirmadaPor = null,
      confirmadaEn = null,
    }) {
      const vieja = db.citas.find((c) => c.id === citaViejaId && activo(c));
      const nueva = db.citas.find((c) => c.id === citaNuevaId && activo(c));
      if (!vieja || !nueva) return null;
      if (!['apartada', 'confirmada', 'recordatorio_enviado'].includes(vieja.estado)) {
        return null;
      }
      if (nueva.estado !== 'disponible') return null;

      const ahora = ahoraISO();
      nueva.paciente_id = vieja.paciente_id;
      nueva.motivo_consulta = vieja.motivo_consulta ?? null;
      nueva.estado = estadoNuevo;
      nueva.hold_expira_en = holdExpiraEn;
      nueva.confirmada_por = confirmadaPor;
      nueva.confirmada_en = confirmadaEn;
      nueva.updated_at = ahora;

      vieja.estado = 'disponible';
      vieja.paciente_id = null;
      vieja.motivo_consulta = null;
      vieja.hold_expira_en = null;
      vieja.confirmada_por = null;
      vieja.confirmada_en = null;
      vieja.updated_at = ahora;
      return enrichCita(nueva);
    },

    async liberarHoldsVencidos() {
      const ahora = Date.now();
      let liberadas = 0;
      for (const cita of db.citas) {
        if (
          activo(cita) &&
          cita.estado === 'apartada' &&
          cita.hold_expira_en &&
          new Date(cita.hold_expira_en).getTime() < ahora
        ) {
          cita.estado = 'disponible';
          cita.paciente_id = null;
          cita.motivo_consulta = null;
          cita.hold_expira_en = null;
          cita.updated_at = ahoraISO();
          liberadas += 1;
        }
      }
      return liberadas;
    },

    async marcarRecordatorios(ahora, limite) {
      const desdeMs = new Date(ahora).getTime();
      const hastaMs = new Date(limite).getTime();
      const marcadas = [];
      for (const cita of db.citas) {
        const fechaMs = new Date(cita.fecha_hora).getTime();
        if (
          activo(cita) &&
          cita.estado === 'confirmada' &&
          fechaMs > desdeMs &&
          fechaMs <= hastaMs
        ) {
          cita.estado = 'recordatorio_enviado';
          cita.updated_at = ahoraISO();
          marcadas.push(enrichCita(cita));
        }
      }
      return marcadas;
    },
  },

  tratamientos: {
    async buscarPorId(id) {
      return enrichTratamiento(
        db.tratamientos.find((t) => t.id === id && activo(t)) ?? null
      );
    },

    async listar(filtros = {}) {
      const { pacienteId, pacienteIds, estado, soloActivos } = filtros;
      const ids = pacienteIds ? new Set(pacienteIds) : null;

      let tratamientos = db.tratamientos.filter(activo);
      if (pacienteId) {
        tratamientos = tratamientos.filter((t) => t.paciente_id === pacienteId);
      }
      if (ids) tratamientos = tratamientos.filter((t) => ids.has(t.paciente_id));
      if (estado) tratamientos = tratamientos.filter((t) => t.estado === estado);
      if (soloActivos) {
        tratamientos = tratamientos.filter((t) => t.estado === 'activo');
      }

      tratamientos = tratamientos.slice().sort((a, b) => {
        if (a.estado === 'activo' && b.estado !== 'activo') return -1;
        if (b.estado === 'activo' && a.estado !== 'activo') return 1;
        return (
          new Date(b.fecha_inicio) - new Date(a.fecha_inicio) ||
          new Date(b.created_at) - new Date(a.created_at)
        );
      });
      return tratamientos.map(enrichTratamiento);
    },

    async crear(datos) {
      const ahora = ahoraISO();
      const tratamiento = {
        id: randomUUID(),
        paciente_id: datos.paciente_id,
        medico_id: datos.medico_id,
        nombre_tratamiento: datos.nombre_tratamiento,
        descripcion: datos.descripcion ?? null,
        fecha_inicio: fechaDiaSQL(datos.fecha_inicio),
        duracion_estimada_texto: datos.duracion_estimada_texto ?? null,
        estado: datos.estado ?? 'activo',
        recomendaciones_proxima_consulta:
          datos.recomendaciones_proxima_consulta ?? null,
        creado_por: datos.creado_por ?? null,
        created_at: ahora,
        updated_at: ahora,
        eliminado_en: null,
      };
      db.tratamientos.push(tratamiento);
      return enrichTratamiento(tratamiento);
    },

    async actualizar(id, campos) {
      const tratamiento = db.tratamientos.find(
        (t) => t.id === id && activo(t)
      );
      if (!tratamiento) return null;
      const permitidos = [
        'nombre_tratamiento',
        'descripcion',
        'fecha_inicio',
        'duracion_estimada_texto',
        'estado',
        'recomendaciones_proxima_consulta',
      ];
      for (const campo of permitidos) {
        if (campos[campo] !== undefined) {
          tratamiento[campo] =
            campo === 'fecha_inicio'
              ? fechaDiaSQL(campos[campo])
              : campos[campo] || null;
        }
      }
      tratamiento.updated_at = ahoraISO();
      return enrichTratamiento(tratamiento);
    },
  },

  documentos: {
    async listar(filtros = {}) {
      const { pacienteId, pacienteIds } = filtros;
      const ids = pacienteIds ? new Set(pacienteIds) : null;

      let documentos = db.documentos_clinicos.filter(activo);
      if (pacienteId) {
        documentos = documentos.filter((d) => d.paciente_id === pacienteId);
      }
      if (ids) documentos = documentos.filter((d) => ids.has(d.paciente_id));

      documentos = documentos
        .slice()
        .sort(
          (a, b) =>
            new Date(b.fecha) - new Date(a.fecha) ||
            new Date(b.created_at) - new Date(a.created_at)
        );
      return documentos.map(enrichDocumento);
    },

    async crear(datos) {
      const documento = {
        id: randomUUID(),
        paciente_id: datos.paciente_id,
        subido_por: datos.subido_por,
        tipo: datos.tipo,
        url: datos.url || '',
        nombre_archivo: datos.nombre_archivo,
        fecha: fechaDiaSQL(datos.fecha),
        creado_por: datos.creado_por ?? null,
        created_at: ahoraISO(),
        eliminado_en: null,
      };
      db.documentos_clinicos.push(documento);
      return enrichDocumento(documento);
    },
  },

  conversaciones: {
    async listarParaUsuario(usuario) {
      let conversaciones = [];
      if (usuario?.rol === 'medico' && usuario.medico?.id) {
        conversaciones = db.conversaciones.filter(
          (c) => c.medico_id === usuario.medico.id
        );
      } else if (usuario?.rol === 'paciente' && usuario.paciente?.id) {
        conversaciones = db.conversaciones.filter(
          (c) => c.paciente_id === usuario.paciente.id
        );
      }
      conversaciones = conversaciones
        .slice()
        .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
      return conversaciones.map((c) => enrichConversacion(c, usuario.id));
    },

    async buscarPorId(id, viewerId = null) {
      const conversacion = db.conversaciones.find((c) => c.id === id);
      return enrichConversacion(conversacion ?? null, viewerId);
    },

    async buscarPorPar(pacienteId, medicoId, viewerId = null) {
      const conversacion = db.conversaciones.find(
        (c) => c.paciente_id === pacienteId && c.medico_id === medicoId
      );
      return enrichConversacion(conversacion ?? null, viewerId);
    },

    async buscarPorPaciente(pacienteId, viewerId = null) {
      const conversacion = db.conversaciones.find(
        (c) => c.paciente_id === pacienteId
      );
      return enrichConversacion(conversacion ?? null, viewerId);
    },

    async crear(datos, viewerId = null) {
      const ahora = ahoraISO();
      const conversacion = {
        id: randomUUID(),
        paciente_id: datos.paciente_id,
        medico_id: datos.medico_id,
        estado: 'abierta',
        created_at: ahora,
        updated_at: ahora,
      };
      db.conversaciones.push(conversacion);
      return enrichConversacion(conversacion, viewerId);
    },

    async actualizarTimestamp(id, fechaISO) {
      const conversacion = db.conversaciones.find((c) => c.id === id);
      if (conversacion) conversacion.updated_at = fechaISO;
    },
  },

  mensajes: {
    async listar(conversacionId) {
      return db.mensajes
        .filter((m) => m.conversacion_id === conversacionId)
        .slice()
        .sort(
          (a, b) =>
            new Date(a.created_at) - new Date(b.created_at) ||
            String(a.id).localeCompare(String(b.id))
        )
        .map(enrichMensaje);
    },

    async marcarLeidos(conversacionId, exceptoAutorId) {
      let marcados = 0;
      for (const mensaje of db.mensajes) {
        if (
          mensaje.conversacion_id === conversacionId &&
          mensaje.autor_id !== exceptoAutorId &&
          !mensaje.leido
        ) {
          mensaje.leido = true;
          marcados += 1;
        }
      }
      return marcados;
    },

    async crear(datos) {
      const mensaje = {
        id: randomUUID(),
        conversacion_id: datos.conversacion_id,
        autor_id: datos.autor_id,
        autor_rol: datos.autor_rol,
        contenido: datos.contenido,
        leido: false,
        created_at: ahoraISO(),
      };
      db.mensajes.push(mensaje);
      const conversacion = db.conversaciones.find(
        (c) => c.id === datos.conversacion_id
      );
      if (conversacion) conversacion.updated_at = mensaje.created_at;
      return enrichMensaje(mensaje);
    },

    async contarNoLeidosParaMedico(medicoId, usuarioId) {
      const ids = new Set(
        db.conversaciones
          .filter((c) => c.medico_id === medicoId)
          .map((c) => c.id)
      );
      return db.mensajes.filter(
        (m) =>
          ids.has(m.conversacion_id) &&
          m.autor_id !== usuarioId &&
          !m.leido
      ).length;
    },
  },

  laboratorio: {
    async listarTipos({ categoria, incluirInactivos = false } = {}) {
      return db.tipos_estudio
        .filter((t) => incluirInactivos || t.activo !== false)
        .filter((t) => !categoria || t.categoria === categoria)
        .slice()
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
        .map((t) => ({
          ...t,
          definicion_campos: Array.isArray(t.definicion_campos)
            ? t.definicion_campos
            : [],
          visible_para_paciente_default:
            t.visible_para_paciente_default ?? t.categoria !== 'consulta',
          precio: t.precio ?? null,
          mostrar_publico: t.mostrar_publico ?? true,
        }));
    },

    async buscarTipo(id) {
      const tipo = db.tipos_estudio.find((t) => t.id === id);
      if (!tipo) return null;
      return {
        ...tipo,
        definicion_campos: Array.isArray(tipo.definicion_campos)
          ? tipo.definicion_campos
          : [],
        visible_para_paciente_default:
          tipo.visible_para_paciente_default ?? tipo.categoria !== 'consulta',
        precio: tipo.precio ?? null,
        mostrar_publico: tipo.mostrar_publico ?? true,
      };
    },

    async listarTiposOrdenPorUso({ medicoId, categoria, incluirInactivos = false } = {}) {
      let tipos = db.tipos_estudio.filter(
        (t) => incluirInactivos || t.activo !== false
      );
      if (categoria) tipos = tipos.filter((t) => t.categoria === categoria);
      const conteos = {};
      for (const e of db.estudios ?? []) {
        if (!activo(e)) continue;
        if (medicoId && e.medico_id !== medicoId) continue;
        conteos[e.tipo_estudio_id] = (conteos[e.tipo_estudio_id] ?? 0) + 1;
      }
      return tipos
        .slice()
        .sort((a, b) => (conteos[b.id] ?? 0) - (conteos[a.id] ?? 0) || a.nombre.localeCompare(b.nombre))
        .map((t) => ({
          ...t,
          definicion_campos: Array.isArray(t.definicion_campos) ? t.definicion_campos : [],
          visible_para_paciente_default:
            t.visible_para_paciente_default ?? t.categoria !== 'consulta',
          precio: t.precio ?? null,
          mostrar_publico: t.mostrar_publico ?? true,
          uso_por_medico: conteos[t.id] ?? 0,
        }));
    },

    async buscarUltimoEstudio({ pacienteId, tipoEstudioId } = {}) {
      if (!pacienteId || !tipoEstudioId) return null;
      const previos = (db.estudios ?? [])
        .filter(
          (e) =>
            e.paciente_id === pacienteId &&
            e.tipo_estudio_id === tipoEstudioId &&
            activo(e)
        )
        .sort(
          (a, b) =>
            String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')) ||
            new Date(b.created_at) - new Date(a.created_at)
        );
      if (!previos.length) return null;
      return enrichEstudio(previos[0]);
    },

    async crearTipo(datos) {
      const tipo = {
        id: randomUUID(),
        nombre: datos.nombre,
        categoria: datos.categoria,
        definicion_campos: Array.isArray(datos.definicion_campos)
          ? datos.definicion_campos
          : [],
        visible_para_paciente_default:
          datos.visible_para_paciente_default ?? datos.categoria !== 'consulta',
        precio: datos.precio ?? null,
        mostrar_publico: datos.mostrar_publico ?? true,
        activo: datos.activo ?? true,
        created_at: ahoraISO(),
      };
      db.tipos_estudio.push(tipo);
      return { ...tipo };
    },

    async actualizarTipo(id, campos) {
      const tipo = db.tipos_estudio.find((t) => t.id === id);
      if (!tipo) return null;
      if (campos.nombre !== undefined) tipo.nombre = campos.nombre;
      if (campos.categoria !== undefined) tipo.categoria = campos.categoria;
      if (campos.definicion_campos !== undefined) {
        tipo.definicion_campos = Array.isArray(campos.definicion_campos)
          ? campos.definicion_campos
          : [];
      }
      if (campos.visible_para_paciente_default !== undefined) {
        tipo.visible_para_paciente_default =
          campos.visible_para_paciente_default;
      }
      if (campos.precio !== undefined) tipo.precio = campos.precio;
      if (campos.mostrar_publico !== undefined) {
        tipo.mostrar_publico = campos.mostrar_publico;
      }
      if (campos.activo !== undefined) tipo.activo = campos.activo;
      return { ...tipo };
    },

    async listarEstudios(filtros = {}) {
      const {
        pacienteId,
        pacienteIds,
        estado,
        soloVisibles,
        tipoEstudioId,
        categoria,
      } = filtros;
      const ids = pacienteIds ? new Set(pacienteIds) : null;

      let estudios = db.estudios.filter(activo);
      if (pacienteId) {
        estudios = estudios.filter((e) => e.paciente_id === pacienteId);
      }
      if (ids) estudios = estudios.filter((e) => ids.has(e.paciente_id));
      if (tipoEstudioId) {
        estudios = estudios.filter((e) => e.tipo_estudio_id === tipoEstudioId);
      }
      if (categoria) {
        const tipoIds = new Set(
          db.tipos_estudio
            .filter((t) => t.categoria === categoria)
            .map((t) => t.id)
        );
        estudios = estudios.filter((e) => tipoIds.has(e.tipo_estudio_id));
      }
      if (estado) estudios = estudios.filter((e) => e.estado === estado);
      if (soloVisibles) {
        estudios = estudios.filter((e) => e.visible_para_paciente !== false);
      }

      estudios = estudios
        .slice()
        .sort(
          (a, b) =>
            new Date(b.fecha) - new Date(a.fecha) ||
            new Date(b.created_at) - new Date(a.created_at)
        );
      return estudios.map(enrichEstudio);
    },

    async buscarEstudio(id) {
      return enrichEstudio(
        db.estudios.find((e) => e.id === id && activo(e)) ?? null
      );
    },

    async crearEstudio(datos) {
      const ahora = ahoraISO();
      const estudio = {
        id: randomUUID(),
        paciente_id: datos.paciente_id,
        medico_id: datos.medico_id,
        tipo_estudio_id: datos.tipo_estudio_id,
        fecha: fechaDiaSQL(datos.fecha),
        estado: datos.estado ?? 'pendiente',
        valores:
          datos.valores && typeof datos.valores === 'object'
            ? datos.valores
            : {},
        visible_para_paciente: datos.visible_para_paciente !== false,
        creado_por: datos.creado_por ?? null,
        modificado_por: null,
        created_at: ahora,
        updated_at: ahora,
        eliminado_en: null,
      };
      db.estudios.push(estudio);
      return enrichEstudio(estudio);
    },

    async actualizarEstudio(id, campos, usuarioId) {
      const estudio = db.estudios.find((e) => e.id === id && activo(e));
      if (!estudio) return null;
      if (campos.tipo_estudio_id !== undefined) {
        estudio.tipo_estudio_id = campos.tipo_estudio_id;
      }
      if (campos.medico_id !== undefined) estudio.medico_id = campos.medico_id;
      if (campos.fecha !== undefined) {
        estudio.fecha = fechaDiaSQL(campos.fecha);
      }
      if (campos.estado !== undefined) estudio.estado = campos.estado;
      if (campos.valores !== undefined) {
        estudio.valores = campos.valores;
      }
      if (campos.visible_para_paciente !== undefined) {
        estudio.visible_para_paciente = campos.visible_para_paciente;
      }
      estudio.modificado_por = usuarioId ?? null;
      estudio.updated_at = ahoraISO();
      return enrichEstudio(estudio);
    },

    async guardarValores(id, valores, usuarioId) {
      const estudio = db.estudios.find((e) => e.id === id && activo(e));
      if (!estudio) return null;
      estudio.valores = {
        ...(estudio.valores && typeof estudio.valores === 'object'
          ? estudio.valores
          : {}),
        ...valores,
      };
      estudio.estado = 'completado';
      estudio.modificado_por = usuarioId ?? null;
      estudio.updated_at = ahoraISO();
      return enrichEstudio(estudio);
    },
  },

  composicionCorporal: {
    async listar(filtros = {}) {
      const { pacienteId, pacienteIds } = filtros;
      const ids = pacienteIds ? new Set(pacienteIds) : null;
      let mediciones = (db.mediciones_composicion_corporal ?? []).filter(activo);
      if (pacienteId) {
        mediciones = mediciones.filter((m) => m.paciente_id === pacienteId);
      }
      if (ids) mediciones = mediciones.filter((m) => ids.has(m.paciente_id));
      mediciones = mediciones
        .slice()
        .sort(
          (a, b) =>
            String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')) ||
            new Date(b.created_at) - new Date(a.created_at)
        );
      return mediciones.map(enrichMedicionComposicion);
    },

    async buscarPorId(id) {
      return enrichMedicionComposicion(
        (db.mediciones_composicion_corporal ?? []).find(
          (m) => m.id === id && activo(m)
        ) ?? null
      );
    },

    async crear(datos) {
      const ahora = ahoraISO();
      const medicion = {
        id: randomUUID(),
        paciente_id: datos.paciente_id,
        fecha: fechaDiaSQL(datos.fecha) ?? fechaVenezuela(),
        ...Object.fromEntries(
          CAMPOS_MEDICION_CC.map((clave) => [clave, datos[clave] ?? null])
        ),
        evaluaciones_escala:
          datos.evaluaciones_escala === undefined || datos.evaluaciones_escala === null
            ? null
            : structuredClone(datos.evaluaciones_escala),
        notas: datos.notas ?? null,
        origen: datos.origen === 'importacion_pdf' ? 'importacion_pdf' : 'manual',
        registrado_por: datos.registrado_por ?? null,
        actualizado_por: null,
        created_at: ahora,
        updated_at: ahora,
        eliminado_en: null,
      };
      db.mediciones_composicion_corporal.push(medicion);
      return enrichMedicionComposicion(medicion);
    },

    async actualizar(id, campos, usuarioId) {
      const medicion = (db.mediciones_composicion_corporal ?? []).find(
        (m) => m.id === id && activo(m)
      );
      if (!medicion) return null;
      for (const clave of CAMPOS_MEDICION_CC) {
        if (campos[clave] !== undefined) medicion[clave] = campos[clave];
      }
      if (campos.evaluaciones_escala !== undefined) {
        medicion.evaluaciones_escala =
          campos.evaluaciones_escala === null
            ? null
            : structuredClone(campos.evaluaciones_escala);
      }
      if (campos.fecha !== undefined) {
        medicion.fecha = fechaDiaSQL(campos.fecha) ?? medicion.fecha;
      }
      if (campos.notas !== undefined) medicion.notas = campos.notas;
      medicion.actualizado_por = usuarioId ?? null;
      medicion.updated_at = ahoraISO();
      return enrichMedicionComposicion(medicion);
    },

    async eliminar(id, usuarioId) {
      const medicion = (db.mediciones_composicion_corporal ?? []).find(
        (m) => m.id === id && activo(m)
      );
      if (!medicion) return false;
      medicion.eliminado_en = ahoraISO();
      medicion.actualizado_por = usuarioId ?? null;
      medicion.updated_at = ahoraISO();
      return true;
    },
  },
};
