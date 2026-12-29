import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { fechaVenezuela, minutosDesdeMedianoche } from '../utils/fechas.js';

/**
 * Datos de demostración de UnicardioHA (modo sin DATABASE_URL).
 * Reproducen la forma de las tablas de `cardiologia-schema.sql`.
 */

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hash = (texto) => bcrypt.hashSync(texto, 10);

const partesHoy = () => {
  const [anio, mes, dia] = fechaVenezuela().split('-').map(Number);
  return { anio, mes, dia };
};

/** Fecha/hora en Venezuela (UTC-4) expresada en ISO UTC. */
const fecha = (dias, hora, minuto = 0) => {
  const { anio, mes, dia } = partesHoy();
  return new Date(Date.UTC(anio, mes - 1, dia + dias, hora + 4, minuto)).toISOString();
};

/** Fecha calendario local (YYYY-MM-DD), como las columnas `date`. */
const dia = (dias) => fechaVenezuela(fecha(dias, 12));
const haceHoras = (horas) => new Date(Date.now() - horas * 3_600_000).toISOString();

export function crearDatosDemo() {
  const ahora = new Date().toISOString();

  // ── Sedes ────────────────────────────────────────────────────────────────
  const sedes = [
    {
      id: uid(201),
      nombre: 'Sede principal',
      direccion: 'Hospital Metropolitano del Norte Piso 2 Consultorio 45',
      telefono: '+58 414-4284844',
      created_at: ahora,
    },
  ];

  // ── Usuarios ─────────────────────────────────────────────────────────────
  const usuario = (n, email, password, rol, nombre, telefono, cedula, esAdmin = false) => ({
    id: uid(n),
    email,
    cedula,
    password_hash: hash(password),
    rol,
    nombre,
    telefono,
    cuenta_activada: true,
    token_version: 0,
    activo: true,
    es_admin: esAdmin,
    notificaciones_push_estado: 'no_preguntado',
    created_at: ahora,
  });

  const usuarios = [
    usuario(1, 'ebujanda@unicardioha.com', 'Cardio2026*', 'medico', 'Dr. Enrique Bujanda', '+58 412-000-0001', 'V8765432', true),
    usuario(2, 'nbujanda@unicardioha.com', 'Lab2026*', 'staff', 'Lic. Nathalie Bujanda', '+58 412-000-0002', 'V11223344'),
    usuario(3, 'paciente@unicardioha.com', 'Paciente2026*', 'paciente', 'María González', '+58 414-111-1111', 'V12345678'),
    usuario(4, 'jose.ramirez@demo.unicardioha.com', randomUUID(), 'paciente', 'José Ramírez', '+58 414-222-2222', 'V14567890'),
    usuario(5, 'carmen.delgado@demo.unicardioha.com', randomUUID(), 'paciente', 'Carmen Delgado', '+58 414-333-3333', 'V17890123'),
    usuario(6, 'luis.perez@demo.unicardioha.com', randomUUID(), 'paciente', 'Luis Pérez', '+58 414-444-4444', 'V20123456'),
    usuario(7, 'ana.torres@demo.unicardioha.com', randomUUID(), 'paciente', 'Ana Torres', '+58 414-555-5555', 'V23456789'),
    usuario(8, 'pedro.salazar@demo.unicardioha.com', randomUUID(), 'paciente', 'Pedro Salazar', '+58 414-666-6666', 'V26789012'),
  ];

  // ── Médicos y relación con sedes ─────────────────────────────────────────
  const medicos = [
    {
      id: uid(101),
      user_id: uid(1),
      especialidad: 'Cardiología clínica',
      cedula_profesional: 'MPPS 00000',
      created_at: ahora,
    },
  ];

  const medico_sede = [{ medico_id: uid(101), sede_id: uid(201) }];

  // ── Pacientes ────────────────────────────────────────────────────────────
  const paciente = (n, userId, compartir, nacimiento, telefono) => ({
    id: uid(n),
    user_id: uid(userId),
    medico_tratante_id: uid(101),
    compartir_con_otros_medicos: compartir,
    fecha_nacimiento: nacimiento,
    telefono_contacto: telefono,
    creado_por: uid(2),
    created_at: ahora,
    updated_at: ahora,
    eliminado_en: null,
  });

  const pacientes = [
    paciente(401, 3, true, '1967-03-14', '+58 414-111-1111'),
    paciente(402, 4, false, '1959-07-22', '+58 414-222-2222'),
    paciente(403, 5, true, '1978-11-05', '+58 414-333-3333'),
    paciente(404, 6, false, '1951-01-30', '+58 414-444-4444'),
    paciente(405, 7, true, '1990-06-18', '+58 414-555-5555'),
    paciente(406, 8, false, '1965-07-09', '+58 414-666-6666'),
  ];

  // ── Disponibilidad y bloques de citas ────────────────────────────────────
  const disponibilidad = [];
  for (const diaSemana of [1, 2, 3, 5]) {
    disponibilidad.push({
      id: randomUUID(),
      medico_id: uid(101),
      sede_id: uid(201),
      dia_semana: diaSemana,
      fecha_especifica: null,
      hora_inicio: '08:30',
      hora_fin: '13:45',
      duracion_slot_minutos: 45,
      created_at: ahora,
    });
  }

  const citas = [];
  for (let d = 1; d <= 21; d += 1) {
    const referencia = new Date(fecha(d, 12));
    const diaSemana = referencia.getUTCDay();
    if (diaSemana === 0 || diaSemana === 6) continue;

    for (const [inicio, fin] of [
      ['08:00', '12:00'],
      ['14:00', '17:00'],
    ]) {
      const desde = minutosDesdeMedianoche(inicio);
      const hasta = minutosDesdeMedianoche(fin);
      for (let t = desde; t + 30 <= hasta; t += 30) {
        citas.push({
          id: randomUUID(),
          medico_id: uid(101),
          paciente_id: null,
          sede_id: uid(201),
          fecha_hora: fecha(d, Math.floor(t / 60), t % 60),
          duracion_minutos: 30,
          estado: 'disponible',
          hold_expira_en: null,
          confirmada_por: null,
          confirmada_en: null,
          motivo_consulta: null,
          creado_por: uid(1),
          created_at: ahora,
          updated_at: ahora,
          eliminado_en: null,
        });
      }
    }
  }

  const reservar = (dias, hora, minuto, pacienteId, estado, motivo, extra = {}) => {
    const fechaHora = fecha(dias, hora, minuto);
    const bloque = citas.find((c) => c.fecha_hora === fechaHora && c.estado === 'disponible');
    const datos = {
      paciente_id: pacienteId,
      estado,
      motivo_consulta: motivo,
      updated_at: ahora,
      ...extra,
    };
    if (bloque) {
      Object.assign(bloque, datos);
      return;
    }
    citas.push({
      id: randomUUID(),
      medico_id: uid(101),
      sede_id: uid(201),
      fecha_hora: fechaHora,
      duracion_minutos: 30,
      hold_expira_en: null,
      confirmada_por: null,
      confirmada_en: null,
      creado_por: uid(1),
      created_at: ahora,
      eliminado_en: null,
      ...datos,
    });
  };

  // Agenda de hoy
  reservar(0, 8, 0, uid(406), 'no_asistio', 'Control de dislipidemia');
  reservar(0, 8, 30, uid(401), 'confirmada', 'Control de hipertensión arterial', {
    confirmada_por: uid(2),
    confirmada_en: haceHoras(20),
  });
  reservar(0, 9, 0, uid(402), 'completada', 'Revisión post-infarto', {
    confirmada_por: uid(2),
    confirmada_en: haceHoras(48),
  });
  reservar(0, 10, 0, uid(403), 'recordatorio_enviado', 'Control de arritmia', {
    confirmada_por: uid(2),
    confirmada_en: haceHoras(72),
  });
  reservar(0, 11, 0, uid(404), 'apartada', 'Disnea y edema en miembros inferiores', {
    hold_expira_en: new Date(Date.now() + 30 * 60_000).toISOString(),
  });
  reservar(0, 14, 0, uid(405), 'confirmada', 'Cefalea y cifras tensionales elevadas', {
    confirmada_por: uid(2),
    confirmada_en: haceHoras(10),
  });

  // Próximas citas
  reservar(1, 9, 0, uid(401), 'confirmada', 'Control de hipertensión arterial', {
    confirmada_por: uid(2),
    confirmada_en: haceHoras(5),
  });
  reservar(3, 10, 30, uid(402), 'apartada', 'Revisión de resultados de laboratorio', {
    hold_expira_en: new Date(Date.now() + 25 * 60_000).toISOString(),
  });
  reservar(5, 15, 0, uid(403), 'confirmada', 'Control de anticoagulación', {
    confirmada_por: uid(2),
    confirmada_en: haceHoras(30),
  });

  // Historial
  reservar(-7, 9, 0, uid(401), 'completada', 'Control de hipertensión arterial', {
    confirmada_por: uid(2),
    confirmada_en: haceHoras(24 * 8),
  });
  reservar(-14, 10, 0, uid(402), 'completada', 'Revisión post-infarto', {
    confirmada_por: uid(2),
    confirmada_en: haceHoras(24 * 15),
  });
  reservar(-21, 11, 0, uid(403), 'no_asistio', 'Control de arritmia');
  reservar(-30, 9, 30, uid(406), 'cancelada', 'Control de dislipidemia');

  // ── Documentos clínicos ──────────────────────────────────────────────────
  const documento = (n, pacienteId, tipo, nombre, dias) => ({
    id: uid(n),
    paciente_id: uid(pacienteId),
    subido_por: uid(1),
    tipo,
    url: '',
    nombre_archivo: nombre,
    fecha: dia(dias),
    creado_por: uid(1),
    created_at: ahora,
    eliminado_en: null,
  });

  const documentos_clinicos = [
    documento(701, 401, 'otro', 'Ecocardiograma transtorácico — Informe.pdf', -12),
    documento(702, 401, 'receta', 'Receta — Losartán 50 mg.pdf', -5),
    documento(703, 402, 'otro', 'Holter 24 h — Informe.pdf', -20),
    documento(704, 403, 'otro', 'Electrocardiograma — Trazado.pdf', -8),
    documento(705, 404, 'referencia', 'Referencia — Valoración por cardiología intervencionista.pdf', -30),
    documento(706, 401, 'orden_medica', 'Orden — Perfil lipídico.pdf', -6),
    documento(707, 402, 'otro', 'Informe de alta hospitalaria.pdf', -18),
  ];

  // ── Tratamientos ─────────────────────────────────────────────────────────
  const tratamiento = (n, pacienteId, nombre, descripcion, inicio, duracion, estado, recomendaciones) => ({
    id: uid(n),
    paciente_id: uid(pacienteId),
    medico_id: uid(101),
    nombre_tratamiento: nombre,
    descripcion,
    fecha_inicio: dia(inicio),
    duracion_estimada_texto: duracion,
    estado,
    recomendaciones_proxima_consulta: recomendaciones,
    creado_por: uid(1),
    created_at: ahora,
    updated_at: ahora,
    eliminado_en: null,
  });

  const tratamientos = [
    tratamiento(
      801,
      401,
      'Control de hipertensión arterial',
      'Losartán 50 mg cada 12 horas + hidroclorotiazida 25 mg cada 24 horas. Dieta hiposódica y caminata de 30 minutos al día.',
      -90,
      '3 meses',
      'activo',
      'Traer registro de tensión arterial de las últimas 2 semanas. Realizar perfil lipídico con ayuno de 8 horas.'
    ),
    tratamiento(
      802,
      402,
      'Prevención secundaria post-infarto',
      'Aspirina 100 mg/día, atorvastatina 80 mg/día y bisoprolol 5 mg/día. Rehabilitación cardíaca supervisada.',
      -180,
      '6 meses',
      'activo',
      'No suspender el antiagregante. Control de lípidos en 4 semanas y evaluación de tolerancia al ejercicio.'
    ),
    tratamiento(
      803,
      403,
      'Manejo de fibrilación auricular',
      'Apixabán 5 mg cada 12 horas. Control de frecuencia con bisoprolol 2,5 mg/día.',
      -60,
      'Indefinido',
      'activo',
      'Evitar antiinflamatorios. Reportar cualquier sangrado o palpitación sostenida.'
    ),
    tratamiento(
      804,
      404,
      'Insuficiencia cardíaca con fracción de eyección reducida',
      'Sacubitrilo/valsartán, carvedilol, espironolactona y furosemida ajustada según peso y síntomas.',
      -120,
      'Indefinido',
      'activo',
      'Pesarse a diario. Consultar de inmediato si sube más de 2 kg en 3 días o aumenta la disnea.'
    ),
    tratamiento(
      805,
      405,
      'Hipertensión arterial en el embarazo',
      'Metildopa 250 mg cada 8 horas. Control prenatal conjunto con ginecología.',
      -45,
      'Hasta el parto',
      'finalizado',
      'Continuar control de presión arterial posparto y repetir laboratorio a las 6 semanas.'
    ),
    tratamiento(
      806,
      406,
      'Dislipidemia mixta',
      'Atorvastatina 40 mg/día. Cambios en el estilo de vida y control nutricional.',
      -100,
      '3 meses',
      'finalizado',
      'Repetir perfil lipídico y evaluar adherencia.'
    ),
  ];

  // ── Conversaciones y mensajes ────────────────────────────────────────────
  const conversaciones = [
    {
      id: uid(901),
      paciente_id: uid(401),
      medico_id: uid(101),
      estado: 'abierta',
      created_at: fecha(-10, 9, 0),
      updated_at: haceHoras(2),
    },
    {
      id: uid(902),
      paciente_id: uid(402),
      medico_id: uid(101),
      estado: 'abierta',
      created_at: fecha(-3, 10, 0),
      updated_at: haceHoras(26),
    },
  ];

  const mensaje = (n, conversacionId, autorId, autorRol, contenido, leido, horas) => ({
    id: uid(n),
    conversacion_id: uid(conversacionId),
    autor_id: uid(autorId),
    autor_rol: autorRol,
    contenido,
    leido,
    created_at: haceHoras(horas),
  });

  const mensajes = [
    mensaje(1001, 901, 3, 'paciente', 'Buenos días, doctor. ¿Debo tomar el losartán antes o después del desayuno?', true, 26),
    mensaje(1002, 901, 1, 'medico', 'Buenos días, María. Puede tomarlo con o sin comida, pero trate de hacerlo a la misma hora todos los días.', true, 25),
    mensaje(1003, 901, 3, 'paciente', 'Perfecto. He tenido 138/86 en las mañanas, ¿está bien?', false, 3),
    mensaje(1004, 901, 3, 'paciente', 'También quería confirmar mi cita de mañana.', false, 2),
    mensaje(1005, 902, 1, 'medico', 'José, recuerde traer los exámenes de laboratorio a su próxima consulta.', true, 50),
    mensaje(1006, 902, 4, 'paciente', 'Listo, doctor. Gracias.', false, 26),
  ];

  // ── Configuración global ─────────────────────────────────────────────────
  const configuracion = [
    { clave: 'laboratorio_cupo_maximo_diario', valor: 30 },
  ];

  // ── Tipos de estudio / catálogo ──────────────────────────────────────────
  const tipo = (
    n,
    nombre,
    categoria,
    definicion_campos,
    precio = null,
    mostrar_publico = true
  ) => ({
    id: uid(n),
    nombre,
    categoria,
    definicion_campos,
    visible_para_paciente_default: categoria !== 'consulta',
    precio,
    mostrar_publico,
    activo: true,
    created_at: ahora,
  });

  const tipos_estudio = [
    tipo(501, 'Hemograma completo', 'laboratorio', [
      { clave: 'hemoglobina', etiqueta: 'Hemoglobina', tipo_dato: 'numero', unidad: 'g/dL', rango_min: 13, rango_max: 17 },
      { clave: 'hematocrito', etiqueta: 'Hematocrito', tipo_dato: 'numero', unidad: '%', rango_min: 40, rango_max: 52 },
      { clave: 'leucocitos', etiqueta: 'Leucocitos', tipo_dato: 'numero', unidad: '10³/µL', rango_min: 4.5, rango_max: 11 },
      { clave: 'plaquetas', etiqueta: 'Plaquetas', tipo_dato: 'numero', unidad: '10³/µL', rango_min: 150, rango_max: 450 },
      { clave: 'neutrofilos', etiqueta: 'Neutrófilos', tipo_dato: 'numero', unidad: '%', rango_min: 40, rango_max: 70 },
    ], 20),
    tipo(502, 'Perfil lipídico', 'laboratorio', [
      { clave: 'colesterol_total', etiqueta: 'Colesterol total', tipo_dato: 'numero', unidad: 'mg/dL', rango_min: 125, rango_max: 200 },
      { clave: 'hdl', etiqueta: 'HDL', tipo_dato: 'numero', unidad: 'mg/dL', rango_min: 40, rango_max: 60 },
      { clave: 'ldl', etiqueta: 'LDL', tipo_dato: 'numero', unidad: 'mg/dL', rango_min: 0, rango_max: 100 },
      { clave: 'trigliceridos', etiqueta: 'Triglicéridos', tipo_dato: 'numero', unidad: 'mg/dL', rango_min: 0, rango_max: 150 },
    ], 25),
    tipo(503, 'Glicemia en ayunas', 'laboratorio', [
      { clave: 'glicemia', etiqueta: 'Glicemia en ayunas', tipo_dato: 'numero', unidad: 'mg/dL', rango_min: 70, rango_max: 100 },
    ], 10),
    tipo(504, 'Función renal', 'laboratorio', [
      { clave: 'creatinina', etiqueta: 'Creatinina', tipo_dato: 'numero', unidad: 'mg/dL', rango_min: 0.6, rango_max: 1.3 },
      { clave: 'urea', etiqueta: 'Urea', tipo_dato: 'numero', unidad: 'mg/dL', rango_min: 15, rango_max: 40 },
    ], 18),
    tipo(505, 'Electrolitos séricos', 'laboratorio', [
      { clave: 'sodio', etiqueta: 'Sodio', tipo_dato: 'numero', unidad: 'mEq/L', rango_min: 135, rango_max: 145 },
      { clave: 'potasio', etiqueta: 'Potasio', tipo_dato: 'numero', unidad: 'mEq/L', rango_min: 3.5, rango_max: 5.1 },
      { clave: 'cloro', etiqueta: 'Cloro', tipo_dato: 'numero', unidad: 'mEq/L', rango_min: 98, rango_max: 107 },
    ], 15),
    tipo(506, 'Perfil tiroideo', 'laboratorio', [
      { clave: 'tsh', etiqueta: 'TSH', tipo_dato: 'numero', unidad: 'µUI/mL', rango_min: 0.4, rango_max: 4 },
      { clave: 't4_libre', etiqueta: 'T4 libre', tipo_dato: 'numero', unidad: 'ng/dL', rango_min: 0.8, rango_max: 1.8 },
    ], 30),
    tipo(507, 'Hemoglobina glicosilada (HbA1c)', 'laboratorio', [
      { clave: 'hemoglobina_glicosilada', etiqueta: 'Hemoglobina glicosilada', tipo_dato: 'numero', unidad: '%', rango_min: 4, rango_max: 5.6 },
    ], 28),
    tipo(508, 'Coagulación (INR)', 'laboratorio', [
      { clave: 'inr', etiqueta: 'INR (tiempo de protrombina)', tipo_dato: 'numero', unidad: 'índice', rango_min: 0.8, rango_max: 1.2 },
    ], 22),
    tipo(509, 'Consulta general', 'consulta', [
      { clave: 'motivo', etiqueta: 'Motivo de consulta', tipo_dato: 'texto' },
      { clave: 'examen_fisico', etiqueta: 'Examen físico', tipo_dato: 'texto_largo' },
      { clave: 'diagnostico', etiqueta: 'Diagnóstico', tipo_dato: 'texto' },
      { clave: 'plan', etiqueta: 'Plan', tipo_dato: 'texto_largo' },
    ], 40),
    tipo(510, 'Ecocardiograma', 'imagen', [
      { clave: 'fraccion_eyeccion', etiqueta: 'Fracción de eyección', tipo_dato: 'numero', unidad: '%', rango_min: 55, rango_max: 70 },
      { clave: 'hallazgos', etiqueta: 'Hallazgos', tipo_dato: 'texto_largo' },
      { clave: 'conclusion', etiqueta: 'Conclusión', tipo_dato: 'texto_largo' },
    ], 60),
    tipo(511, 'Composición corporal', 'biometria', [
      { clave: 'peso', etiqueta: 'Peso', tipo_dato: 'numero', unidad: 'kg' },
      { clave: 'imc', etiqueta: 'Índice de masa corporal', tipo_dato: 'numero', unidad: 'kg/m²', rango_min: 18.5, rango_max: 24.9 },
      { clave: 'grasa_corporal', etiqueta: 'Grasa corporal', tipo_dato: 'numero', unidad: '%' },
      { clave: 'masa_muscular', etiqueta: 'Masa muscular', tipo_dato: 'numero', unidad: '%' },
      { clave: 'grasa_visceral', etiqueta: 'Grasa visceral', tipo_dato: 'numero', unidad: 'nivel', rango_min: 1, rango_max: 9 },
      { clave: 'masa_osea', etiqueta: 'Masa ósea', tipo_dato: 'numero', unidad: 'kg' },
      { clave: 'porcentaje_agua', etiqueta: 'Agua corporal', tipo_dato: 'numero', unidad: '%', rango_min: 50, rango_max: 65 },
      { clave: 'edad_metabolica', etiqueta: 'Edad metabólica', tipo_dato: 'numero', unidad: 'años' },
      { clave: 'tasa_metabolica_basal', etiqueta: 'Tasa metabólica basal', tipo_dato: 'numero', unidad: 'kcal' },
    ], null, false),
  ];

  // ── Estudios (laboratorio, imagen, consultas) ────────────────────────────
  const estudio = (n, pacienteId, tipoId, dias, estado, valores = {}) => ({
    id: uid(n),
    paciente_id: uid(pacienteId),
    medico_id: uid(101),
    tipo_estudio_id: uid(tipoId),
    fecha: dia(dias),
    estado,
    valores,
    visible_para_paciente: true,
    creado_por: uid(1),
    modificado_por: estado === 'completado' ? uid(1) : null,
    created_at: ahora,
    updated_at: ahora,
    eliminado_en: null,
  });

  const estudios = [
    estudio(1101, 401, 502, -5, 'completado', {
      colesterol_total: '232',
      hdl: '42',
      ldl: '148',
      trigliceridos: '168',
    }),
    estudio(1102, 401, 501, -2, 'pendiente'),
    estudio(1103, 401, 503, 0, 'pendiente'),
    estudio(1104, 402, 504, -3, 'completado', { creatinina: '1.5', urea: '52' }),
    estudio(1105, 403, 506, -1, 'pendiente'),
    estudio(1106, 404, 505, -4, 'completado', {
      sodio: '138',
      potasio: '5.6',
      cloro: '101',
    }),
    estudio(1107, 405, 503, -6, 'completado', { glicemia: '92' }),
    estudio(1108, 406, 507, -8, 'completado', { hemoglobina_glicosilada: '7.2' }),
    estudio(1109, 403, 508, -1, 'pendiente'),
    // Composición corporal (biometría) — tres tomas para el dashboard del paciente
    estudio(1110, 401, 511, -90, 'completado', {
      peso: '78.4',
      imc: '27.1',
      grasa_corporal: '33.5',
      masa_muscular: '29.8',
      grasa_visceral: '10',
      masa_osea: '2.6',
      porcentaje_agua: '47.2',
      edad_metabolica: '52',
      tasa_metabolica_basal: '1410',
    }),
    estudio(1111, 401, 511, -45, 'completado', {
      peso: '76.2',
      imc: '26.3',
      grasa_corporal: '31.8',
      masa_muscular: '30.6',
      grasa_visceral: '9',
      masa_osea: '2.6',
      porcentaje_agua: '48.5',
      edad_metabolica: '49',
      tasa_metabolica_basal: '1425',
    }),
    estudio(1112, 401, 511, -5, 'completado', {
      peso: '73.8',
      imc: '25.4',
      grasa_corporal: '30.1',
      masa_muscular: '31.9',
      grasa_visceral: '8',
      masa_osea: '2.7',
      porcentaje_agua: '50.3',
      edad_metabolica: '46',
      tasa_metabolica_basal: '1450',
    }),
  ];

  // ── Mediciones de composición corporal (bioimpedancia) ───────────────────
  const medicionCorporal = (n, pacienteId, dias, datos, notas) => ({
    id: uid(n),
    paciente_id: uid(pacienteId),
    fecha: dia(dias),
    ...datos,
    notas,
    origen: 'manual',
    registrado_por: uid(1),
    actualizado_por: uid(1),
    created_at: ahora,
    updated_at: ahora,
    eliminado_en: null,
  });

  const mediciones_composicion_corporal = [
    medicionCorporal(
      1301,
      401,
      -90,
      {
        edad_anios: 59,
        genero: 'Mujer',
        altura_cm: 170,
        puntuacion_condicion_fisica: 71.5,
        peso_kg: 78.4,
        imc: 27.1,
        grasa_corporal_pct: 33.5,
        masa_grasa_kg: 26.26,
        grasa_visceral_indice: 10,
        grasa_subcutanea_pct: 27.6,
        masa_grasa_subcutanea_kg: 21.64,
        masa_libre_grasa_kg: 52.1,
        masa_magra_blanda_kg: 49.5,
        masa_muscular_kg: 33.8,
        masa_muscular_esqueletica_kg: 28.1,
        masa_muscular_esqueletica_pct: 38.4,
        indice_masa_muscular_pct: 68.4,
        smi: 6.6,
        masa_osea_kg: 2.6,
        proporcion_hueso_pct: 3.3,
        agua_corporal_total_pct: 47.2,
        agua_corporal_l: 37.0,
        proteinas_pct: 18.2,
        proteina_kg: 14.27,
        metabolismo_basal_kcal: 1410,
        edad_metabolica_anios: 52,
        peso_deseado_kg: 69.9,
        control_peso_kg: -8.5,
        control_grasa_kg: -8.1,
        control_muscular_kg: -0.4,
        complexion: 'Robusta',
        frecuencia_cardiaca_reposo_lpm: 76,
        relacion_cintura_cadera: 0.91,
        clasificacion_corporal: 'Sobrepeso',
        recomendaciones:
          'Reducir el aporte de grasa saturada y azúcares añadidos.\nAumentar el consumo de proteínas magras y vegetales.\nCaminar 30 minutos diarios, cinco días a la semana.',
        equilibrio_superior: 'Ligeramente desequilibrado',
        equilibrio_inferior: 'Ligeramente desequilibrado',
        equilibrio_superior_inferior: 'Ligeramente desequilibrado',
        brazo_izquierdo_masa_magra_blanda_kg: 2.12,
        brazo_izquierdo_masa_magra_blanda_pct: 81.5,
        brazo_derecho_masa_magra_blanda_kg: 2.17,
        brazo_derecho_masa_magra_blanda_pct: 83.0,
        tronco_masa_magra_blanda_kg: 21.2,
        tronco_masa_magra_blanda_pct: 88.4,
        pierna_izquierda_masa_magra_blanda_kg: 6.55,
        pierna_izquierda_masa_magra_blanda_pct: 82.1,
        pierna_derecha_masa_magra_blanda_kg: 6.7,
        pierna_derecha_masa_magra_blanda_pct: 84.0,
        brazo_izquierdo_masa_magra_kg: 1.88,
        brazo_izquierdo_masa_magra_pct: 121.4,
        brazo_derecho_masa_magra_kg: 1.91,
        brazo_derecho_masa_magra_pct: 123.2,
        tronco_masa_magra_kg: 20.4,
        tronco_masa_magra_pct: 143.8,
        pierna_izquierda_masa_magra_kg: 6.3,
        pierna_izquierda_masa_magra_pct: 112.7,
        pierna_derecha_masa_magra_kg: 6.38,
        pierna_derecha_masa_magra_pct: 113.5,
        brazo_izquierdo_proporcion_muscular_pct: 2.8,
        brazo_derecho_proporcion_muscular_pct: 2.9,
        tronco_proporcion_muscular_pct: 30.6,
        pierna_izquierda_proporcion_muscular_pct: 9.7,
        pierna_derecha_proporcion_muscular_pct: 9.9,
        brazo_izquierdo_grasa_segmentaria_pct: 4.9,
        brazo_derecho_grasa_segmentaria_pct: 4.9,
        tronco_grasa_segmentaria_pct: 20.8,
        pierna_izquierda_grasa_segmentaria_pct: 5.2,
        pierna_derecha_grasa_segmentaria_pct: 5.2,
        evaluaciones_escala: {
          estados: {
            agua_corporal_l: 'por debajo',
            proteina_kg: 'por encima',
            masa_osea_kg: 'por debajo',
            masa_grasa_kg: 'por encima',
            masa_libre_grasa_kg: 'normal',
            grasa_subcutanea_pct: 'elevado',
            masa_grasa_subcutanea_kg: 'elevado',
            metabolismo_basal_kcal: 'normal',
            masa_muscular_esqueletica_kg: 'por encima',
            indice_masa_muscular_pct: 'normal',
            masa_muscular_esqueletica_pct: 'normal',
            proporcion_hueso_pct: 'bajo',
            proteinas_pct: 'elevado',
            agua_corporal_total_pct: 'por debajo',
            smi: 'límite inferior',
            relacion_cintura_cadera: 'por encima',
          },
          rangos: {
            agua_corporal_l: { min: 31.2, max: 40.6, texto: '31.2~40.6' },
            proteina_kg: { min: 10.3, max: 12.6, texto: '10.3~12.6' },
            masa_osea_kg: { min: 2.3, max: 2.9, texto: '2.3~2.9' },
            masa_grasa_kg: { min: 15.4, max: 25.4, texto: '15.4~25.4' },
            masa_libre_grasa_kg: { min: 44.2, max: 54.0, texto: '44.2~54.0' },
            grasa_subcutanea_pct: { min: 8.6, max: 16.7, texto: '8.6~16.7' },
            masa_grasa_subcutanea_kg: { min: 5.67, max: 11.01, texto: '5.67~11.01' },
            metabolismo_basal_kcal: { min: 1310, max: 1528, texto: '1310~1528' },
            masa_muscular_esqueletica_kg: { min: 20.5, max: 25.1, texto: '20.5~25.1' },
            indice_masa_muscular_pct: { min: 65.5, max: 80.1, texto: '65.5~80.1' },
            masa_muscular_esqueletica_pct: { min: 37.9, max: 46.5, texto: '37.9~46.5' },
            proporcion_hueso_pct: { min: 4.5, max: 7.6, texto: '4.5~7.6' },
            proteinas_pct: { min: 13.9, max: 17, texto: '13.9~17' },
            agua_corporal_total_pct: { min: 50, max: 65, texto: '50~65' },
            smi: { min: 7, max: 8.6, texto: '7~8.6' },
            relacion_cintura_cadera: { min: 0, max: 0.9, texto: '<=0.9' },
          },
          segmentos: {
            equilibrio: {
              brazo_izquierdo: 'Cumplida',
              brazo_derecho: 'Cumplida',
              tronco: 'Cumplida',
              pierna_izquierda: 'Por debajo',
              pierna_derecha: 'Por debajo',
            },
            analisis: {
              brazo_izquierdo: 'Alto',
              brazo_derecho: 'Alto',
              tronco: 'Alto',
              pierna_izquierda: 'Cumplida',
              pierna_derecha: 'Cumplida',
            },
            proporcion_muscular: {
              brazo_izquierdo: 'Cumplida',
              brazo_derecho: 'Cumplida',
              tronco: 'Cumplida',
              pierna_izquierda: 'Por debajo',
              pierna_derecha: 'Por debajo',
            },
            grasa: {
              brazo_izquierdo: 'Alto',
              brazo_derecho: 'Alto',
              tronco: 'Alto',
              pierna_izquierda: 'Cumplida',
              pierna_derecha: 'Cumplida',
            },
          },
          evaluacion_nutricional: {
            agua_corporal: 'normal',
            proteina: 'normal',
            masa_grasa: 'normal',
            masa_osea: 'normal',
          },
          fuerza_corporal: {
            superior: 'normal',
            inferior: 'normal',
            musculo: 'normal',
          },
        },
      },
      'Evaluación inicial en consulta de cardiología. Inicia plan de alimentación y actividad física.'
    ),
    medicionCorporal(
      1302,
      401,
      -45,
      {
        edad_anios: 59,
        genero: 'Mujer',
        altura_cm: 170,
        puntuacion_condicion_fisica: 76.0,
        peso_kg: 76.2,
        imc: 26.3,
        grasa_corporal_pct: 31.8,
        masa_grasa_kg: 24.23,
        grasa_visceral_indice: 9,
        grasa_subcutanea_pct: 25.9,
        masa_grasa_subcutanea_kg: 19.74,
        masa_libre_grasa_kg: 52.0,
        masa_magra_blanda_kg: 49.4,
        masa_muscular_kg: 34.9,
        masa_muscular_esqueletica_kg: 29.3,
        masa_muscular_esqueletica_pct: 39.3,
        indice_masa_muscular_pct: 70.6,
        smi: 6.9,
        masa_osea_kg: 2.6,
        proporcion_hueso_pct: 3.4,
        agua_corporal_total_pct: 48.5,
        agua_corporal_l: 37.0,
        proteinas_pct: 18.6,
        proteina_kg: 14.17,
        metabolismo_basal_kcal: 1425,
        edad_metabolica_anios: 49,
        peso_deseado_kg: 69.9,
        control_peso_kg: -6.3,
        control_grasa_kg: -6.0,
        control_muscular_kg: -0.3,
        complexion: 'Robusta',
        frecuencia_cardiaca_reposo_lpm: 72,
        relacion_cintura_cadera: 0.9,
        clasificacion_corporal: 'Sobrepeso',
        recomendaciones:
          'Mantener el déficit calórico moderado y la ingesta proteica.\nContinuar con caminatas diarias y añadir dos sesiones de fuerza.\nReevaluar hidratación en la próxima medición.',
        equilibrio_superior: 'Ligeramente desequilibrado',
        equilibrio_inferior: 'Ligeramente desequilibrado',
        equilibrio_superior_inferior: 'Ligeramente desequilibrado',
        brazo_izquierdo_masa_magra_blanda_kg: 2.14,
        brazo_izquierdo_masa_magra_blanda_pct: 84.2,
        brazo_derecho_masa_magra_blanda_kg: 2.19,
        brazo_derecho_masa_magra_blanda_pct: 85.8,
        tronco_masa_magra_blanda_kg: 21.3,
        tronco_masa_magra_blanda_pct: 90.1,
        pierna_izquierda_masa_magra_blanda_kg: 6.7,
        pierna_izquierda_masa_magra_blanda_pct: 84.9,
        pierna_derecha_masa_magra_blanda_kg: 6.8,
        pierna_derecha_masa_magra_blanda_pct: 86.0,
        brazo_izquierdo_masa_magra_kg: 1.95,
        brazo_izquierdo_masa_magra_pct: 128.4,
        brazo_derecho_masa_magra_kg: 1.98,
        brazo_derecho_masa_magra_pct: 130.2,
        tronco_masa_magra_kg: 21.0,
        tronco_masa_magra_pct: 151.6,
        pierna_izquierda_masa_magra_kg: 6.55,
        pierna_izquierda_masa_magra_pct: 118.9,
        pierna_derecha_masa_magra_kg: 6.62,
        pierna_derecha_masa_magra_pct: 119.6,
        brazo_izquierdo_proporcion_muscular_pct: 3.0,
        brazo_derecho_proporcion_muscular_pct: 3.1,
        tronco_proporcion_muscular_pct: 31.4,
        pierna_izquierda_proporcion_muscular_pct: 10.2,
        pierna_derecha_proporcion_muscular_pct: 10.4,
        brazo_izquierdo_grasa_segmentaria_pct: 4.5,
        brazo_derecho_grasa_segmentaria_pct: 4.5,
        tronco_grasa_segmentaria_pct: 19.4,
        pierna_izquierda_grasa_segmentaria_pct: 4.8,
        pierna_derecha_grasa_segmentaria_pct: 4.8,
        evaluaciones_escala: {
          estados: {
            agua_corporal_l: 'por debajo',
            proteina_kg: 'por encima',
            masa_osea_kg: 'por debajo',
            masa_grasa_kg: 'por encima',
            masa_libre_grasa_kg: 'normal',
            grasa_subcutanea_pct: 'elevado',
            masa_grasa_subcutanea_kg: 'elevado',
            metabolismo_basal_kcal: 'normal',
            masa_muscular_esqueletica_kg: 'por encima',
            indice_masa_muscular_pct: 'normal',
            masa_muscular_esqueletica_pct: 'normal',
            proporcion_hueso_pct: 'bajo',
            proteinas_pct: 'elevado',
            agua_corporal_total_pct: 'por debajo',
            smi: 'normal',
            relacion_cintura_cadera: 'normal',
          },
          rangos: {
            agua_corporal_l: { min: 31.6, max: 41.3, texto: '31.6~41.3' },
            proteina_kg: { min: 10.5, max: 12.8, texto: '10.5~12.8' },
            masa_osea_kg: { min: 2.4, max: 3.0, texto: '2.4~3.0' },
            masa_grasa_kg: { min: 15.8, max: 26.1, texto: '15.8~26.1' },
            masa_libre_grasa_kg: { min: 44.8, max: 54.7, texto: '44.8~54.7' },
            grasa_subcutanea_pct: { min: 8.6, max: 16.7, texto: '8.6~16.7' },
            masa_grasa_subcutanea_kg: { min: 5.67, max: 11.01, texto: '5.67~11.01' },
            metabolismo_basal_kcal: { min: 1320, max: 1540, texto: '1320~1540' },
            masa_muscular_esqueletica_kg: { min: 20.9, max: 25.5, texto: '20.9~25.5' },
            indice_masa_muscular_pct: { min: 65.5, max: 80.1, texto: '65.5~80.1' },
            masa_muscular_esqueletica_pct: { min: 38.6, max: 47.2, texto: '38.6~47.2' },
            proporcion_hueso_pct: { min: 4.5, max: 7.6, texto: '4.5~7.6' },
            proteinas_pct: { min: 13.9, max: 17, texto: '13.9~17' },
            agua_corporal_total_pct: { min: 50, max: 65, texto: '50~65' },
            smi: { min: 7, max: 8.6, texto: '7~8.6' },
            relacion_cintura_cadera: { min: 0, max: 0.9, texto: '<=0.9' },
          },
          segmentos: {
            equilibrio: {
              brazo_izquierdo: 'Cumplida',
              brazo_derecho: 'Cumplida',
              tronco: 'Cumplida',
              pierna_izquierda: 'Por debajo',
              pierna_derecha: 'Por debajo',
            },
            analisis: {
              brazo_izquierdo: 'Alto',
              brazo_derecho: 'Alto',
              tronco: 'Alto',
              pierna_izquierda: 'Cumplida',
              pierna_derecha: 'Cumplida',
            },
            proporcion_muscular: {
              brazo_izquierdo: 'Cumplida',
              brazo_derecho: 'Cumplida',
              tronco: 'Cumplida',
              pierna_izquierda: 'Por debajo',
              pierna_derecha: 'Por debajo',
            },
            grasa: {
              brazo_izquierdo: 'Alto',
              brazo_derecho: 'Alto',
              tronco: 'Alto',
              pierna_izquierda: 'Cumplida',
              pierna_derecha: 'Cumplida',
            },
          },
          evaluacion_nutricional: {
            agua_corporal: 'normal',
            proteina: 'normal',
            masa_grasa: 'normal',
            masa_osea: 'normal',
          },
          fuerza_corporal: {
            superior: 'normal',
            inferior: 'normal',
            musculo: 'normal',
          },
        },
      },
      'Control a las 6 semanas. Buena adherencia al plan; descenso sostenido de peso y grasa visceral.'
    ),
    medicionCorporal(
      1303,
      401,
      -5,
      {
        edad_anios: 59,
        genero: 'Mujer',
        altura_cm: 170,
        puntuacion_condicion_fisica: 82.0,
        peso_kg: 73.8,
        imc: 25.4,
        grasa_corporal_pct: 30.1,
        masa_grasa_kg: 22.21,
        grasa_visceral_indice: 8,
        grasa_subcutanea_pct: 24.3,
        masa_grasa_subcutanea_kg: 17.93,
        masa_libre_grasa_kg: 51.6,
        masa_magra_blanda_kg: 48.9,
        masa_muscular_kg: 36.1,
        masa_muscular_esqueletica_kg: 30.1,
        masa_muscular_esqueletica_pct: 40.8,
        indice_masa_muscular_pct: 72.8,
        smi: 7.0,
        masa_osea_kg: 2.7,
        proporcion_hueso_pct: 3.7,
        agua_corporal_total_pct: 50.3,
        agua_corporal_l: 37.1,
        proteinas_pct: 19.1,
        proteina_kg: 14.1,
        metabolismo_basal_kcal: 1450,
        edad_metabolica_anios: 46,
        peso_deseado_kg: 69.9,
        control_peso_kg: -3.9,
        control_grasa_kg: -3.9,
        control_muscular_kg: 0,
        complexion: 'Normal',
        frecuencia_cardiaca_reposo_lpm: 68,
        relacion_cintura_cadera: 0.88,
        clasificacion_corporal: 'Sobrepeso',
        recomendaciones:
          'Mantener el patrón alimentario actual y la ingesta de proteínas.\nContinuar el entrenamiento de fuerza para preservar masa muscular.\nRepetir la medición en 8 semanas.',
        equilibrio_superior: 'Equilibrado',
        equilibrio_inferior: 'Equilibrado',
        equilibrio_superior_inferior: 'Equilibrado',
        brazo_izquierdo_masa_magra_blanda_kg: 2.15,
        brazo_izquierdo_masa_magra_blanda_pct: 88.5,
        brazo_derecho_masa_magra_blanda_kg: 2.18,
        brazo_derecho_masa_magra_blanda_pct: 90.1,
        tronco_masa_magra_blanda_kg: 21.5,
        tronco_masa_magra_blanda_pct: 92.4,
        pierna_izquierda_masa_magra_blanda_kg: 6.7,
        pierna_izquierda_masa_magra_blanda_pct: 89.8,
        pierna_derecha_masa_magra_blanda_kg: 6.75,
        pierna_derecha_masa_magra_blanda_pct: 90.6,
        brazo_izquierdo_masa_magra_kg: 2.0,
        brazo_izquierdo_masa_magra_pct: 136.5,
        brazo_derecho_masa_magra_kg: 2.03,
        brazo_derecho_masa_magra_pct: 138.2,
        tronco_masa_magra_kg: 21.4,
        tronco_masa_magra_pct: 157.3,
        pierna_izquierda_masa_magra_kg: 6.65,
        pierna_izquierda_masa_magra_pct: 122.8,
        pierna_derecha_masa_magra_kg: 6.7,
        pierna_derecha_masa_magra_pct: 123.4,
        brazo_izquierdo_proporcion_muscular_pct: 3.4,
        brazo_derecho_proporcion_muscular_pct: 3.5,
        tronco_proporcion_muscular_pct: 32.6,
        pierna_izquierda_proporcion_muscular_pct: 10.7,
        pierna_derecha_proporcion_muscular_pct: 10.9,
        brazo_izquierdo_grasa_segmentaria_pct: 4.0,
        brazo_derecho_grasa_segmentaria_pct: 4.0,
        tronco_grasa_segmentaria_pct: 17.8,
        pierna_izquierda_grasa_segmentaria_pct: 4.3,
        pierna_derecha_grasa_segmentaria_pct: 4.3,
        evaluaciones_escala: {
          estados: {
            agua_corporal_l: 'normal',
            proteina_kg: 'por encima',
            masa_osea_kg: 'por debajo',
            masa_grasa_kg: 'por encima',
            masa_libre_grasa_kg: 'normal',
            grasa_subcutanea_pct: 'elevado',
            masa_grasa_subcutanea_kg: 'elevado',
            metabolismo_basal_kcal: 'normal',
            masa_muscular_esqueletica_kg: 'normal',
            indice_masa_muscular_pct: 'normal',
            masa_muscular_esqueletica_pct: 'normal',
            proporcion_hueso_pct: 'bajo',
            proteinas_pct: 'elevado',
            agua_corporal_total_pct: 'normal',
            smi: 'normal',
            relacion_cintura_cadera: 'normal',
          },
          rangos: {
            agua_corporal_l: { min: 33, max: 42.9, texto: '33~42.9' },
            proteina_kg: { min: 9.16, max: 11.19, texto: '9.16~11.19' },
            masa_osea_kg: { min: 3, max: 5, texto: '3~5' },
            masa_grasa_kg: { min: 7.26, max: 14.52, texto: '7.26~14.52' },
            masa_libre_grasa_kg: { min: 46.36, max: 56.66, texto: '46.36~56.66' },
            grasa_subcutanea_pct: { min: 8.6, max: 16.7, texto: '8.6~16.7' },
            masa_grasa_subcutanea_kg: { min: 5.67, max: 11.01, texto: '5.67~11.01' },
            metabolismo_basal_kcal: { min: 1458.2, max: 1702.2, texto: '1458.2~1702.2' },
            masa_muscular_esqueletica_kg: { min: 25.99, max: 31.76, texto: '25.99~31.76' },
            indice_masa_muscular_pct: { min: 65.5, max: 80.1, texto: '65.5~80.1' },
            masa_muscular_esqueletica_pct: { min: 39.4, max: 48.2, texto: '39.4~48.2' },
            proporcion_hueso_pct: { min: 4.5, max: 7.6, texto: '4.5~7.6' },
            proteinas_pct: { min: 13.9, max: 17, texto: '13.9~17' },
            agua_corporal_total_pct: { min: 50, max: 65, texto: '50~65' },
            smi: { min: 7, max: 8.6, texto: '7~8.6' },
            relacion_cintura_cadera: { min: 0, max: 0.9, texto: '<=0.9' },
          },
          segmentos: {
            equilibrio: {
              brazo_izquierdo: 'Cumplida',
              brazo_derecho: 'Cumplida',
              tronco: 'Cumplida',
              pierna_izquierda: 'Cumplida',
              pierna_derecha: 'Cumplida',
            },
            analisis: {
              brazo_izquierdo: 'Alto',
              brazo_derecho: 'Alto',
              tronco: 'Alto',
              pierna_izquierda: 'Cumplida',
              pierna_derecha: 'Cumplida',
            },
            proporcion_muscular: {
              brazo_izquierdo: 'Cumplida',
              brazo_derecho: 'Cumplida',
              tronco: 'Cumplida',
              pierna_izquierda: 'Por debajo',
              pierna_derecha: 'Por debajo',
            },
            grasa: {
              brazo_izquierdo: 'Alto',
              brazo_derecho: 'Alto',
              tronco: 'Alto',
              pierna_izquierda: 'Cumplida',
              pierna_derecha: 'Cumplida',
            },
          },
          evaluacion_nutricional: {
            agua_corporal: 'normal',
            proteina: 'normal',
            masa_grasa: 'normal',
            masa_osea: 'normal',
          },
          fuerza_corporal: {
            superior: 'normal',
            inferior: 'normal',
            musculo: 'normal',
          },
        },
      },
      'Control reciente. Hidratación en rango y grasa visceral dentro de referencia. Continuar seguimiento.'
    ),
  ];

  // ── Citas de laboratorio (por día, cupo diario) ──────────────────────────
  const citaLaboratorio = (n, pacienteId, dias, estado = 'confirmada') => ({
    id: uid(n),
    paciente_id: uid(pacienteId),
    fecha: dia(dias),
    estado,
    creado_por: uid(2),
    created_at: ahora,
    updated_at: ahora,
    eliminado_en: null,
  });

  const citas_laboratorio = [
    citaLaboratorio(1201, 401, 0, 'completada'),
    citaLaboratorio(1202, 402, 0, 'confirmada'),
    citaLaboratorio(1203, 403, 0, 'confirmada'),
    citaLaboratorio(1204, 404, 0, 'cancelada'),
    citaLaboratorio(1205, 405, 1, 'confirmada'),
    citaLaboratorio(1206, 406, 1, 'confirmada'),
    citaLaboratorio(1207, 401, 2, 'confirmada'),
  ];

  return {
    sedes,
    usuarios,
    medicos,
    medico_sede,
    pacientes,
    historia_clinica_base: [],
    configuracion,
    disponibilidad,
    agenda_bloqueos: [],
    citas,
    notificaciones: [],
    citas_laboratorio,
    documentos_clinicos,
    tratamientos,
    conversaciones,
    mensajes,
    tipos_estudio,
    estudios,
    estudio_adjuntos: [],
    mediciones_composicion_corporal,
  };
}
