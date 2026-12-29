import { query, withTransaction } from '../config/db.js';
import { ahoraISO, fechaDiaSQL, fechaVenezuela, isoDesdeVenezuela, sumarDiasFecha } from '../utils/fechas.js';
import { normalizarCedula } from '../utils/cedula.js';
import { CAMPOS_COMPOSICION } from '../utils/composicionCorporal.js';

/**
 * Repositorio PostgreSQL que mapea el esquema real de `cardiologia-schema.sql`
 * al contrato interno que consumen los serializadores y controladores.
 */

const esUUID = (valor) =>
  typeof valor === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(valor);

const iso = (valor) => {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return valor.toISOString();
  return new Date(valor).toISOString();
};

const normalizarJson = (valor, porDefecto) => {
  if (valor === null || valor === undefined) return porDefecto;
  if (typeof valor === 'string') {
    try {
      return JSON.parse(valor);
    } catch {
      return porDefecto;
    }
  }
  return valor;
};

// ───────────────────────────── Usuarios ─────────────────────────────

const mapUsuario = (row, incluirPassword = false) => {
  const usuario = {
    id: row.id,
    email: row.email ?? null,
    cedula: row.cedula ?? null,
    nombre: row.nombre,
    rol: row.rol,
    telefono: row.telefono ?? null,
    cuenta_activada: row.cuenta_activada === true,
    token_version: row.token_version,
    activo: row.activo,
    es_admin: row.es_admin === true,
    notificaciones_push_estado:
      row.notificaciones_push_estado ?? 'no_preguntado',
    created_at: iso(row.created_at),
    // Campos nuevos de registro de paciente
    tratamiento_honorifico: row.tratamiento_honorifico ?? null,
    genero: row.genero ?? null,
    direccion: row.direccion ?? null,
  };
  if (incluirPassword) usuario.password_hash = row.password_hash;
  return usuario;
};

async function adjuntarPerfiles(usuario) {
  if (!usuario) return null;
  const [medicos, pacientes] = await Promise.all([
    query(
      `select id, user_id, especialidad, cedula_profesional, created_at
         from medicos where user_id = $1 limit 1`,
      [usuario.id]
    ),
    query(
      `select id, user_id, medico_tratante_id, compartir_con_otros_medicos,
              to_char(fecha_nacimiento, 'YYYY-MM-DD') as fecha_nacimiento,
              telefono_contacto, creado_por, created_at, updated_at, eliminado_en,
              sector_ocupacional, alergias, cirugias
         from pacientes
        where user_id = $1 and eliminado_en is null limit 1`,
      [usuario.id]
    ),
  ]);
  const medico = medicos.rows[0]
    ? {
        ...medicos.rows[0],
        especialidad: medicos.rows[0].especialidad ?? null,
        cedula_profesional: medicos.rows[0].cedula_profesional ?? null,
        created_at: iso(medicos.rows[0].created_at),
      }
    : null;
  const paciente = pacientes.rows[0]
    ? {
        ...pacientes.rows[0],
        fecha_nacimiento: pacientes.rows[0].fecha_nacimiento ?? null,
        telefono_contacto: pacientes.rows[0].telefono_contacto ?? null,
        creado_por: pacientes.rows[0].creado_por ?? null,
        created_at: iso(pacientes.rows[0].created_at),
        updated_at: iso(pacientes.rows[0].updated_at),
        eliminado_en: iso(pacientes.rows[0].eliminado_en),
        sector_ocupacional: pacientes.rows[0].sector_ocupacional ?? null,
        alergias: normalizarJson(pacientes.rows[0].alergias, []),
        cirugias: normalizarJson(pacientes.rows[0].cirugias, []),
      }
    : null;
  return { ...usuario, medico, paciente };
}

// ───────────────────────────── Médicos ─────────────────────────────

function mapMedicoEnriquecido(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    especialidad: row.especialidad ?? null,
    cedula_profesional: row.cedula_profesional ?? null,
    created_at: iso(row.created_at),
    usuario: {
      id: row.user_id,
      email: row.u_email,
      nombre: row.u_nombre,
      telefono: row.u_telefono ?? null,
      rol: row.u_rol,
    },
  };
}

const SQL_MEDICO = `
  select m.id, m.user_id, m.especialidad, m.cedula_profesional, m.created_at,
         u.email as u_email, u.nombre as u_nombre, u.telefono as u_telefono,
         u.rol as u_rol
    from medicos m
    join usuarios u on u.id = m.user_id`;

// ───────────────────────────── Pacientes ─────────────────────────────

function mapPaciente(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    medico_tratante_id: row.medico_tratante_id ?? null,
    compartir_con_otros_medicos: row.compartir_con_otros_medicos,
    fecha_nacimiento: row.fecha_nacimiento ?? null,
    telefono_contacto: row.telefono_contacto ?? null,
    creado_por: row.creado_por ?? null,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    eliminado_en: iso(row.eliminado_en),
    sector_ocupacional: row.sector_ocupacional ?? null,
    alergias: normalizarJson(row.alergias, []),
    cirugias: normalizarJson(row.cirugias, []),
    usuario: {
      id: row.user_id,
      email: row.u_email,
      cedula: row.u_cedula ?? null,
      nombre: row.u_nombre,
      telefono: row.u_telefono ?? null,
      rol: row.u_rol,
      tratamiento_honorifico: row.u_tratamiento_honorifico ?? null,
      genero: row.u_genero ?? null,
      direccion: row.u_direccion ?? null,
    },
    medico_tratante: row.m_id
      ? {
          id: row.m_id,
          user_id: row.m_user_id,
          especialidad: row.m_especialidad ?? null,
          cedula_profesional: row.m_cedula_profesional ?? null,
          created_at: iso(row.m_created_at),
          usuario: {
            id: row.m_user_id,
            email: row.m_email,
            nombre: row.m_nombre,
            telefono: row.m_telefono ?? null,
            rol: row.m_rol,
          },
        }
      : null,
  };
}

const SQL_PACIENTE = `
  select p.id, p.user_id, p.medico_tratante_id, p.compartir_con_otros_medicos,
         to_char(p.fecha_nacimiento, 'YYYY-MM-DD') as fecha_nacimiento,
         p.telefono_contacto, p.creado_por, p.created_at, p.updated_at,
         p.eliminado_en,
         p.sector_ocupacional, p.alergias, p.cirugias,
         u.email as u_email, u.cedula as u_cedula, u.nombre as u_nombre,
         u.telefono as u_telefono, u.rol as u_rol,
         u.tratamiento_honorifico as u_tratamiento_honorifico,
         u.genero as u_genero,
         u.direccion as u_direccion,
         m.id as m_id, m.user_id as m_user_id, m.especialidad as m_especialidad,
         m.cedula_profesional as m_cedula_profesional, m.created_at as m_created_at,
         mu.email as m_email, mu.nombre as m_nombre, mu.telefono as m_telefono,
         mu.rol as m_rol
    from pacientes p
    join usuarios u on u.id = p.user_id
    left join medicos m on m.id = p.medico_tratante_id
    left join usuarios mu on mu.id = m.user_id`;

async function buscarPacientePorId(id) {
  if (!esUUID(id)) return null;
  const { rows } = await query(
    `${SQL_PACIENTE} where p.id = $1 and p.eliminado_en is null`,
    [id]
  );
  return rows[0] ? mapPaciente(rows[0]) : null;
}

// ─────────────────── Historia clínica base (ficha técnica) ───────────────────

function mapHistoriaClinica(row) {
  return {
    id: row.id,
    paciente_id: row.paciente_id,
    tipo_sangre: row.tipo_sangre ?? null,
    alergias: row.alergias ?? null,
    antecedentes_personales: row.antecedentes_personales ?? null,
    antecedentes_familiares: row.antecedentes_familiares ?? null,
    factores_riesgo: normalizarJson(row.factores_riesgo, []),
    actualizado_por: row.actualizado_por ?? null,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

async function buscarHistoriaBase(pacienteId) {
  if (!esUUID(pacienteId)) return null;
  const { rows } = await query(
    `select id, paciente_id, tipo_sangre, alergias,
            antecedentes_personales, antecedentes_familiares,
            factores_riesgo, actualizado_por, created_at, updated_at
       from historia_clinica_base
      where paciente_id = $1`,
    [pacienteId]
  );
  return rows[0] ? mapHistoriaClinica(rows[0]) : null;
}

// ───────────────────────────── Citas ─────────────────────────────

function mapCita(row) {
  return {
    id: row.id,
    medico_id: row.medico_id,
    paciente_id: row.paciente_id ?? null,
    sede_id: row.sede_id,
    fecha_hora: iso(row.fecha_hora),
    duracion_minutos: row.duracion_minutos,
    estado: row.estado,
    hold_expira_en: iso(row.hold_expira_en),
    confirmada_por: row.confirmada_por ?? null,
    confirmada_en: iso(row.confirmada_en),
    motivo_consulta: row.motivo_consulta ?? null,
    creado_por: row.creado_por ?? null,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    eliminado_en: iso(row.eliminado_en),
    sede: {
      id: row.sede_id,
      nombre: row.s_nombre,
      direccion: row.s_direccion ?? null,
      telefono: row.s_telefono ?? null,
      created_at: iso(row.s_created_at),
    },
    medico: {
      id: row.medico_id,
      user_id: row.m_user_id,
      especialidad: row.m_especialidad ?? null,
      cedula_profesional: row.m_cedula_profesional ?? null,
      created_at: iso(row.m_created_at),
      usuario: {
        id: row.m_user_id,
        email: row.mu_email,
        nombre: row.mu_nombre,
        telefono: row.mu_telefono ?? null,
        rol: row.mu_rol,
      },
    },
    paciente:
      row.paciente_id && row.p_user_id
        ? {
            id: row.paciente_id,
            user_id: row.p_user_id,
            medico_tratante_id: row.p_medico_tratante_id ?? null,
            compartir_con_otros_medicos: row.p_compartir,
            fecha_nacimiento: row.p_fecha_nacimiento ?? null,
            telefono_contacto: row.p_telefono_contacto ?? null,
            creado_por: row.p_creado_por ?? null,
            created_at: iso(row.p_created_at),
            updated_at: iso(row.p_updated_at),
            eliminado_en: null,
            medico_tratante: null,
            usuario: {
              id: row.p_user_id,
              email: row.pu_email,
              nombre: row.pu_nombre,
              telefono: row.pu_telefono ?? null,
              rol: row.pu_rol,
            },
          }
        : null,
  };
}

const SQL_CITA = `
  select c.id, c.medico_id, c.paciente_id, c.sede_id, c.fecha_hora,
         c.duracion_minutos, c.estado, c.hold_expira_en, c.confirmada_por,
         c.confirmada_en, c.motivo_consulta, c.creado_por, c.created_at,
         c.updated_at, c.eliminado_en,
         s.nombre as s_nombre, s.direccion as s_direccion,
         s.telefono as s_telefono, s.created_at as s_created_at,
         m.user_id as m_user_id, m.especialidad as m_especialidad,
         m.cedula_profesional as m_cedula_profesional, m.created_at as m_created_at,
         mu.email as mu_email, mu.nombre as mu_nombre, mu.telefono as mu_telefono,
         mu.rol as mu_rol,
         p.user_id as p_user_id, p.medico_tratante_id as p_medico_tratante_id,
         p.compartir_con_otros_medicos as p_compartir,
         to_char(p.fecha_nacimiento, 'YYYY-MM-DD') as p_fecha_nacimiento,
         p.telefono_contacto as p_telefono_contacto, p.creado_por as p_creado_por,
         p.created_at as p_created_at, p.updated_at as p_updated_at,
         pu.email as pu_email, pu.nombre as pu_nombre, pu.telefono as pu_telefono,
         pu.rol as pu_rol
    from citas c
    join sedes s on s.id = c.sede_id
    join medicos m on m.id = c.medico_id
    join usuarios mu on mu.id = m.user_id
    left join pacientes p on p.id = c.paciente_id
    left join usuarios pu on pu.id = p.user_id`;

async function buscarCitaPorId(id) {
  if (!esUUID(id)) return null;
  const { rows } = await query(
    `${SQL_CITA} where c.id = $1 and c.eliminado_en is null`,
    [id]
  );
  return rows[0] ? mapCita(rows[0]) : null;
}

// ───────────────────────────── Tratamientos ─────────────────────────────

function mapTratamiento(row) {
  return {
    id: row.id,
    paciente_id: row.paciente_id,
    medico_id: row.medico_id,
    nombre_tratamiento: row.nombre_tratamiento,
    descripcion: row.descripcion ?? null,
    fecha_inicio: row.fecha_inicio,
    duracion_estimada_texto: row.duracion_estimada_texto ?? null,
    estado: row.estado,
    recomendaciones_proxima_consulta:
      row.recomendaciones_proxima_consulta ?? null,
    creado_por: row.creado_por ?? null,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    eliminado_en: iso(row.eliminado_en),
    paciente: {
      id: row.paciente_id,
      user_id: row.p_user_id,
      compartir_con_otros_medicos: row.p_compartir,
      medico_tratante_id: row.p_medico_tratante_id ?? null,
      fecha_nacimiento: row.p_fecha_nacimiento ?? null,
      usuario: {
        id: row.p_user_id,
        email: row.pu_email,
        nombre: row.pu_nombre,
        telefono: row.pu_telefono ?? null,
        rol: row.pu_rol,
      },
    },
    medico: {
      id: row.medico_id,
      user_id: row.m_user_id,
      especialidad: row.m_especialidad ?? null,
      cedula_profesional: row.m_cedula_profesional ?? null,
      created_at: iso(row.m_created_at),
      usuario: {
        id: row.m_user_id,
        email: row.mu_email,
        nombre: row.mu_nombre,
        telefono: row.mu_telefono ?? null,
        rol: row.mu_rol,
      },
    },
  };
}

const SQL_TRATAMIENTO = `
  select t.id, t.paciente_id, t.medico_id, t.nombre_tratamiento, t.descripcion,
         to_char(t.fecha_inicio, 'YYYY-MM-DD') as fecha_inicio,
         t.duracion_estimada_texto, t.estado, t.recomendaciones_proxima_consulta,
         t.creado_por, t.created_at, t.updated_at, t.eliminado_en,
         p.user_id as p_user_id, p.medico_tratante_id as p_medico_tratante_id,
         p.compartir_con_otros_medicos as p_compartir,
         to_char(p.fecha_nacimiento, 'YYYY-MM-DD') as p_fecha_nacimiento,
         pu.email as pu_email, pu.nombre as pu_nombre, pu.telefono as pu_telefono,
         pu.rol as pu_rol,
         m.user_id as m_user_id, m.especialidad as m_especialidad,
         m.cedula_profesional as m_cedula_profesional, m.created_at as m_created_at,
         mu.email as mu_email, mu.nombre as mu_nombre, mu.telefono as mu_telefono,
         mu.rol as mu_rol
    from tratamientos t
    join pacientes p on p.id = t.paciente_id
    join usuarios pu on pu.id = p.user_id
    join medicos m on m.id = t.medico_id
    join usuarios mu on mu.id = m.user_id`;

async function buscarTratamientoPorId(id) {
  if (!esUUID(id)) return null;
  const { rows } = await query(
    `${SQL_TRATAMIENTO} where t.id = $1 and t.eliminado_en is null`,
    [id]
  );
  return rows[0] ? mapTratamiento(rows[0]) : null;
}

// ───────────────────────────── Documentos ─────────────────────────────

function mapDocumento(row) {
  return {
    id: row.id,
    paciente_id: row.paciente_id,
    subido_por: row.subido_por,
    tipo: row.tipo,
    url: row.url,
    nombre_archivo: row.nombre_archivo,
    fecha: row.fecha,
    creado_por: row.creado_por ?? null,
    created_at: iso(row.created_at),
    eliminado_en: iso(row.eliminado_en),
    paciente: {
      id: row.paciente_id,
      user_id: row.p_user_id,
      nombre: row.u_nombre,
      email: row.u_email,
      usuario: {
        id: row.p_user_id,
        email: row.u_email,
        nombre: row.u_nombre,
        telefono: row.u_telefono ?? null,
        rol: row.u_rol,
      },
    },
    subido_por_usuario:
      row.subido_por && row.su_email !== null
        ? {
            id: row.subido_por,
            email: row.su_email,
            nombre: row.su_nombre,
            telefono: row.su_telefono ?? null,
            rol: row.su_rol,
          }
        : null,
  };
}

const SQL_DOCUMENTO = `
  select d.id, d.paciente_id, d.subido_por, d.tipo, d.url, d.nombre_archivo,
         to_char(d.fecha, 'YYYY-MM-DD') as fecha, d.creado_por, d.created_at,
         d.eliminado_en,
         p.user_id as p_user_id,
         u.email as u_email, u.nombre as u_nombre, u.telefono as u_telefono,
         u.rol as u_rol,
         su.email as su_email, su.nombre as su_nombre,
         su.telefono as su_telefono, su.rol as su_rol
    from documentos_clinicos d
    join pacientes p on p.id = d.paciente_id
    join usuarios u on u.id = p.user_id
    left join usuarios su on su.id = d.subido_por`;

// ───────────────────────────── Estudios / laboratorio ─────────────────────────────

function mapTipoEstudio(row) {
  const precio =
    row.precio === null || row.precio === undefined || row.precio === ''
      ? null
      : Number(row.precio);
  return {
    id: row.id,
    nombre: row.nombre,
    categoria: row.categoria,
    definicion_campos: normalizarJson(row.definicion_campos, []),
    visible_para_paciente_default: row.visible_para_paciente_default ?? true,
    precio: Number.isFinite(precio) ? precio : null,
    mostrar_publico: row.mostrar_publico ?? true,
    activo: row.activo,
    created_at: iso(row.created_at),
  };
}

function mapEstudio(row) {
  return {
    id: row.id,
    paciente_id: row.paciente_id,
    medico_id: row.medico_id,
    tipo_estudio_id: row.tipo_estudio_id,
    fecha: row.fecha,
    estado: row.estado,
    valores: normalizarJson(row.valores, {}),
    visible_para_paciente: row.visible_para_paciente ?? true,
    creado_por: row.creado_por ?? null,
    modificado_por: row.modificado_por ?? null,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    eliminado_en: iso(row.eliminado_en),
    tipo: {
      id: row.tipo_estudio_id,
      nombre: row.t_nombre,
      categoria: row.t_categoria,
      definicion_campos: normalizarJson(row.t_definicion_campos, []),
      visible_para_paciente_default: row.t_visible_default ?? true,
      activo: row.t_activo,
      created_at: iso(row.t_created_at),
    },
    paciente: {
      id: row.paciente_id,
      user_id: row.p_user_id,
      medico_tratante_id: row.p_medico_tratante_id ?? null,
      compartir_con_otros_medicos: row.p_compartir,
      fecha_nacimiento: row.p_fecha_nacimiento ?? null,
      usuario: {
        id: row.p_user_id,
        email: row.pu_email,
        nombre: row.pu_nombre,
        telefono: row.pu_telefono ?? null,
        rol: row.pu_rol,
      },
    },
    solicitante: {
      id: row.medico_id,
      user_id: row.m_user_id,
      especialidad: row.m_especialidad ?? null,
      cedula_profesional: row.m_cedula_profesional ?? null,
      created_at: iso(row.m_created_at),
      usuario: {
        id: row.m_user_id,
        email: row.mu_email,
        nombre: row.mu_nombre,
        telefono: row.mu_telefono ?? null,
        rol: row.mu_rol,
      },
    },
  };
}

const SQL_ESTUDIO = `
  select e.id, e.paciente_id, e.medico_id, e.tipo_estudio_id,
         to_char(e.fecha, 'YYYY-MM-DD') as fecha, e.estado, e.valores,
         e.visible_para_paciente,
         e.creado_por, e.modificado_por, e.created_at, e.updated_at,
         e.eliminado_en,
         t.nombre as t_nombre, t.categoria as t_categoria,
         t.definicion_campos as t_definicion_campos, t.activo as t_activo,
         t.visible_para_paciente_default as t_visible_default,
         t.created_at as t_created_at,
         p.user_id as p_user_id, p.medico_tratante_id as p_medico_tratante_id,
         p.compartir_con_otros_medicos as p_compartir,
         to_char(p.fecha_nacimiento, 'YYYY-MM-DD') as p_fecha_nacimiento,
         pu.email as pu_email, pu.nombre as pu_nombre, pu.telefono as pu_telefono,
         pu.rol as pu_rol,
         m.user_id as m_user_id, m.especialidad as m_especialidad,
         m.cedula_profesional as m_cedula_profesional, m.created_at as m_created_at,
         mu.email as mu_email, mu.nombre as mu_nombre, mu.telefono as mu_telefono,
         mu.rol as mu_rol
    from estudios e
    join tipos_estudio t on t.id = e.tipo_estudio_id
    join pacientes p on p.id = e.paciente_id
    join usuarios pu on pu.id = p.user_id
    join medicos m on m.id = e.medico_id
    join usuarios mu on mu.id = m.user_id`;

async function buscarEstudioPorId(id) {
  if (!esUUID(id)) return null;
  const { rows } = await query(
    `${SQL_ESTUDIO} where e.id = $1 and e.eliminado_en is null`,
    [id]
  );
  return rows[0] ? mapEstudio(rows[0]) : null;
}

async function buscarTipoEstudioPorId(id) {
  if (!esUUID(id)) return null;
  const { rows } = await query('select * from tipos_estudio where id = $1', [
    id,
  ]);
  return rows[0] ? mapTipoEstudio(rows[0]) : null;
}

// ───────────────────────────── Citas de laboratorio ─────────────────────────────

function mapCitaLaboratorio(row) {
  return {
    id: row.id,
    paciente_id: row.paciente_id,
    fecha: row.fecha,
    estado: row.estado,
    creado_por: row.creado_por ?? null,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    eliminado_en: iso(row.eliminado_en),
    paciente: {
      id: row.paciente_id,
      user_id: row.p_user_id,
      usuario: {
        id: row.p_user_id,
        email: row.pu_email,
        cedula: row.pu_cedula ?? null,
        nombre: row.pu_nombre,
        telefono: row.pu_telefono ?? null,
        rol: row.pu_rol,
      },
    },
  };
}

const SQL_CITA_LABORATORIO = `
  select cl.id, cl.paciente_id, to_char(cl.fecha, 'YYYY-MM-DD') as fecha,
         cl.estado, cl.creado_por, cl.created_at, cl.updated_at,
         cl.eliminado_en,
         p.user_id as p_user_id,
         pu.email as pu_email, pu.cedula as pu_cedula, pu.nombre as pu_nombre,
         pu.telefono as pu_telefono, pu.rol as pu_rol
    from citas_laboratorio cl
    join pacientes p on p.id = cl.paciente_id
    join usuarios pu on pu.id = p.user_id`;

async function buscarCitaLaboratorioPorId(id) {
  if (!esUUID(id)) return null;
  const { rows } = await query(
    `${SQL_CITA_LABORATORIO} where cl.id = $1 and cl.eliminado_en is null`,
    [id]
  );
  return rows[0] ? mapCitaLaboratorio(rows[0]) : null;
}

// ───────────────────────────── Chat ─────────────────────────────

function mapMensaje(row) {
  return {
    id: row.id,
    conversacion_id: row.conversacion_id,
    autor_id: row.autor_id,
    autor_rol: row.autor_rol,
    contenido: row.contenido,
    leido: row.leido,
    created_at: iso(row.created_at),
    autor: {
      id: row.autor_id,
      nombre: row.autor_nombre,
      rol: row.autor_usuario_rol,
    },
  };
}

const SQL_MENSAJE = `
  select m.id, m.conversacion_id, m.autor_id, m.autor_rol, m.contenido,
         m.leido, m.created_at,
         u.nombre as autor_nombre, u.rol as autor_usuario_rol
    from mensajes m
    join usuarios u on u.id = m.autor_id`;

async function buscarMensajePorId(id) {
  if (!esUUID(id)) return null;
  const { rows } = await query(`${SQL_MENSAJE} where m.id = $1`, [id]);
  return rows[0] ? mapMensaje(rows[0]) : null;
}

function mapConversacion(row) {
  return {
    id: row.id,
    paciente_id: row.paciente_id,
    medico_id: row.medico_id,
    estado: row.estado,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    paciente: {
      id: row.paciente_id,
      user_id: row.p_user_id,
      usuario: {
        id: row.p_user_id,
        email: row.pu_email,
        nombre: row.pu_nombre,
        telefono: row.pu_telefono ?? null,
        rol: row.pu_rol,
      },
    },
    medico: {
      id: row.medico_id,
      user_id: row.m_user_id,
      especialidad: row.m_especialidad ?? null,
      cedula_profesional: row.m_cedula_profesional ?? null,
      created_at: iso(row.m_created_at),
      usuario: {
        id: row.m_user_id,
        email: row.mu_email,
        nombre: row.mu_nombre,
        telefono: row.mu_telefono ?? null,
        rol: row.mu_rol,
      },
    },
    ultimo_mensaje: row.um_id
      ? {
          id: row.um_id,
          conversacion_id: row.id,
          autor_id: row.um_autor_id,
          autor_rol: row.um_autor_rol,
          contenido: row.um_contenido,
          leido: row.um_leido,
          created_at: iso(row.um_created_at),
        }
      : null,
    no_leidos: Number(row.no_leidos ?? 0),
  };
}

const SQL_CONVERSACION = `
  select c.id, c.paciente_id, c.medico_id, c.estado, c.created_at, c.updated_at,
         p.user_id as p_user_id,
         pu.email as pu_email, pu.nombre as pu_nombre, pu.telefono as pu_telefono,
         pu.rol as pu_rol,
         m.user_id as m_user_id, m.especialidad as m_especialidad,
         m.cedula_profesional as m_cedula_profesional, m.created_at as m_created_at,
         mu.email as mu_email, mu.nombre as mu_nombre, mu.telefono as mu_telefono,
         mu.rol as mu_rol,
         um.id as um_id, um.autor_id as um_autor_id, um.autor_rol as um_autor_rol,
         um.contenido as um_contenido, um.leido as um_leido,
         um.created_at as um_created_at,
         (select count(*)
            from mensajes mm
           where mm.conversacion_id = c.id
             and mm.autor_id <> $1
             and mm.leido = false)::int as no_leidos
    from conversaciones c
    join pacientes p on p.id = c.paciente_id
    join usuarios pu on pu.id = p.user_id
    join medicos m on m.id = c.medico_id
    join usuarios mu on mu.id = m.user_id
    left join lateral (
      select mm.id, mm.autor_id, mm.autor_rol, mm.contenido, mm.leido, mm.created_at
        from mensajes mm
       where mm.conversacion_id = c.id
       order by mm.created_at desc, mm.id desc
       limit 1
    ) um on true`;

async function buscarConversacionPorId(id, viewerId = null) {
  if (!esUUID(id)) return null;
  const { rows } = await query(
    `${SQL_CONVERSACION} where c.id = $2`,
    [viewerId, id]
  );
  return rows[0] ? mapConversacion(rows[0]) : null;
}

async function buscarConversacionPorPar(pacienteId, medicoId, viewerId = null) {
  if (!esUUID(pacienteId) || !esUUID(medicoId)) return null;
  const { rows } = await query(
    `${SQL_CONVERSACION} where c.paciente_id = $2 and c.medico_id = $3 limit 1`,
    [viewerId, pacienteId, medicoId]
  );
  return rows[0] ? mapConversacion(rows[0]) : null;
}

// ───────────────────── Agenda: disponibilidad, bloqueos, notificaciones ─────────────────────

function mapDisponibilidad(row) {
  return {
    id: row.id,
    medico_id: row.medico_id,
    sede_id: row.sede_id,
    dia_semana: row.dia_semana ?? null,
    fecha_especifica: row.fecha_especifica ?? null,
    hora_inicio: row.hora_inicio,
    hora_fin: row.hora_fin,
    duracion_slot_minutos: row.duracion_slot_minutos,
    created_at: iso(row.created_at),
  };
}

function mapBloqueo(row) {
  return {
    id: row.id,
    medico_id: row.medico_id,
    fecha_inicio: row.fecha_inicio,
    fecha_fin: row.fecha_fin,
    motivo: row.motivo ?? null,
    creado_por: row.creado_por ?? null,
    created_at: iso(row.created_at),
  };
}

function mapNotificacion(row) {
  return {
    id: row.id,
    usuario_id: row.usuario_id,
    tipo: row.tipo,
    titulo: row.titulo,
    mensaje: row.mensaje ?? null,
    data: normalizarJson(row.data, {}),
    leida: row.leida === true,
    created_at: iso(row.created_at),
  };
}

// ────────────────────── Composición corporal ──────────────────────

const CAMPOS_NUMERICOS_CC = CAMPOS_COMPOSICION.filter(
  (campo) => campo.tipo !== 'texto'
).map((campo) => campo.clave);
const CAMPOS_TEXTO_CC = CAMPOS_COMPOSICION.filter(
  (campo) => campo.tipo === 'texto'
).map((campo) => campo.clave);
const CAMPOS_DATOS_CC = CAMPOS_COMPOSICION.map((campo) => campo.clave);

const SQL_MEDICION_CC = `
  select m.id, m.paciente_id, to_char(m.fecha, 'YYYY-MM-DD') as fecha,
         ${CAMPOS_DATOS_CC.map((clave) => `m.${clave}`).join(', ')},
         m.evaluaciones_escala,
         m.notas, m.origen, m.registrado_por,
         u.nombre as registrado_por_nombre,
         m.actualizado_por, m.created_at, m.updated_at, m.eliminado_en
    from mediciones_composicion_corporal m
    left join usuarios u on u.id = m.registrado_por`;

function mapMedicionComposicion(row) {
  if (!row) return null;
  const medicion = {
    id: row.id,
    paciente_id: row.paciente_id,
    fecha: row.fecha,
  };
  for (const clave of CAMPOS_NUMERICOS_CC) {
    const valor = row[clave];
    medicion[clave] =
      valor === null || valor === undefined || valor === '' ? null : Number(valor);
  }
  for (const clave of CAMPOS_TEXTO_CC) {
    medicion[clave] = row[clave] ?? null;
  }
  medicion.evaluaciones_escala = normalizarJson(row.evaluaciones_escala, null);
  medicion.notas = row.notas ?? null;
  medicion.origen = row.origen ?? 'manual';
  medicion.registrado_por = row.registrado_por ?? null;
  medicion.registrado_por_nombre = row.registrado_por_nombre ?? null;
  medicion.actualizado_por = row.actualizado_por ?? null;
  medicion.created_at = iso(row.created_at);
  medicion.updated_at = iso(row.updated_at);
  medicion.eliminado_en = iso(row.eliminado_en);
  return medicion;
}

async function buscarMedicionComposicionPorId(id) {
  if (!esUUID(id)) return null;
  const { rows } = await query(
    `${SQL_MEDICION_CC} where m.id = $1 and m.eliminado_en is null`,
    [id]
  );
  return rows[0] ? mapMedicionComposicion(rows[0]) : null;
}

// ───────────────────────────── Repositorio ─────────────────────────────

export const postgresRepo = {
  auth: {
    async buscarUsuarioPorEmail(email) {
      const { rows } = await query(
        `select id, email, cedula, password_hash, nombre, rol, telefono,
                cuenta_activada, token_version, activo, es_admin,
                notificaciones_push_estado, created_at
           from usuarios
          where lower(email) = lower($1)
          limit 1`,
        [email]
      );
      if (!rows[0]) return null;
      return adjuntarPerfiles(mapUsuario(rows[0], true));
    },

    async buscarUsuarioPorCedula(cedula) {
      const { rows } = await query(
        `select id, email, cedula, password_hash, nombre, rol, telefono,
                cuenta_activada, token_version, activo, es_admin,
                notificaciones_push_estado, created_at
           from usuarios
          where upper(cedula) = $1
          limit 1`,
        [normalizarCedula(cedula)]
      );
      if (!rows[0]) return null;
      return adjuntarPerfiles(mapUsuario(rows[0], true));
    },

    async buscarUsuarioPorIdentificador(identificador) {
      const texto = String(identificador ?? '').trim();
      if (!texto) return null;
      if (texto.includes('@')) return postgresRepo.auth.buscarUsuarioPorEmail(texto);
      return postgresRepo.auth.buscarUsuarioPorCedula(texto);
    },

    async buscarUsuarioPorId(id) {
      if (!esUUID(id)) return null;
      const { rows } = await query(
        `select id, email, cedula, nombre, rol, telefono, cuenta_activada,
                token_version, activo, es_admin, notificaciones_push_estado,
                created_at
           from usuarios where id = $1`,
        [id]
      );
      if (!rows[0]) return null;
      return adjuntarPerfiles(mapUsuario(rows[0]));
    },

    async existeEmail(email) {
      const { rows } = await query(
        'select 1 from usuarios where lower(email) = lower($1) limit 1',
        [email]
      );
      return rows.length > 0;
    },

    async existeCedula(cedula) {
      const { rows } = await query(
        'select 1 from usuarios where upper(cedula) = $1 limit 1',
        [normalizarCedula(cedula)]
      );
      return rows.length > 0;
    },

    /** Busca un usuario por cédula que aún no haya activado su cuenta. */
    async buscarUsuarioPorCedulaSinActivar(cedula) {
      const { rows } = await query(
        `select id, email, cedula, password_hash, nombre, rol, telefono,
                cuenta_activada, token_version, activo, es_admin,
                notificaciones_push_estado, created_at
           from usuarios
          where upper(cedula) = $1
            and cuenta_activada = false
          limit 1`,
        [normalizarCedula(cedula)]
      );
      if (!rows[0]) return null;
      return adjuntarPerfiles(mapUsuario(rows[0], true));
    },

    /**
     * Activa la cuenta de un paciente pre-registrado:
     * define password_hash, agrega email si faltaba y marca cuenta_activada = true.
     */
    async activarCuenta(usuarioId, datos) {
      if (!esUUID(usuarioId)) return null;
      const sets = [];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      sets.push(`password_hash = ${add(datos.password_hash)}`);
      sets.push(`cuenta_activada = true`);
      if (datos.email !== undefined) {
        sets.push(`email = ${add(datos.email)}`);
      }
      const { rows } = await query(
        `update usuarios
           set ${sets.join(', ')}
         where id = ${add(usuarioId)}
           and cuenta_activada = false
         returning id, email, cedula, password_hash, nombre, rol, telefono,
                   cuenta_activada, token_version, activo, es_admin,
                   notificaciones_push_estado, created_at`,
        params
      );
      if (!rows[0]) return null;
      return adjuntarPerfiles(mapUsuario(rows[0], true));
    },

    /**
     * Crea un usuario de paciente en pre-registro (sin contraseña,
     * cuenta no activada). Usado por staff/médico en /pacientes/pre-registro.
     */
    async crearUsuarioPreRegistro(datos) {
      const { rows } = await query(
        `insert into usuarios
           (email, cedula, password_hash, rol, nombre, telefono,
            cuenta_activada, activo)
         values ($1, $2, null, 'paciente', $3, $4, false, true)
         returning id, email, cedula, nombre, rol, telefono,
                   cuenta_activada, token_version, activo, es_admin,
                   notificaciones_push_estado, created_at`,
        [
          datos.email ?? null,
          datos.cedula,
          datos.nombre,
          datos.telefono ?? null,
        ]
      );
      return adjuntarPerfiles(mapUsuario(rows[0]));
    },

    async crearUsuario(datos) {
      const { rows } = await query(
        `insert into usuarios
           (email, cedula, password_hash, rol, nombre, telefono,
            cuenta_activada, activo)
         values ($1, $2, $3, $4, $5, $6, true, $7)
         returning id, email, cedula, nombre, rol, telefono, cuenta_activada,
                   token_version, activo, es_admin, notificaciones_push_estado,
                   created_at`,
        [
          datos.email,
          datos.cedula ?? null,
          datos.password_hash,
          datos.rol,
          datos.nombre,
          datos.telefono ?? null,
          datos.activo ?? true,
        ]
      );
      return adjuntarPerfiles(mapUsuario(rows[0]));
    },

    async crearMedico(datos) {
      const insertado = await query(
        `insert into medicos (user_id, especialidad, cedula_profesional)
         values ($1, $2, $3) returning id`,
        [datos.user_id, datos.especialidad ?? null, datos.cedula_profesional ?? null]
      );
      await query(
        `insert into medico_sede (medico_id, sede_id)
         select $1, id from sedes order by created_at asc limit 1
         on conflict (medico_id, sede_id) do nothing`,
        [insertado.rows[0].id]
      );
      const { rows } = await query(`${SQL_MEDICO} where m.id = $1`, [
        insertado.rows[0].id,
      ]);
      return rows[0] ? mapMedicoEnriquecido(rows[0]) : null;
    },

    async listarUsuarios({ rol } = {}) {
      const params = [];
      let where = '';
      if (rol) {
        params.push(rol);
        where = 'where rol = $1';
      }
      const { rows } = await query(
        `select id, email, cedula, nombre, rol, telefono, cuenta_activada,
                token_version, activo, es_admin, notificaciones_push_estado,
                created_at
           from usuarios
           ${where}
          order by rol asc, nombre asc`,
        params
      );
      return Promise.all(
        rows.map((row) => adjuntarPerfiles(mapUsuario(row)))
      );
    },

    async actualizarUsuario(id, campos) {
      if (!esUUID(id)) return null;
      const sets = [];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      if (campos.activo !== undefined) {
        sets.push(`activo = ${add(Boolean(campos.activo))}`);
      }
      if (campos.notificaciones_push_estado !== undefined) {
        sets.push(
          `notificaciones_push_estado = ${add(campos.notificaciones_push_estado)}`
        );
      }
      if (!sets.length) {
        const usuario = await postgresRepo.auth.buscarUsuarioPorId(id);
        return usuario;
      }
      const { rows } = await query(
        `update usuarios set ${sets.join(', ')}
          where id = ${add(id)}
          returning id, email, cedula, nombre, rol, telefono, cuenta_activada,
                    token_version, activo, es_admin, notificaciones_push_estado,
                    created_at`,
        params
      );
      return rows[0] ? adjuntarPerfiles(mapUsuario(rows[0])) : null;
    },

    async incrementarTokenVersion(id) {
      if (!esUUID(id)) return null;
      const { rows } = await query(
        `update usuarios
            set token_version = token_version + 1
          where id = $1
          returning id, email, cedula, nombre, rol, telefono, cuenta_activada,
                    token_version, activo, es_admin, notificaciones_push_estado,
                    created_at`,
        [id]
      );
      return rows[0] ? adjuntarPerfiles(mapUsuario(rows[0])) : null;
    },
  },

  medicos: {
    async listar() {
      const { rows } = await query(
        `select m.id, m.user_id, m.especialidad, m.cedula_profesional, m.created_at,
                u.email as u_email, u.nombre as u_nombre, u.telefono as u_telefono,
                u.rol as u_rol,
                (select count(*)::int
                   from pacientes p
                  where p.medico_tratante_id = m.id
                    and p.eliminado_en is null) as pacientes_count,
                coalesce(
                  (select json_agg(json_build_object('id', s.id, 'nombre', s.nombre)
                                   order by s.nombre)
                     from medico_sede ms
                     join sedes s on s.id = ms.sede_id
                    where ms.medico_id = m.id),
                  '[]'::json
                ) as sedes
           from medicos m
           join usuarios u on u.id = m.user_id
          order by u.nombre asc`
      );
      return rows.map((row) => ({
        medico: mapMedicoEnriquecido(row),
        pacientes: row.pacientes_count,
        sede: normalizarJson(row.sedes, []),
      }));
    },

    async buscarPorId(id) {
      if (!esUUID(id)) return null;
      const { rows } = await query(`${SQL_MEDICO} where m.id = $1`, [id]);
      return rows[0] ? mapMedicoEnriquecido(rows[0]) : null;
    },

    async buscarPorUsuario(usuarioId) {
      if (!esUUID(usuarioId)) return null;
      const { rows } = await query(`${SQL_MEDICO} where m.user_id = $1 limit 1`, [
        usuarioId,
      ]);
      return rows[0] ? mapMedicoEnriquecido(rows[0]) : null;
    },

    async existe(id) {
      if (!esUUID(id)) return false;
      const { rows } = await query('select 1 from medicos where id = $1 limit 1', [
        id,
      ]);
      return rows.length > 0;
    },

    async primero() {
      const { rows } = await query(
        `${SQL_MEDICO} order by m.created_at asc limit 1`
      );
      return rows[0] ? mapMedicoEnriquecido(rows[0]) : null;
    },

    async sedePrincipal(medicoId) {
      if (!esUUID(medicoId)) return null;
      const { rows } = await query(
        `select sede_id from medico_sede
          where medico_id = $1
          order by sede_id asc
          limit 1`,
        [medicoId]
      );
      if (rows[0]) return rows[0].sede_id;
      const { rows: sedes } = await query(
        'select id from sedes order by created_at asc limit 1'
      );
      return sedes[0]?.id ?? null;
    },
  },

  pacientes: {
    async visiblesPara(usuario) {
      if (!usuario) return [];
      let where = 'p.eliminado_en is null';
      let params = [];
      if (usuario.rol === 'staff') {
        // Todos los pacientes activos.
      } else if (usuario.rol === 'paciente') {
        where += ' and p.user_id = $1';
        params = [usuario.id];
      } else if (usuario.rol === 'medico') {
        const medicoId = usuario.medico?.id;
        if (!medicoId) return [];
        where +=
          ' and (p.medico_tratante_id = $1 or p.compartir_con_otros_medicos = true)';
        params = [medicoId];
      } else {
        return [];
      }
      const { rows } = await query(
        `${SQL_PACIENTE} where ${where} order by u.nombre asc`,
        params
      );
      return rows.map(mapPaciente);
    },

    async buscarPorId(id) {
      return buscarPacientePorId(id);
    },

    async buscarPorUsuario(usuarioId) {
      if (!esUUID(usuarioId)) return null;
      const { rows } = await query(
        `${SQL_PACIENTE} where p.user_id = $1 and p.eliminado_en is null limit 1`,
        [usuarioId]
      );
      return rows[0] ? mapPaciente(rows[0]) : null;
    },

    async crear({ usuario, usuarioId, paciente }) {
      const pacienteId = await withTransaction(async (client) => {
        let nuevoUsuarioId = usuarioId ?? null;
        if (!nuevoUsuarioId) {
          const nuevoUsuario = await client.query(
            `insert into usuarios
               (email, cedula, password_hash, rol, nombre, telefono,
                tratamiento_honorifico, genero, direccion,
                cuenta_activada, activo)
             values ($1, $2, $3, 'paciente', $4, $5, $6, $7, $8, true, true)
             returning id`,
            [
              usuario.email,
              usuario.cedula ?? null,
              usuario.password_hash,
              usuario.nombre,
              usuario.telefono ?? null,
              usuario.tratamiento_honorifico ?? null,
              usuario.genero ?? null,
              usuario.direccion ?? null,
            ]
          );
          nuevoUsuarioId = nuevoUsuario.rows[0].id;
        }
        const nuevoPaciente = await client.query(
          `insert into pacientes
             (user_id, medico_tratante_id, compartir_con_otros_medicos,
              fecha_nacimiento, telefono_contacto, creado_por,
              sector_ocupacional, alergias, cirugias)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           returning id`,
          [
            nuevoUsuarioId,
            paciente.medico_tratante_id ?? null,
            Boolean(paciente.compartir_con_otros_medicos),
            paciente.fecha_nacimiento
              ? fechaDiaSQL(paciente.fecha_nacimiento)
              : null,
            paciente.telefono_contacto ?? usuario?.telefono ?? null,
            paciente.creado_por ?? null,
            paciente.sector_ocupacional ?? null,
            JSON.stringify(paciente.alergias ?? []),
            JSON.stringify(paciente.cirugias ?? []),
          ]
        );
        return nuevoPaciente.rows[0].id;
      });
      return postgresRepo.pacientes.buscarPorId(pacienteId);
    },

    async actualizar(id, campos) {
      if (!esUUID(id)) return null;
      const userTelefono =
        campos.telefono_contacto !== undefined
          ? campos.telefono_contacto || null
          : undefined;
      const actualizado = await withTransaction(async (client) => {
        const sets = [];
        const params = [];
        let idx = 1;
        if (campos.medico_tratante_id !== undefined) {
          sets.push(`medico_tratante_id = $${idx++}`);
          params.push(campos.medico_tratante_id || null);
        }
        if (campos.compartir_con_otros_medicos !== undefined) {
          sets.push(`compartir_con_otros_medicos = $${idx++}`);
          params.push(Boolean(campos.compartir_con_otros_medicos));
        }
        if (campos.fecha_nacimiento !== undefined) {
          sets.push(`fecha_nacimiento = $${idx++}`);
          params.push(
            campos.fecha_nacimiento ? fechaDiaSQL(campos.fecha_nacimiento) : null
          );
        }
        if (campos.telefono_contacto !== undefined) {
          sets.push(`telefono_contacto = $${idx++}`);
          params.push(userTelefono);
        }
        sets.push('updated_at = now()');
        params.push(id);
        const { rows } = await client.query(
          `update pacientes set ${sets.join(', ')}
            where id = $${idx} and eliminado_en is null
            returning user_id`,
          params
        );
        if (!rows[0]) return null;
        if (userTelefono !== undefined) {
          await client.query('update usuarios set telefono = $1 where id = $2', [
            userTelefono,
            rows[0].user_id,
          ]);
        }
        return rows[0].user_id;
      });
      if (!actualizado) return null;
      return postgresRepo.pacientes.buscarPorId(id);
    },

    async buscarHistoriaClinica(pacienteId) {
      return buscarHistoriaBase(pacienteId);
    },

    async guardarHistoriaClinica(pacienteId, datos, usuarioId) {
      if (!esUUID(pacienteId)) return null;
      const { rows } = await query(
        `insert into historia_clinica_base
           (paciente_id, tipo_sangre, alergias, antecedentes_personales,
            antecedentes_familiares, factores_riesgo, actualizado_por)
         values ($1, $2, $3, $4, $5, $6::jsonb, $7)
         on conflict (paciente_id) do update
            set tipo_sangre = excluded.tipo_sangre,
                alergias = excluded.alergias,
                antecedentes_personales = excluded.antecedentes_personales,
                antecedentes_familiares = excluded.antecedentes_familiares,
                factores_riesgo = excluded.factores_riesgo,
                actualizado_por = excluded.actualizado_por,
                updated_at = now()
          returning id`,
        [
          pacienteId,
          datos.tipo_sangre ?? null,
          datos.alergias ?? null,
          datos.antecedentes_personales ?? null,
          datos.antecedentes_familiares ?? null,
          JSON.stringify(datos.factores_riesgo ?? []),
          usuarioId ?? null,
        ]
      );
      if (!rows[0]) return null;
      return buscarHistoriaBase(pacienteId);
    },
  },

  configuracion: {
    async obtener(clave, porDefecto = null) {
      const { rows } = await query(
        'select valor from configuracion where clave = $1',
        [clave]
      );
      if (!rows[0]) return porDefecto;
      return rows[0].valor ?? porDefecto;
    },

    async guardar(clave, valor) {
      await query(
        `insert into configuracion (clave, valor)
         values ($1, $2::jsonb)
         on conflict (clave) do update set valor = excluded.valor`,
        [clave, JSON.stringify(valor)]
      );
      return valor;
    },
  },

  disponibilidad: {
    async listarPlantilla(medicoId) {
      if (!esUUID(medicoId)) return [];
      const { rows } = await query(
        `select id, medico_id, sede_id, dia_semana,
                to_char(fecha_especifica, 'YYYY-MM-DD') as fecha_especifica,
                to_char(hora_inicio, 'HH24:MI') as hora_inicio,
                to_char(hora_fin, 'HH24:MI') as hora_fin,
                duracion_slot_minutos, created_at
           from disponibilidad
          where medico_id = $1 and dia_semana is not null
          order by dia_semana asc, hora_inicio asc`,
        [medicoId]
      );
      return rows.map(mapDisponibilidad);
    },

    async reemplazarPlantilla(medicoId, { sedeId, bloques }) {
      if (!esUUID(medicoId)) return [];
      await withTransaction(async (client) => {
        await client.query(
          'delete from disponibilidad where medico_id = $1 and dia_semana is not null',
          [medicoId]
        );
        for (const bloque of bloques) {
          await client.query(
            `insert into disponibilidad
               (medico_id, sede_id, dia_semana, fecha_especifica, hora_inicio,
                hora_fin, duracion_slot_minutos)
             values ($1, $2, $3, null, $4::time, $5::time, $6)`,
            [
              medicoId,
              bloque.sede_id ?? sedeId,
              bloque.dia_semana,
              bloque.hora_inicio,
              bloque.hora_fin,
              bloque.duracion_slot_minutos,
            ]
          );
        }
      });
      return postgresRepo.disponibilidad.listarPlantilla(medicoId);
    },
  },

  agendaBloqueos: {
    async listar({ medicoId } = {}) {
      const where = ['1 = 1'];
      const params = [];
      if (medicoId) {
        if (!esUUID(medicoId)) return [];
        params.push(medicoId);
        where.push(`medico_id = $${params.length}`);
      }
      const { rows } = await query(
        `select id, medico_id,
                to_char(fecha_inicio, 'YYYY-MM-DD') as fecha_inicio,
                to_char(fecha_fin, 'YYYY-MM-DD') as fecha_fin,
                motivo, creado_por, created_at
           from agenda_bloqueos
          where ${where.join(' and ')}
          order by fecha_inicio desc, fecha_fin desc`,
        params
      );
      return rows.map(mapBloqueo);
    },

    async buscarPorId(id) {
      if (!esUUID(id)) return null;
      const { rows } = await query(
        `select id, medico_id,
                to_char(fecha_inicio, 'YYYY-MM-DD') as fecha_inicio,
                to_char(fecha_fin, 'YYYY-MM-DD') as fecha_fin,
                motivo, creado_por, created_at
           from agenda_bloqueos where id = $1`,
        [id]
      );
      return rows[0] ? mapBloqueo(rows[0]) : null;
    },

    async crear(datos) {
      const { rows } = await query(
        `insert into agenda_bloqueos
           (medico_id, fecha_inicio, fecha_fin, motivo, creado_por)
         values ($1, $2::date, $3::date, $4, $5)
         returning id`,
        [
          datos.medico_id,
          fechaDiaSQL(datos.fecha_inicio),
          fechaDiaSQL(datos.fecha_fin),
          datos.motivo ?? null,
          datos.creado_por ?? null,
        ]
      );
      return postgresRepo.agendaBloqueos.buscarPorId(rows[0].id);
    },

    async eliminar(id) {
      if (!esUUID(id)) return false;
      const { rowCount } = await query(
        'delete from agenda_bloqueos where id = $1',
        [id]
      );
      return rowCount > 0;
    },
  },

  notificaciones: {
    async crear(datos) {
      const { rows } = await query(
        `insert into notificaciones (usuario_id, tipo, titulo, mensaje, data)
         values ($1, $2, $3, $4, $5::jsonb)
         returning id, usuario_id, tipo, titulo, mensaje, data, leida, created_at`,
        [
          datos.usuario_id,
          datos.tipo,
          datos.titulo,
          datos.mensaje ?? null,
          JSON.stringify(datos.data ?? {}),
        ]
      );
      return mapNotificacion(rows[0]);
    },

    async listarParaUsuario(usuarioId, { limite = 100 } = {}) {
      if (!esUUID(usuarioId)) return [];
      const { rows } = await query(
        `select id, usuario_id, tipo, titulo, mensaje, data, leida, created_at
           from notificaciones
          where usuario_id = $1
          order by created_at desc
          limit $2`,
        [usuarioId, limite]
      );
      return rows.map(mapNotificacion);
    },

    async contarNoLeidas(usuarioId) {
      if (!esUUID(usuarioId)) return 0;
      const { rows } = await query(
        `select count(*)::int as total
           from notificaciones
          where usuario_id = $1 and leida = false`,
        [usuarioId]
      );
      return rows[0]?.total ?? 0;
    },

    async marcarLeida(id, usuarioId) {
      if (!esUUID(id) || !esUUID(usuarioId)) return null;
      const { rows } = await query(
        `update notificaciones set leida = true
          where id = $1 and usuario_id = $2
          returning id, usuario_id, tipo, titulo, mensaje, data, leida, created_at`,
        [id, usuarioId]
      );
      return rows[0] ? mapNotificacion(rows[0]) : null;
    },

    async marcarTodasLeidas(usuarioId) {
      if (!esUUID(usuarioId)) return 0;
      const resultado = await query(
        `update notificaciones set leida = true
          where usuario_id = $1 and leida = false`,
        [usuarioId]
      );
      return resultado.rowCount;
    },

    async existeParaCita(usuarioId, tipo, citaId, marca) {
      if (!esUUID(usuarioId) || !esUUID(citaId)) return false;
      const { rows } = await query(
        `select data from notificaciones
          where usuario_id = $1
            and tipo = $2
            and data->>'cita_id' = $3`,
        [usuarioId, tipo, citaId]
      );
      return rows.some(
        (row) => normalizarJson(row.data, {})?.recordatorio === marca
      );
    },
  },

  citasLaboratorio: {
    async listar({ pacienteId, fecha, desde, hasta } = {}) {
      const where = ['cl.eliminado_en is null'];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      if (pacienteId) {
        if (!esUUID(pacienteId)) return [];
        where.push(`cl.paciente_id = ${add(pacienteId)}`);
      }
      if (fecha) where.push(`cl.fecha = ${add(fecha)}::date`);
      if (desde) where.push(`cl.fecha >= ${add(desde)}::date`);
      if (hasta) where.push(`cl.fecha <= ${add(hasta)}::date`);

      const { rows } = await query(
        `${SQL_CITA_LABORATORIO}
          where ${where.join(' and ')}
          order by cl.fecha asc, cl.created_at asc`,
        params
      );
      return rows.map(mapCitaLaboratorio);
    },

    async buscarPorId(id) {
      return buscarCitaLaboratorioPorId(id);
    },

    async contarPorFechas(desde, hasta) {
      const { rows } = await query(
        `select to_char(fecha, 'YYYY-MM-DD') as fecha, count(*)::int as total
           from citas_laboratorio
          where eliminado_en is null
            and estado <> 'cancelada'
            and fecha >= $1::date
            and fecha <= $2::date
          group by fecha`,
        [desde, hasta]
      );
      const conteos = {};
      for (const row of rows) conteos[row.fecha] = row.total;
      return conteos;
    },

    async crearConCupo(datos, cupo) {
      return withTransaction(async (client) => {
        // Serializa las reservas por día para evitar sobrecupo por concurrencia.
        await client.query('select pg_advisory_xact_lock(hashtext($1))', [
          `citas_laboratorio:${datos.fecha}`,
        ]);
        const { rows: conteo } = await client.query(
          `select count(*)::int as total
             from citas_laboratorio
            where fecha = $1::date
              and eliminado_en is null
              and estado <> 'cancelada'`,
          [datos.fecha]
        );
        if ((conteo[0]?.total ?? 0) >= cupo) {
          return { creada: false, id: null };
        }
        const { rows } = await client.query(
          `insert into citas_laboratorio
             (paciente_id, fecha, estado, creado_por)
           values ($1, $2::date, 'confirmada', $3)
           returning id`,
          [datos.paciente_id, datos.fecha, datos.creado_por ?? null]
        );
        return { creada: true, id: rows[0].id };
      });
    },

    async actualizarEstado(id, estado) {
      if (!esUUID(id)) return null;
      const { rows } = await query(
        `update citas_laboratorio
            set estado = $2, updated_at = now()
          where id = $1 and eliminado_en is null
          returning id`,
        [id, estado]
      );
      if (!rows[0]) return null;
      return buscarCitaLaboratorioPorId(id);
    },

    async reagendarConCupo(id, fecha, cupo) {
      if (!esUUID(id)) return { reagendada: false };
      return withTransaction(async (client) => {
        // Serializa los cambios por día para evitar sobrecupo por concurrencia.
        await client.query('select pg_advisory_xact_lock(hashtext($1))', [
          `citas_laboratorio:${fecha}`,
        ]);
        const { rows: conteo } = await client.query(
          `select count(*)::int as total
             from citas_laboratorio
            where fecha = $1::date
              and id <> $2
              and eliminado_en is null
              and estado <> 'cancelada'`,
          [fecha, id]
        );
        if ((conteo[0]?.total ?? 0) >= cupo) {
          return { reagendada: false };
        }
        const { rows } = await client.query(
          `update citas_laboratorio
              set fecha = $2::date, updated_at = now()
            where id = $1
              and eliminado_en is null
              and estado = 'confirmada'
            returning id`,
          [id, fecha]
        );
        return { reagendada: Boolean(rows[0]) };
      });
    },
  },

  citas: {
    async buscarPorId(id) {
      return buscarCitaPorId(id);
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
      const where = ['c.eliminado_en is null'];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };

      if (pacienteId) {
        if (!esUUID(pacienteId)) return [];
        where.push(`c.paciente_id = ${add(pacienteId)}`);
      }
      if (pacienteIds) {
        if (!pacienteIds.length) return [];
        where.push(`c.paciente_id = any(${add(pacienteIds)}::uuid[])`);
      }
      if (medicoId) {
        if (!esUUID(medicoId)) return [];
        where.push(`c.medico_id = ${add(medicoId)}`);
      }
      if (sedeId) {
        if (!esUUID(sedeId)) return [];
        where.push(`c.sede_id = ${add(sedeId)}`);
      }
      if (estados?.length) {
        where.push(`c.estado = any(${add(estados)}::text[])`);
      }
      if (soloReservadas) where.push("c.estado <> 'disponible'");
      if (desde) where.push(`c.fecha_hora >= ${add(desde)}::timestamptz`);
      if (hasta) where.push(`c.fecha_hora <= ${add(hasta)}::timestamptz`);

      let sql = `${SQL_CITA} where ${where.join(' and ')} order by c.fecha_hora asc`;
      if (limite) sql += ` limit ${add(limite)}`;
      const { rows } = await query(sql, params);
      return rows.map(mapCita);
    },

    async disponibles({ medicoId, sedeId } = {}) {
      return postgresRepo.citas.listar({
        medicoId,
        sedeId,
        estados: ['disponible'],
        desde: ahoraISO(),
        limite: 1000,
      });
    },

    async crear(datos) {
      const { rows } = await query(
        `insert into citas
           (medico_id, paciente_id, sede_id, fecha_hora, duracion_minutos,
            estado, hold_expira_en, confirmada_por, confirmada_en,
            motivo_consulta, creado_por)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         returning id`,
        [
          datos.medico_id,
          datos.paciente_id ?? null,
          datos.sede_id,
          datos.fecha_hora,
          datos.duracion_minutos ?? 30,
          datos.estado ?? 'disponible',
          datos.hold_expira_en ?? null,
          datos.confirmada_por ?? null,
          datos.confirmada_en ?? null,
          datos.motivo_consulta ?? null,
          datos.creado_por ?? null,
        ]
      );
      return buscarCitaPorId(rows[0].id);
    },

    async actualizar(id, campos) {
      if (!esUUID(id)) return null;
      const permitidos = [
        'estado',
        'paciente_id',
        'motivo_consulta',
        'hold_expira_en',
        'confirmada_por',
        'confirmada_en',
        'updated_at',
      ];
      const sets = [];
      const params = [];
      for (const campo of permitidos) {
        if (campos[campo] !== undefined) {
          params.push(campos[campo]);
          sets.push(`${campo} = $${params.length}`);
        }
      }
      if (!sets.length) return buscarCitaPorId(id);
      params.push(id);
      const { rows } = await query(
        `update citas set ${sets.join(', ')}
          where id = $${params.length} and eliminado_en is null
          returning id`,
        params
      );
      if (!rows[0]) return null;
      return buscarCitaPorId(id);
    },

    async buscarPorFechaHora(medicoId, fechaHoraISO) {
      if (!esUUID(medicoId)) return null;
      const { rows } = await query(
        `${SQL_CITA}
          where c.medico_id = $1
            and c.fecha_hora = $2::timestamptz
            and c.eliminado_en is null
          limit 1`,
        [medicoId, fechaHoraISO]
      );
      return rows[0] ? mapCita(rows[0]) : null;
    },

    /** Citas médicas reservadas de hoy para la vista "Hoy" unificada. */
    async agendaHoy({ medicoId } = {}) {
      const hoy = fechaVenezuela();
      const inicio = isoDesdeVenezuela(hoy, '00:00');
      const fin = isoDesdeVenezuela(sumarDiasFecha(hoy, 1), '00:00');
      const where = [
        'c.eliminado_en is null',
        "c.estado <> 'disponible'",
        `c.fecha_hora >= $1::timestamptz`,
        `c.fecha_hora < $2::timestamptz`,
      ];
      const params = [inicio, fin];
      if (medicoId) {
        if (!esUUID(medicoId)) return [];
        params.push(medicoId);
        where.push(`c.medico_id = $${params.length}`);
      }
      const { rows } = await query(
        `${SQL_CITA} where ${where.join(' and ')} order by c.fecha_hora asc`,
        params
      );
      return rows.map(mapCita);
    },

    async eliminarDisponiblesFuturos(medicoId, desdeISO) {
      if (!esUUID(medicoId)) return 0;
      const resultado = await query(
        `delete from citas
          where medico_id = $1
            and eliminado_en is null
            and estado = 'disponible'
            and fecha_hora >= $2::timestamptz`,
        [medicoId, desdeISO]
      );
      return resultado.rowCount;
    },

    async crearSiNoExiste(datos) {
      const { rows } = await query(
        `insert into citas
           (medico_id, paciente_id, sede_id, fecha_hora, duracion_minutos,
            estado, hold_expira_en, confirmada_por, confirmada_en,
            motivo_consulta, creado_por)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         on conflict (medico_id, fecha_hora) do nothing
         returning id`,
        [
          datos.medico_id,
          datos.paciente_id ?? null,
          datos.sede_id,
          datos.fecha_hora,
          datos.duracion_minutos ?? 30,
          datos.estado ?? 'disponible',
          datos.hold_expira_en ?? null,
          datos.confirmada_por ?? null,
          datos.confirmada_en ?? null,
          datos.motivo_consulta ?? null,
          datos.creado_por ?? null,
        ]
      );
      if (!rows[0]) return null;
      return buscarCitaPorId(rows[0].id);
    },

    async reagendar({
      citaViejaId,
      citaNuevaId,
      estadoNuevo,
      holdExpiraEn = null,
      confirmadaPor = null,
      confirmadaEn = null,
    }) {
      if (!esUUID(citaViejaId) || !esUUID(citaNuevaId)) return null;
      if (citaViejaId === citaNuevaId) return null;
      const nuevaId = await withTransaction(async (client) => {
        const { rows } = await client.query(
          `select id, estado, paciente_id, motivo_consulta
             from citas
            where id = any($1::uuid[])
              and eliminado_en is null
            order by id asc
            for update`,
          [[citaViejaId, citaNuevaId]]
        );
        const vieja = rows.find((row) => row.id === citaViejaId);
        const nueva = rows.find((row) => row.id === citaNuevaId);
        if (!vieja || !nueva) return null;
        if (
          !['apartada', 'confirmada', 'recordatorio_enviado'].includes(
            vieja.estado
          )
        ) {
          return null;
        }
        if (nueva.estado !== 'disponible') return null;

        await client.query(
          `update citas
              set paciente_id = $2,
                  motivo_consulta = $3,
                  estado = $4,
                  hold_expira_en = $5,
                  confirmada_por = $6,
                  confirmada_en = $7,
                  updated_at = now()
            where id = $1`,
          [
            citaNuevaId,
            vieja.paciente_id,
            vieja.motivo_consulta ?? null,
            estadoNuevo,
            holdExpiraEn,
            confirmadaPor,
            confirmadaEn,
          ]
        );
        await client.query(
          `update citas
              set estado = 'disponible',
                  paciente_id = null,
                  motivo_consulta = null,
                  hold_expira_en = null,
                  confirmada_por = null,
                  confirmada_en = null,
                  updated_at = now()
            where id = $1`,
          [citaViejaId]
        );
        return citaNuevaId;
      });
      if (!nuevaId) return null;
      return buscarCitaPorId(nuevaId);
    },

    async liberarHoldsVencidos() {
      const resultado = await query(
        `update citas
            set estado = 'disponible',
                paciente_id = null,
                motivo_consulta = null,
                hold_expira_en = null,
                updated_at = now()
          where eliminado_en is null
            and estado = 'apartada'
            and hold_expira_en is not null
            and hold_expira_en < now()
          returning id`
      );
      return resultado.rowCount;
    },

    async marcarRecordatorios(ahora, limite) {
      const resultado = await query(
        `update citas
            set estado = 'recordatorio_enviado',
                updated_at = now()
          where eliminado_en is null
            and estado = 'confirmada'
            and fecha_hora > $1::timestamptz
            and fecha_hora <= $2::timestamptz
          returning id`,
        [ahora, limite]
      );
      const citas = await Promise.all(
        resultado.rows.map((row) => buscarCitaPorId(row.id))
      );
      return citas.filter(Boolean);
    },
  },

  tratamientos: {
    async buscarPorId(id) {
      return buscarTratamientoPorId(id);
    },

    async listar(filtros = {}) {
      const { pacienteId, pacienteIds, estado, soloActivos } = filtros;
      const where = ['t.eliminado_en is null'];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      if (pacienteId) {
        if (!esUUID(pacienteId)) return [];
        where.push(`t.paciente_id = ${add(pacienteId)}`);
      }
      if (pacienteIds) {
        if (!pacienteIds.length) return [];
        where.push(`t.paciente_id = any(${add(pacienteIds)}::uuid[])`);
      }
      if (estado) where.push(`t.estado = ${add(estado)}`);
      if (soloActivos) where.push("t.estado = 'activo'");

      const { rows } = await query(
        `${SQL_TRATAMIENTO}
          where ${where.join(' and ')}
          order by (t.estado = 'activo') desc, t.fecha_inicio desc, t.created_at desc`,
        params
      );
      return rows.map(mapTratamiento);
    },

    async crear(datos) {
      const { rows } = await query(
        `insert into tratamientos
           (paciente_id, medico_id, nombre_tratamiento, descripcion,
            fecha_inicio, duracion_estimada_texto, estado,
            recomendaciones_proxima_consulta, creado_por)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         returning id`,
        [
          datos.paciente_id,
          datos.medico_id,
          datos.nombre_tratamiento,
          datos.descripcion ?? null,
          fechaDiaSQL(datos.fecha_inicio),
          datos.duracion_estimada_texto ?? null,
          datos.estado ?? 'activo',
          datos.recomendaciones_proxima_consulta ?? null,
          datos.creado_por ?? null,
        ]
      );
      return buscarTratamientoPorId(rows[0].id);
    },

    async actualizar(id, campos) {
      if (!esUUID(id)) return null;
      const permitidos = [
        'nombre_tratamiento',
        'descripcion',
        'fecha_inicio',
        'duracion_estimada_texto',
        'estado',
        'recomendaciones_proxima_consulta',
      ];
      const sets = [];
      const params = [];
      for (const campo of permitidos) {
        if (campos[campo] !== undefined) {
          const valor =
            campo === 'fecha_inicio'
              ? fechaDiaSQL(campos[campo])
              : campos[campo] || null;
          params.push(valor);
          sets.push(`${campo} = $${params.length}`);
        }
      }
      sets.push('updated_at = now()');
      params.push(id);
      const { rows } = await query(
        `update tratamientos set ${sets.join(', ')}
          where id = $${params.length} and eliminado_en is null
          returning id`,
        params
      );
      if (!rows[0]) return null;
      return buscarTratamientoPorId(id);
    },
  },

  documentos: {
    async listar(filtros = {}) {
      const { pacienteId, pacienteIds } = filtros;
      const where = ['d.eliminado_en is null'];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      if (pacienteId) {
        if (!esUUID(pacienteId)) return [];
        where.push(`d.paciente_id = ${add(pacienteId)}`);
      }
      if (pacienteIds) {
        if (!pacienteIds.length) return [];
        where.push(`d.paciente_id = any(${add(pacienteIds)}::uuid[])`);
      }
      const { rows } = await query(
        `${SQL_DOCUMENTO}
          where ${where.join(' and ')}
          order by d.fecha desc, d.created_at desc`,
        params
      );
      return rows.map(mapDocumento);
    },

    async crear(datos) {
      const { rows } = await query(
        `insert into documentos_clinicos
           (paciente_id, subido_por, tipo, url, nombre_archivo, fecha, creado_por)
         values ($1, $2, $3, $4, $5, $6, $7)
         returning id`,
        [
          datos.paciente_id,
          datos.subido_por,
          datos.tipo,
          datos.url || '',
          datos.nombre_archivo,
          fechaDiaSQL(datos.fecha),
          datos.creado_por ?? null,
        ]
      );
      const { rows: filas } = await query(`${SQL_DOCUMENTO} where d.id = $1`, [
        rows[0].id,
      ]);
      return filas[0] ? mapDocumento(filas[0]) : null;
    },
  },

  conversaciones: {
    async listarParaUsuario(usuario) {
      if (usuario?.rol === 'medico' && usuario.medico?.id) {
        const { rows } = await query(
          `${SQL_CONVERSACION} where c.medico_id = $2 order by c.updated_at desc`,
          [usuario.id, usuario.medico.id]
        );
        return rows.map(mapConversacion);
      }
      if (usuario?.rol === 'paciente' && usuario.paciente?.id) {
        const { rows } = await query(
          `${SQL_CONVERSACION} where c.paciente_id = $2 order by c.updated_at desc`,
          [usuario.id, usuario.paciente.id]
        );
        return rows.map(mapConversacion);
      }
      return [];
    },

    async buscarPorId(id, viewerId = null) {
      return buscarConversacionPorId(id, viewerId);
    },

    async buscarPorPar(pacienteId, medicoId, viewerId = null) {
      return buscarConversacionPorPar(pacienteId, medicoId, viewerId);
    },

    async buscarPorPaciente(pacienteId, viewerId = null) {
      if (!esUUID(pacienteId)) return null;
      const { rows } = await query(
        `${SQL_CONVERSACION}
          where c.paciente_id = $2
          order by c.updated_at desc
          limit 1`,
        [viewerId, pacienteId]
      );
      return rows[0] ? mapConversacion(rows[0]) : null;
    },

    async crear(datos, viewerId = null) {
      try {
        const { rows } = await query(
          `insert into conversaciones (paciente_id, medico_id)
           values ($1, $2) returning id`,
          [datos.paciente_id, datos.medico_id]
        );
        return buscarConversacionPorId(rows[0].id, viewerId);
      } catch (error) {
        if (error.code === '23505') {
          return buscarConversacionPorPar(
            datos.paciente_id,
            datos.medico_id,
            viewerId
          );
        }
        throw error;
      }
    },

    async actualizarTimestamp(id, fechaISO) {
      if (!esUUID(id)) return;
      await query('update conversaciones set updated_at = $2 where id = $1', [
        id,
        fechaISO,
      ]);
    },
  },

  mensajes: {
    async listar(conversacionId) {
      if (!esUUID(conversacionId)) return [];
      const { rows } = await query(
        `${SQL_MENSAJE}
          where m.conversacion_id = $1
          order by m.created_at asc, m.id asc`,
        [conversacionId]
      );
      return rows.map(mapMensaje);
    },

    async marcarLeidos(conversacionId, exceptoAutorId) {
      if (!esUUID(conversacionId) || !esUUID(exceptoAutorId)) return 0;
      const resultado = await query(
        `update mensajes set leido = true
          where conversacion_id = $1 and autor_id <> $2 and leido = false`,
        [conversacionId, exceptoAutorId]
      );
      return resultado.rowCount;
    },

    async crear(datos) {
      const creado = await query(
        `with nuevo as (
           insert into mensajes (conversacion_id, autor_id, autor_rol, contenido)
           values ($1, $2, $3, $4)
           returning id, created_at
         ), actualizado as (
           update conversaciones
              set updated_at = (select created_at from nuevo)
            where id = $1
         )
         select id from nuevo`,
        [datos.conversacion_id, datos.autor_id, datos.autor_rol, datos.contenido]
      );
      return buscarMensajePorId(creado.rows[0].id);
    },

    async contarNoLeidosParaMedico(medicoId, usuarioId) {
      if (!esUUID(medicoId) || !esUUID(usuarioId)) return 0;
      const { rows } = await query(
        `select count(*)::int as total
           from mensajes m
           join conversaciones c on c.id = m.conversacion_id
          where c.medico_id = $1
            and m.autor_id <> $2
            and m.leido = false`,
        [medicoId, usuarioId]
      );
      return rows[0]?.total ?? 0;
    },
  },

  laboratorio: {
    async listarTipos({ categoria, incluirInactivos = false } = {}) {
      const where = ['1 = 1'];
      const params = [];
      if (!incluirInactivos) where.push('activo = true');
      if (categoria) {
        params.push(categoria);
        where.push(`categoria = $${params.length}`);
      }
      const { rows } = await query(
        `select * from tipos_estudio
          where ${where.join(' and ')}
          order by nombre asc`,
        params
      );
      return rows.map(mapTipoEstudio);
    },

    /** Tipos de estudio ordenados por uso del médico (conteo de estudios previos). */
    async listarTiposOrdenPorUso({ medicoId, categoria, incluirInactivos = false } = {}) {
      const where = ['1 = 1'];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      if (!incluirInactivos) where.push('t.activo = true');
      if (categoria) {
        where.push(`t.categoria = ${add(categoria)}`);
      }
      let filtroMedico = '';
      if (medicoId) {
        if (!esUUID(medicoId)) return [];
        filtroMedico = `and e.medico_id = ${add(medicoId)}`;
      }
      const { rows } = await query(
        `select t.id, t.nombre, t.categoria, t.definicion_campos,
                t.visible_para_paciente_default, t.precio, t.mostrar_publico,
                t.activo, t.created_at,
                coalesce(te.uso_count, 0) as uso_count
           from tipos_estudio t
           left join lateral (
             select count(*)::int as uso_count
               from estudios e
              where e.tipo_estudio_id = t.id
                and e.eliminado_en is null
                ${filtroMedico}
           ) te on true
          where ${where.join(' and ')}
          order by uso_count desc, t.nombre asc`,
        params
      );
      return rows.map((row) => ({
        ...mapTipoEstudio(row),
        uso_por_medico: row.uso_count ?? 0,
      }));
    },

    /** Último estudio previo de un paciente para un tipo de estudio dado. */
    async buscarUltimoEstudio({ pacienteId, tipoEstudioId } = {}) {
      if (!esUUID(pacienteId) || !esUUID(tipoEstudioId)) return null;
      const { rows } = await query(
        `${SQL_ESTUDIO}
          where e.paciente_id = $1
            and e.tipo_estudio_id = $2
            and e.eliminado_en is null
          order by e.fecha desc, e.created_at desc
          limit 1`,
        [pacienteId, tipoEstudioId]
      );
      return rows[0] ? mapEstudio(rows[0]) : null;
    },

    async buscarTipo(id) {
      return buscarTipoEstudioPorId(id);
    },

    async crearTipo(datos) {
      const { rows } = await query(
        `insert into tipos_estudio
           (nombre, categoria, definicion_campos,
            visible_para_paciente_default, precio, mostrar_publico, activo)
         values ($1, $2, $3::jsonb, $4, $5, $6, $7)
         returning *`,
        [
          datos.nombre,
          datos.categoria,
          JSON.stringify(datos.definicion_campos ?? []),
          datos.visible_para_paciente_default ?? true,
          datos.precio ?? null,
          datos.mostrar_publico ?? true,
          datos.activo ?? true,
        ]
      );
      return mapTipoEstudio(rows[0]);
    },

    async actualizarTipo(id, campos) {
      if (!esUUID(id)) return null;
      const sets = [];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      if (campos.nombre !== undefined) sets.push(`nombre = ${add(campos.nombre)}`);
      if (campos.categoria !== undefined) {
        sets.push(`categoria = ${add(campos.categoria)}`);
      }
      if (campos.definicion_campos !== undefined) {
        sets.push(`definicion_campos = ${add(JSON.stringify(campos.definicion_campos))}::jsonb`);
      }
      if (campos.visible_para_paciente_default !== undefined) {
        sets.push(
          `visible_para_paciente_default = ${add(campos.visible_para_paciente_default)}`
        );
      }
      if (campos.precio !== undefined) sets.push(`precio = ${add(campos.precio)}`);
      if (campos.mostrar_publico !== undefined) {
        sets.push(`mostrar_publico = ${add(campos.mostrar_publico)}`);
      }
      if (campos.activo !== undefined) sets.push(`activo = ${add(campos.activo)}`);
      if (!sets.length) return buscarTipoEstudioPorId(id);

      const { rows } = await query(
        `update tipos_estudio set ${sets.join(', ')}
          where id = ${add(id)}
          returning *`,
        params
      );
      return rows[0] ? mapTipoEstudio(rows[0]) : null;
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
      const where = ['e.eliminado_en is null'];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      if (pacienteId) {
        if (!esUUID(pacienteId)) return [];
        where.push(`e.paciente_id = ${add(pacienteId)}`);
      }
      if (pacienteIds) {
        if (!pacienteIds.length) return [];
        where.push(`e.paciente_id = any(${add(pacienteIds)}::uuid[])`);
      }
      if (tipoEstudioId) {
        if (!esUUID(tipoEstudioId)) return [];
        where.push(`e.tipo_estudio_id = ${add(tipoEstudioId)}`);
      }
      if (categoria) where.push(`t.categoria = ${add(categoria)}`);
      if (estado) where.push(`e.estado = ${add(estado)}`);
      if (soloVisibles) where.push('e.visible_para_paciente = true');

      const { rows } = await query(
        `${SQL_ESTUDIO}
          where ${where.join(' and ')}
          order by e.fecha desc, e.created_at desc`,
        params
      );
      return rows.map(mapEstudio);
    },

    async buscarEstudio(id) {
      return buscarEstudioPorId(id);
    },

    async crearEstudio(datos) {
      const { rows } = await query(
        `insert into estudios
           (paciente_id, medico_id, tipo_estudio_id, fecha, estado, valores,
            visible_para_paciente, creado_por, modificado_por)
         values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)
         returning id`,
        [
          datos.paciente_id,
          datos.medico_id,
          datos.tipo_estudio_id,
          fechaDiaSQL(datos.fecha),
          datos.estado ?? 'pendiente',
          JSON.stringify(datos.valores ?? {}),
          datos.visible_para_paciente !== false,
          datos.creado_por ?? null,
          datos.modificado_por ?? null,
        ]
      );
      return buscarEstudioPorId(rows[0].id);
    },

    async actualizarEstudio(id, campos, usuarioId) {
      if (!esUUID(id)) return null;
      const sets = [];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      if (campos.tipo_estudio_id !== undefined) {
        sets.push(`tipo_estudio_id = ${add(campos.tipo_estudio_id)}`);
      }
      if (campos.medico_id !== undefined) {
        sets.push(`medico_id = ${add(campos.medico_id)}`);
      }
      if (campos.fecha !== undefined) {
        sets.push(`fecha = ${add(fechaDiaSQL(campos.fecha))}`);
      }
      if (campos.estado !== undefined) {
        sets.push(`estado = ${add(campos.estado)}`);
      }
      if (campos.valores !== undefined) {
        sets.push(`valores = ${add(JSON.stringify(campos.valores))}::jsonb`);
      }
      if (campos.visible_para_paciente !== undefined) {
        sets.push(
          `visible_para_paciente = ${add(campos.visible_para_paciente)}`
        );
      }
      if (!sets.length) return buscarEstudioPorId(id);

      sets.push(`modificado_por = ${add(usuarioId ?? null)}`);
      sets.push('updated_at = now()');

      const { rows } = await query(
        `update estudios set ${sets.join(', ')}
          where id = ${add(id)} and eliminado_en is null
          returning id`,
        params
      );
      return rows[0] ? buscarEstudioPorId(id) : null;
    },

    async guardarValores(id, valores, usuarioId) {
      if (!esUUID(id)) return null;
      const { rows } = await query(
        `update estudios
            set valores = coalesce(valores, '{}'::jsonb) || $2::jsonb,
                estado = 'completado',
                modificado_por = $3,
                updated_at = now()
          where id = $1 and eliminado_en is null
          returning id`,
        [id, JSON.stringify(valores ?? {}), usuarioId ?? null]
      );
      if (!rows[0]) return null;
      return buscarEstudioPorId(id);
    },
  },

  composicionCorporal: {
    async listar(filtros = {}) {
      const { pacienteId, pacienteIds } = filtros;
      const where = ['m.eliminado_en is null'];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      if (pacienteId) {
        if (!esUUID(pacienteId)) return [];
        where.push(`m.paciente_id = ${add(pacienteId)}`);
      }
      if (pacienteIds) {
        if (!pacienteIds.length) return [];
        where.push(`m.paciente_id = any(${add(pacienteIds)}::uuid[])`);
      }
      const { rows } = await query(
        `${SQL_MEDICION_CC}
          where ${where.join(' and ')}
          order by m.fecha desc, m.created_at desc`,
        params
      );
      return rows.map(mapMedicionComposicion);
    },

    async buscarPorId(id) {
      return buscarMedicionComposicionPorId(id);
    },

    async crear(datos) {
      const columnas = [
        'paciente_id',
        'fecha',
        ...CAMPOS_DATOS_CC,
        'evaluaciones_escala',
        'notas',
        'origen',
        'registrado_por',
      ];
      const valores = [
        datos.paciente_id,
        fechaDiaSQL(datos.fecha) ?? fechaVenezuela(),
        ...CAMPOS_DATOS_CC.map((clave) =>
          datos[clave] === undefined ? null : datos[clave]
        ),
        datos.evaluaciones_escala === undefined || datos.evaluaciones_escala === null
          ? null
          : JSON.stringify(datos.evaluaciones_escala),
        datos.notas ?? null,
        datos.origen ?? 'manual',
        datos.registrado_por ?? null,
      ];
      const marcadores = valores.map((_, i) => `$${i + 1}`).join(', ');
      const { rows } = await query(
        `insert into mediciones_composicion_corporal (${columnas.join(', ')})
         values (${marcadores})
         returning id`,
        valores
      );
      return buscarMedicionComposicionPorId(rows[0].id);
    },

    async actualizar(id, campos, usuarioId) {
      if (!esUUID(id)) return null;
      const sets = [];
      const params = [];
      const add = (valor) => {
        params.push(valor);
        return `$${params.length}`;
      };
      for (const clave of CAMPOS_DATOS_CC) {
        if (campos[clave] !== undefined) {
          sets.push(`${clave} = ${add(campos[clave])}`);
        }
      }
      if (campos.evaluaciones_escala !== undefined) {
        sets.push(
          `evaluaciones_escala = ${add(
            campos.evaluaciones_escala === null
              ? null
              : JSON.stringify(campos.evaluaciones_escala)
          )}`
        );
      }
      if (campos.fecha !== undefined) {
        sets.push(`fecha = ${add(fechaDiaSQL(campos.fecha))}`);
      }
      if (campos.notas !== undefined) {
        sets.push(`notas = ${add(campos.notas)}`);
      }
      if (!sets.length) return buscarMedicionComposicionPorId(id);

      sets.push(`actualizado_por = ${add(usuarioId ?? null)}`);
      sets.push('updated_at = now()');

      const { rows } = await query(
        `update mediciones_composicion_corporal
            set ${sets.join(', ')}
          where id = ${add(id)} and eliminado_en is null
          returning id`,
        params
      );
      return rows[0] ? buscarMedicionComposicionPorId(id) : null;
    },

    async eliminar(id, usuarioId) {
      if (!esUUID(id)) return false;
      const { rows } = await query(
        `update mediciones_composicion_corporal
            set eliminado_en = now(),
                actualizado_por = $2,
                updated_at = now()
          where id = $1 and eliminado_en is null
          returning id`,
        [id, usuarioId ?? null]
      );
      return Boolean(rows[0]);
    },
  },
};
