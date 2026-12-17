import { randomUUID } from 'node:crypto';
import { db } from '../data/store.js';
import { ahoraISO, fechaDiaSQL } from '../utils/fechas.js';
import { normalizarCedula } from '../utils/cedula.js';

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
  return { ...usuario, medico, paciente };
};

export const demoRepo = {
  auth: {
    async buscarUsuarioPorEmail(email) {
      const normalizado = String(email || '').toLowerCase();
      const usuario = db.usuarios.find(
        (u) => u.email.toLowerCase() === normalizado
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
      return db.usuarios.some((u) => u.email.toLowerCase() === normalizado);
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
        created_at: ahoraISO(),
      };
      db.usuarios.push(usuario);
      return enrichUsuario(usuario);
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
      return enrichMedico(medico);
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

    async crear({ usuario, paciente }) {
      const ahora = ahoraISO();
      const nuevoUsuario = {
        id: randomUUID(),
        email: usuario.email,
        cedula: usuario.cedula ?? null,
        password_hash: usuario.password_hash,
        rol: 'paciente',
        nombre: usuario.nombre,
        telefono: usuario.telefono ?? null,
        token_version: 0,
        activo: true,
        created_at: ahora,
      };
      db.usuarios.push(nuevoUsuario);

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
      let marcadas = 0;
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
          marcadas += 1;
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
};
