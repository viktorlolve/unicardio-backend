import { fechaDiaAPI, fechaDiaSQL } from './fechas.js';
import { CAMPOS_COMPOSICION, clavesFueraDeRango } from './composicionCorporal.js';

/**
 * Serializadores puros: transforman filas (con relaciones ya cargadas por el
 * repositorio) al contrato JSON que consume el frontend. No acceden a la base
 * de datos, por lo que sirven igual para el modo demo y PostgreSQL.
 */

const CARGO_POR_ROL = {
  medico: 'Cardiólogo',
  staff: 'Bioanalista',
  paciente: 'Paciente',
};

export const cargoDe = (usuario) => CARGO_POR_ROL[usuario?.rol] ?? 'Usuario';

export function calcularEdad(fechaNacimiento) {
  const ymd = fechaDiaSQL(fechaNacimiento);
  if (!ymd) return null;
  const nacimiento = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(nacimiento.getTime())) return null;
  const hoy = new Date();
  let edad = hoy.getUTCFullYear() - nacimiento.getUTCFullYear();
  const mes = hoy.getUTCMonth() - nacimiento.getUTCMonth();
  if (mes < 0 || (mes === 0 && hoy.getUTCDate() < nacimiento.getUTCDate())) edad -= 1;
  return edad;
}

export function medicoResumen(medico, usuario = medico?.usuario ?? null) {
  if (!medico) return null;
  return {
    id: medico.id,
    user_id: medico.user_id,
    nombre: usuario?.nombre ?? medico.nombre ?? 'Médico',
    email: usuario?.email ?? medico.email ?? null,
    telefono: usuario?.telefono ?? medico.telefono ?? null,
    cargo: usuario ? cargoDe(usuario) : medico.cargo ?? null,
    especialidad: medico.especialidad ?? null,
    cedula_profesional: medico.cedula_profesional ?? null,
  };
}

export function pacienteBasico(paciente, usuario = paciente?.usuario ?? null) {
  if (!paciente) return null;
  return {
    id: paciente.id,
    user_id: paciente.user_id,
    nombre: usuario?.nombre ?? paciente.nombre ?? 'Paciente',
    email: usuario?.email ?? paciente.email ?? null,
    sector_ocupacional: paciente.sector_ocupacional ?? null,
    alergias: Array.isArray(paciente.alergias) ? [...paciente.alergias] : [],
    cirugias: Array.isArray(paciente.cirugias) ? [...paciente.cirugias] : [],
  };
}

export function citaResumen(
  cita,
  {
    paciente = cita?.paciente ?? null,
    medico = cita?.medico ?? null,
    sede = cita?.sede ?? null,
  } = {}
) {
  if (!cita) return null;
  const {
    paciente: _paciente,
    medico: _medico,
    sede: _sede,
    ...resto
  } = cita;
  return {
    ...resto,
    paciente: pacienteBasico(paciente),
    medico: medicoResumen(medico),
    sede: sede
      ? { id: sede.id, nombre: sede.nombre, direccion: sede.direccion ?? null }
      : null,
  };
}

export function pacienteResumen(
  paciente,
  {
    usuario = paciente?.usuario ?? null,
    medicoTratante = paciente?.medico_tratante ?? null,
    ultimaCita = null,
    proximaCita = null,
    tratamientoActivo = null,
  } = {}
) {
  if (!paciente) return null;
  const {
    usuario: _usuario,
    medico_tratante: _medicoTratante,
    ...resto
  } = paciente;
  return {
    ...resto,
    fecha_nacimiento: fechaDiaAPI(paciente.fecha_nacimiento),
    nombre: usuario?.nombre ?? paciente.nombre ?? 'Paciente',
    email: usuario?.email ?? paciente.email ?? null,
    cedula: usuario?.cedula ?? paciente.cedula ?? null,
    edad: calcularEdad(paciente.fecha_nacimiento),
    // Campos nuevos de identificación del usuario
    tratamiento_honorifico: usuario?.tratamiento_honorifico ?? null,
    genero: usuario?.genero ?? null,
    direccion: usuario?.direccion ?? null,
    medico_tratante: medicoTratante
      ? {
          id: medicoTratante.id,
          nombre:
            medicoTratante.usuario?.nombre ?? medicoTratante.nombre ?? 'Médico',
          especialidad: medicoTratante.especialidad ?? null,
        }
      : null,
    ultima_cita: ultimaCita,
    proxima_cita: proximaCita,
    tratamiento_activo: tratamientoActivo
      ? {
          id: tratamientoActivo.id,
          nombre_tratamiento: tratamientoActivo.nombre_tratamiento,
          estado: tratamientoActivo.estado,
        }
      : null,
  };
}

export function documentoResumen(
  documento,
  {
    paciente = documento?.paciente ?? null,
    subidoPorUsuario = documento?.subido_por_usuario ?? null,
  } = {}
) {
  if (!documento) return null;
  const {
    paciente: _paciente,
    subido_por_usuario: _subidoPorUsuario,
    ...resto
  } = documento;
  return {
    ...resto,
    fecha: fechaDiaAPI(documento.fecha),
    url: documento.url || null,
    paciente: pacienteBasico(paciente),
    subido_por_nombre:
      subidoPorUsuario?.nombre ?? documento.subido_por_nombre ?? 'Usuario',
  };
}

export function tratamientoResumen(
  tratamiento,
  {
    paciente = tratamiento?.paciente ?? null,
    medico = tratamiento?.medico ?? null,
  } = {}
) {
  if (!tratamiento) return null;
  const { paciente: _paciente, medico: _medico, ...resto } = tratamiento;
  return {
    ...resto,
    fecha_inicio: fechaDiaAPI(tratamiento.fecha_inicio),
    paciente: pacienteBasico(paciente),
    medico: medicoResumen(medico),
  };
}

const numeroONull = (valor) => {
  if (valor === null || valor === undefined || valor === '') return null;
  const numero = Number(valor);
  return Number.isNaN(numero) ? null : numero;
};

/** Convierte `tipos_estudio.definicion_campos` al contrato de parámetros. */
export function parametrosDeTipo(tipo) {
  const campos = Array.isArray(tipo?.definicion_campos) ? tipo.definicion_campos : [];
  return campos
    .filter((campo) => campo && (campo.clave || campo.etiqueta))
    .map((campo, indice) => ({
      id: String(campo.clave ?? campo.etiqueta ?? `campo_${indice + 1}`),
      examen_id: tipo.id,
      nombre_parametro:
        campo.etiqueta ?? campo.clave ?? `Campo ${indice + 1}`,
      unidad: campo.unidad ?? null,
      rango_referencia_min: numeroONull(campo.rango_min),
      rango_referencia_max: numeroONull(campo.rango_max),
      tipo_dato: campo.tipo_dato ?? null,
      opciones: Array.isArray(campo.opciones) ? campo.opciones : [],
      seccion: campo.seccion ?? null,
      grupo: campo.grupo ?? null,
    }));
}

export function valorFueraDeRango(valor, min, max) {
  const texto = String(valor ?? '').trim();
  if (!texto) return false;
  const numero = Number(texto.replace(',', '.'));
  if (Number.isNaN(numero)) return false;
  return (
    (min !== null && min !== undefined && numero < min) ||
    (max !== null && max !== undefined && numero > max)
  );
}

/**
 * Construye la lista de resultados a partir de `estudios.valores` (JSONB) y
 * la definición de campos del tipo de estudio.
 */
export function resultadosDeEstudio(estudio, parametros) {
  const valores =
    estudio?.valores &&
    typeof estudio.valores === 'object' &&
    !Array.isArray(estudio.valores)
      ? estudio.valores
      : {};

  return parametros.flatMap((parametro) => {
    if (!Object.prototype.hasOwnProperty.call(valores, parametro.id)) return [];
    const bruto = valores[parametro.id];
    if (bruto === null || bruto === undefined || String(bruto).trim() === '') {
      return [];
    }
    const valor = String(bruto);
    return [
      {
        id: `${estudio.id}:${parametro.id}`,
        examen_id: estudio.id,
        parametro_id: parametro.id,
        valor,
        fuera_de_rango: valorFueraDeRango(
          valor,
          parametro.rango_referencia_min,
          parametro.rango_referencia_max
        ),
        created_at: estudio.updated_at ?? estudio.created_at ?? null,
        parametro,
      },
    ];
  });
}

export function examenResumen(
  estudio,
  {
    tipo = estudio?.tipo ?? null,
    paciente = estudio?.paciente ?? null,
    solicitante = estudio?.solicitante ?? null,
  } = {}
) {
  if (!estudio) return null;
  const parametros = tipo ? parametrosDeTipo(tipo) : [];
  const resultados = resultadosDeEstudio(estudio, parametros);
  const {
    tipo: _tipo,
    paciente: _paciente,
    solicitante: _solicitante,
    ...resto
  } = estudio;
  return {
    ...resto,
    examen_tipo_id: estudio.tipo_estudio_id ?? estudio.examen_tipo_id ?? null,
    medico_solicitante_id: estudio.medico_id ?? estudio.medico_solicitante_id ?? null,
    fecha: fechaDiaAPI(estudio.fecha),
    estado:
      estudio.estado === 'completado' || estudio.estado === 'cargado'
        ? 'cargado'
        : 'pendiente',
    examen: tipo ? { id: tipo.id, nombre: tipo.nombre } : null,
    tipo: tipo
      ? {
          id: tipo.id,
          nombre: tipo.nombre,
          categoria: tipo.categoria ?? null,
          precio: tipo.precio ?? null,
        }
      : null,
    categoria: tipo?.categoria ?? null,
    paciente: pacienteBasico(paciente),
    solicitante: medicoResumen(solicitante),
    parametros,
    resultados,
  };
}

/**
 * Contrato JSON de una medición de composición corporal. Normaliza los
 * numéricos (pg devuelve `numeric` como string), la fecha como día sin hora y
 * agrega `fuera_de_rango` con las claves que ameritan alerta clínica.
 */
export function medicionComposicionResumen(medicion) {
  if (!medicion) return null;
  const {
    registrado_por_usuario: _registradoPorUsuario,
    paciente: _paciente,
    ...resto
  } = medicion;
  const normalizada = { ...resto, fecha: fechaDiaAPI(medicion.fecha) };
  for (const campo of CAMPOS_COMPOSICION) {
    if (campo.tipo === 'texto') {
      const texto = medicion[campo.clave];
      normalizada[campo.clave] =
        texto === null || texto === undefined || String(texto).trim() === ''
          ? null
          : String(texto).trim();
    } else {
      normalizada[campo.clave] = numeroONull(medicion[campo.clave]);
    }
  }
  const evaluaciones = medicion.evaluaciones_escala;
  normalizada.evaluaciones_escala =
    evaluaciones && typeof evaluaciones === 'object' && !Array.isArray(evaluaciones)
      ? evaluaciones
      : null;
  return {
    ...normalizada,
    registrado_por_nombre:
      medicion.registrado_por_usuario?.nombre ??
      medicion.registrado_por_nombre ??
      null,
    fuera_de_rango: clavesFueraDeRango(normalizada),
  };
}

export function mensajeResumen(mensaje, autor = mensaje?.autor ?? null) {
  if (!mensaje) return null;
  const { autor: _autor, ...resto } = mensaje;
  return {
    ...resto,
    autor: autor ? { id: autor.id, nombre: autor.nombre, rol: autor.rol } : null,
  };
}

export function conversacionResumen(
  conversacion,
  {
    paciente = conversacion?.paciente ?? null,
    medico = conversacion?.medico ?? null,
    ultimoMensaje = conversacion?.ultimo_mensaje ?? null,
    noLeidos = conversacion?.no_leidos ?? 0,
  } = {}
) {
  if (!conversacion) return null;
  const {
    paciente: _paciente,
    medico: _medico,
    ultimo_mensaje: _ultimoMensaje,
    no_leidos: _noLeidos,
    ...resto
  } = conversacion;
  return {
    ...resto,
    paciente: pacienteBasico(paciente),
    medico: medicoResumen(medico),
    ultimo_mensaje: ultimoMensaje,
    no_leidos: Number(noLeidos ?? 0),
  };
}

export function citaLaboratorioResumen(cita) {
  if (!cita) return null;
  const paciente = cita.paciente ?? null;
  const usuario = paciente?.usuario ?? null;
  return {
    id: cita.id,
    paciente_id: cita.paciente_id,
    fecha: fechaDiaAPI(cita.fecha),
    estado: cita.estado,
    creado_por: cita.creado_por ?? null,
    created_at: cita.created_at ?? null,
    updated_at: cita.updated_at ?? null,
    paciente: paciente
      ? {
          id: paciente.id,
          user_id: paciente.user_id ?? null,
          nombre: usuario?.nombre ?? paciente.nombre ?? 'Paciente',
          cedula: usuario?.cedula ?? paciente.cedula ?? null,
        }
      : null,
  };
}

export function datosUsuario(usuario) {
  if (!usuario) return null;
  const medico = usuario.medico ?? null;
  const paciente = usuario.paciente ?? null;
  return {
    id: usuario.id,
    email: usuario.email,
    cedula: usuario.cedula ?? null,
    nombre: usuario.nombre,
    rol: usuario.rol,
    cargo: cargoDe(usuario),
    telefono: usuario.telefono ?? null,
    cuenta_activada: usuario.cuenta_activada !== false,
    es_admin: usuario.es_admin === true,
    notificaciones_push_estado: usuario.notificaciones_push_estado ?? 'no_preguntado',
    // Campos nuevos de registro de paciente
    tratamiento_honorifico: usuario.tratamiento_honorifico ?? null,
    genero: usuario.genero ?? null,
    direccion: usuario.direccion ?? null,
    medico: medicoResumen(medico, usuario),
    paciente: pacienteBasico(paciente, usuario),
  };
}

export function notificacionResumen(notificacion) {
  if (!notificacion) return null;
  return {
    id: notificacion.id,
    tipo: notificacion.tipo,
    titulo: notificacion.titulo,
    mensaje: notificacion.mensaje ?? null,
    data:
      notificacion.data && typeof notificacion.data === 'object'
        ? notificacion.data
        : {},
    leida: notificacion.leida === true,
    created_at: notificacion.created_at ?? null,
  };
}

export function usuarioAdminResumen(usuario) {
  if (!usuario) return null;
  const medico = usuario.medico ?? null;
  return {
    id: usuario.id,
    nombre: usuario.nombre,
    email: usuario.email,
    cedula: usuario.cedula ?? null,
    telefono: usuario.telefono ?? null,
    rol: usuario.rol,
    activo: usuario.activo !== false,
    es_admin: usuario.es_admin === true,
    notificaciones_push_estado: usuario.notificaciones_push_estado ?? 'no_preguntado',
    created_at: usuario.created_at ?? null,
    medico: medico
      ? {
          id: medico.id,
          especialidad: medico.especialidad ?? null,
          cedula_profesional: medico.cedula_profesional ?? null,
        }
      : null,
  };
}
