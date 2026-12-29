/**
 * Smoke test de la API demo.
 * Uso: node scripts/smoke.mjs  (con el backend corriendo en :4000)
 */
const BASE = process.env.API_URL || 'http://localhost:4000/api';

let fallos = 0;
const ok = (nombre, condicion, extra = '') => {
  console.log(`${condicion ? '✓' : '✗'} ${nombre}${extra ? ` — ${extra}` : ''}`);
  if (!condicion) fallos += 1;
};

async function pedir(ruta, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${BASE}${ruta}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function pedirBinario(ruta, { token } = {}) {
  const res = await fetch(`${BASE}${ruta}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return {
    status: res.status,
    contentType: res.headers.get('content-type') || '',
    bytes: buf.length,
    magic: buf.subarray(0, 5).toString('latin1'),
  };
}

const login = async (email, password) => {
  const { status, json } = await pedir('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  if (status !== 200) throw new Error(`Login falló para ${email}: ${json.error}`);
  return json.datos;
};

const main = async () => {
  const salud = await fetch(BASE.replace(/\/api$/, '/health'));
  ok('health', salud.status === 200);

  const medico = await login('ebujanda@unicardioha.com', 'Cardio2026*');
  const staff = await login('nbujanda@unicardioha.com', 'Lab2026*');
  const paciente = await login('paciente@unicardioha.com', 'Paciente2026*');
  ok('login de los tres roles', Boolean(medico.token && staff.token && paciente.token));

  const dash = await pedir('/dashboard/resumen', { token: medico.token });
  ok('dashboard médico', dash.status === 200 && dash.json.datos.kpis.pacientes > 0);

  const pacientes = await pedir('/pacientes', { token: medico.token });
  ok('lista de pacientes', pacientes.status === 200 && pacientes.json.datos.length >= 6);

  const perfil = await pedir('/pacientes/mi-perfil', { token: paciente.token });
  ok('perfil del paciente', perfil.status === 200 && perfil.json.datos.nombre === 'María González');

  const disponibles = await pedir('/citas/disponibles', { token: paciente.token });
  ok('bloques disponibles', disponibles.status === 200 && disponibles.json.datos.length > 0);

  const bloque = disponibles.json.datos[0];
  const apartada = await pedir(`/citas/${bloque.id}/apartar`, {
    method: 'POST',
    token: paciente.token,
    body: { motivo_consulta: 'Prueba automática' },
  });
  ok('apartar cita', apartada.status === 200 && apartada.json.datos.cita.estado === 'apartada');

  const confirmada = await pedir(`/citas/${bloque.id}/confirmar`, {
    method: 'POST',
    token: staff.token,
  });
  ok('confirmar cita (staff)', confirmada.status === 200 && confirmada.json.datos.estado === 'confirmada');

  const doble = await pedir(`/citas/${bloque.id}/apartar`, {
    method: 'POST',
    token: paciente.token,
    body: {},
  });
  ok('bloqueo de doble reserva', doble.status === 409);

  const examenes = await pedir('/laboratorio/examenes?estado=pendiente', { token: staff.token });
  ok('exámenes pendientes (bioanalista)', examenes.status === 200 && examenes.json.datos.length > 0);

  if (examenes.json.datos.length > 0) {
    const examen = examenes.json.datos[0];
    const resultados = examen.parametros.map((p, i) => ({
      parametro_id: p.id,
      valor: i === 0 ? '999' : '10',
    }));
    const carga = await pedir(`/laboratorio/examenes/${examen.id}/resultados`, {
      method: 'POST',
      token: staff.token,
      body: { resultados },
    });
    ok(
      'cargar resultados y detectar fuera de rango',
      carga.status === 200 &&
        carga.json.datos.estado === 'cargado' &&
        carga.json.datos.resultados.some((r) => r.fuera_de_rango)
    );
  }

  const docs = await pedir('/documentos', { token: paciente.token });
  ok('documentos del paciente', docs.status === 200);

  const conversaciones = await pedir('/conversaciones/mias', { token: paciente.token });
  ok('conversaciones del paciente', conversaciones.status === 200 && conversaciones.json.datos.length > 0);

  if (conversaciones.json.datos.length > 0) {
    const conv = conversaciones.json.datos[0];
    const envio = await pedir(`/conversaciones/${conv.id}/mensajes`, {
      method: 'POST',
      token: paciente.token,
      body: { contenido: 'Mensaje de prueba automática.' },
    });
    ok('enviar mensaje', envio.status === 201 && envio.json.datos.contenido.includes('prueba'));
  }

  // ── Fase 3: landing pública, precios y citas de laboratorio ─────────────
  const preciosPublicos = await pedir('/publico/precios');
  const itemsPrecios = preciosPublicos.json.datos ?? [];
  ok(
    'landing: /publico/precios sin token',
    preciosPublicos.status === 200 && itemsPrecios.length > 0
  );
  ok(
    'precios públicos solo exponen nombre, categoría y precio',
    itemsPrecios.every((item) => {
      const claves = Object.keys(item).sort().join(',');
      return claves === 'categoria,nombre,precio';
    })
  );
  ok(
    'precios públicos no exponen definicion_campos',
    itemsPrecios.every((item) => item.definicion_campos === undefined)
  );

  const hoyCaracas = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [anioHoy, mesHoy, diaHoy] = hoyCaracas.split('-').map(Number);
  const fechaBase = new Date(Date.UTC(anioHoy, mesHoy - 1, diaHoy + 15));
  // El laboratorio no atiende los domingos por defecto: mover al lunes si cae domingo.
  while (fechaBase.getUTCDay() === 0) fechaBase.setUTCDate(fechaBase.getUTCDate() + 1);
  const fechaObjetivo = fechaBase.toISOString().slice(0, 10);
  const mesObjetivo = fechaObjetivo.slice(0, 7);

  const dispPublica = await pedir(
    `/publico/disponibilidad-laboratorio?mes=${mesObjetivo}`
  );
  const diasDisp = dispPublica.json.datos ?? [];
  ok(
    'landing: disponibilidad pública sin token ni datos de pacientes',
    dispPublica.status === 200 &&
      diasDisp.length >= 28 &&
      diasDisp.every((dia) => {
        const claves = Object.keys(dia).sort().join(',');
        return claves === 'cupos_restantes,fecha';
      })
  );

  const dispAutenticada = await pedir(
    `/citas-laboratorio/disponibilidad?mes=${mesObjetivo}`
  );
  ok('disponibilidad autenticada', dispAutenticada.status === 200);

  const miasLab = await pedir('/citas-laboratorio/mias', { token: paciente.token });
  ok(
    'citas de laboratorio propias del paciente',
    miasLab.status === 200 && Array.isArray(miasLab.json.datos)
  );

  let creadasLab = 0;
  for (let i = 0; i < 30; i += 1) {
    const respuesta = await pedir('/citas-laboratorio', {
      method: 'POST',
      token: paciente.token,
      body: { fecha: fechaObjetivo },
    });
    if (
      respuesta.status === 201 &&
      respuesta.json.datos?.cita?.estado === 'confirmada'
    ) {
      creadasLab += 1;
    }
  }
  ok('crear 30 citas de laboratorio con cupo (confirmación automática)', creadasLab === 30);

  const sinCupo = await pedir('/citas-laboratorio', {
    method: 'POST',
    token: paciente.token,
    body: { fecha: fechaObjetivo },
  });
  ok(
    'cupo lleno responde 409 y sugiere próximo día con cupo',
    sinCupo.status === 409 &&
      Boolean(sinCupo.json.detalles?.proximo_dia_con_cupo) &&
      sinCupo.json.detalles.proximo_dia_con_cupo !== fechaObjetivo
  );

  const agendaLab = await pedir(
    `/citas-laboratorio?fecha=${fechaObjetivo}`,
    { token: staff.token }
  );
  ok(
    'el 409 no crea registro y la agenda muestra cupo lleno',
    agendaLab.status === 200 &&
      agendaLab.json.datos.total === 30 &&
      agendaLab.json.datos.citas.length === 30 &&
      agendaLab.json.datos.cupos_restantes === 0
  );

  const dispLlena = await pedir(
    `/publico/disponibilidad-laboratorio?mes=${mesObjetivo}`
  );
  const diaLleno = (dispLlena.json.datos ?? []).find(
    (dia) => dia.fecha === fechaObjetivo
  );
  ok(
    'disponibilidad pública refleja 0 cupos restantes',
    diaLleno?.cupos_restantes === 0
  );

  const citaLabId = agendaLab.json.datos.citas[0].id;
  const estadoLab = await pedir(`/citas-laboratorio/${citaLabId}/estado`, {
    method: 'PATCH',
    token: staff.token,
    body: { estado: 'completada' },
  });
  ok(
    'staff actualiza estado de cita de laboratorio',
    estadoLab.status === 200 && estadoLab.json.datos.estado === 'completada'
  );

  const agendaLabMedico = await pedir(
    `/citas-laboratorio?fecha=${fechaObjetivo}`,
    { token: medico.token }
  );
  ok('médico consulta agenda de laboratorio', agendaLabMedico.status === 200);

  const tiposStaff = await pedir('/tipos-estudio', { token: staff.token });
  ok('staff lista tipos de estudio', tiposStaff.status === 200);

  // Ocultar un tipo en la landing pública y verificar que desaparece.
  const tipoVisible = (tiposStaff.json.datos ?? []).find(
    (tipo) => tipo.mostrar_publico !== false && tipo.activo !== false
  );
  if (tipoVisible) {
    const ocultar = await pedir(`/tipos-estudio/${tipoVisible.id}`, {
      method: 'PATCH',
      token: staff.token,
      body: { mostrar_publico: false },
    });
    const preciosOculto = await pedir('/publico/precios');
    const nombresOcultos = (preciosOculto.json.datos ?? []).map((p) => p.nombre);
    ok(
      'staff oculta tipo de estudio y no aparece en /publico/precios',
      ocultar.status === 200 &&
        ocultar.json.datos.mostrar_publico === false &&
        !nombresOcultos.includes(tipoVisible.nombre)
    );

    const restaurar = await pedir(`/tipos-estudio/${tipoVisible.id}`, {
      method: 'PATCH',
      token: staff.token,
      body: { mostrar_publico: true },
    });
    ok('staff restaura visibilidad pública del tipo', restaurar.status === 200);
  }

  // Regla de visibilidad: segundo médico no tratante.
  const registro = await pedir('/auth/register', {
    method: 'POST',
    token: medico.token,
    body: {
      email: 'smoke.doctor@unicardioha.com',
      password: 'Smoke2026*',
      nombre: 'Dra. Smoke Prueba',
      rol: 'medico',
      especialidad: 'Cardiología',
    },
  });
  if (registro.status === 201) {
    const otro = await login('smoke.doctor@unicardioha.com', 'Smoke2026*');
    const jose = pacientes.json.datos.find((p) => p.nombre === 'José Ramírez');
    const maria = pacientes.json.datos.find((p) => p.nombre === 'María González');

    const sinPermiso = await pedir(`/pacientes/${jose.id}`, { token: otro.token });
    ok('regla de visibilidad: historial no compartido → 403', sinPermiso.status === 403);

    const conPermiso = await pedir(`/pacientes/${maria.id}`, { token: otro.token });
    ok('regla de visibilidad: historial compartido → 200', conPermiso.status === 200);
  } else {
    console.log('· Registro del segundo médico omitido (ya existe).');
  }

  // ── Fase 7: pre-registro, activación, vista Hoy y crear estudios ──────
  const baseCedula = Number(String(Date.now()).slice(-6));
  const cedulaPre = `V1${baseCedula}0`;
  const pre = await pedir('/pacientes/pre-registro', {
    method: 'POST',
    token: staff.token,
    body: {
      nombre: 'Paciente Smoke Uno',
      cedula: cedulaPre,
      telefono: '04140000001',
    },
  });
  ok(
    'pre-registro (staff) crea ficha sin contraseña ni cuenta activada',
    pre.status === 201 &&
      pre.json.datos?.usuario?.cuenta_activada === false &&
      pre.json.datos?.usuario?.email === null
  );

  const loginPre = await pedir('/auth/login', {
    method: 'POST',
    body: { email: cedulaPre, password: 'Cualquiera123*' },
  });
  ok(
    'paciente pre-registrado no puede iniciar sesión hasta activar su cuenta',
    loginPre.status === 403 && /activada/i.test(loginPre.json.error || '')
  );

  const registroPre = await pedir('/auth/registro-paciente', {
    method: 'POST',
    body: {
      cedula: cedulaPre,
      email: `smoke.${baseCedula}@example.com`,
      password: 'Paciente2026*',
      nombre: 'Paciente Smoke Uno',
    },
  });
  ok(
    'registro-paciente con cédula pre-registrada sugiere activar la cuenta',
    registroPre.status === 409 && /activ/i.test(registroPre.json.error || '')
  );

  const activarInexistente = await pedir('/auth/activar-cuenta', {
    method: 'POST',
    body: { cedula: `V9${baseCedula}9`, password: 'Paciente2026*' },
  });
  ok(
    'activar-cuenta con cédula inexistente da error claro (no 500)',
    activarInexistente.status === 404 && Boolean(activarInexistente.json.error)
  );

  const emailActivacion = `smoke.${baseCedula}@example.com`;
  const activar = await pedir('/auth/activar-cuenta', {
    method: 'POST',
    body: { cedula: cedulaPre, password: 'Paciente2026*', email: emailActivacion },
  });
  ok(
    'activar-cuenta define contraseña y activa la cuenta',
    activar.status === 200 && activar.json.datos?.usuario?.cuenta_activada === true
  );

  const activarDeNuevo = await pedir('/auth/activar-cuenta', {
    method: 'POST',
    body: { cedula: cedulaPre, password: 'Otra2026*' },
  });
  ok(
    'activar-cuenta con cédula ya activada da error claro (no 500)',
    activarDeNuevo.status === 409 && Boolean(activarDeNuevo.json.error)
  );

  const loginActivado = await pedir('/auth/login', {
    method: 'POST',
    body: { email: cedulaPre, password: 'Paciente2026*' },
  });
  ok(
    'paciente activado puede iniciar sesión con cédula y contraseña',
    loginActivado.status === 200 && Boolean(loginActivado.json.datos?.token)
  );

  const preNullA = await pedir('/pacientes/pre-registro', {
    method: 'POST',
    token: medico.token,
    body: {
      nombre: 'Paciente Sin Correo A',
      cedula: `V1${baseCedula}1`,
      telefono: '04140000002',
    },
  });
  const preNullB = await pedir('/pacientes/pre-registro', {
    method: 'POST',
    token: medico.token,
    body: {
      nombre: 'Paciente Sin Correo B',
      cedula: `V1${baseCedula}2`,
      telefono: '04140000003',
    },
  });
  ok(
    'dos usuarios con email = null pueden coexistir',
    preNullA.status === 201 &&
      preNullB.status === 201 &&
      preNullA.json.datos?.usuario?.email === null &&
      preNullB.json.datos?.usuario?.email === null
  );

  const hoyVista = await pedir('/agenda/hoy', { token: staff.token });
  const citasMedicasHoy = hoyVista.json.datos?.citas_medicas ?? [];
  const citasLabHoy = hoyVista.json.datos?.citas_laboratorio ?? [];
  ok(
    'vista Hoy devuelve citas médicas y de laboratorio',
    hoyVista.status === 200 &&
      Array.isArray(citasMedicasHoy) &&
      Array.isArray(citasLabHoy) &&
      citasMedicasHoy.length > 0 &&
      citasLabHoy.length > 0
  );
  ok(
    'vista Hoy ordena las citas médicas por hora sin mezclar estados con laboratorio',
    citasMedicasHoy.every(
      (c, i) =>
        i === 0 ||
        new Date(citasMedicasHoy[i - 1].fecha_hora) <= new Date(c.fecha_hora)
    ) &&
      citasLabHoy.every((c) => c.fecha && c.fecha_hora === undefined)
  );

  const citaHoyCompletable = citasMedicasHoy.find((c) =>
    ['confirmada', 'recordatorio_enviado'].includes(c.estado)
  );
  if (citaHoyCompletable) {
    const completada = await pedir(`/citas/${citaHoyCompletable.id}/completar`, {
      method: 'POST',
      token: staff.token,
    });
    ok(
      'botón Llegó: completar cita médica de hoy sin abrir el detalle',
      completada.status === 200 && completada.json.datos?.estado === 'completada'
    );
  }

  const tiposUso = await pedir('/tipos-estudio?ordenar_por_uso=true', {
    token: medico.token,
  });
  const listaTiposUso = tiposUso.json.datos ?? [];
  ok(
    'tipos de estudio ordenados por uso del médico',
    tiposUso.status === 200 &&
      listaTiposUso.length > 0 &&
      listaTiposUso.every(
        (t, i) =>
          i === 0 ||
          (listaTiposUso[i - 1].uso_por_medico ?? 0) >= (t.uso_por_medico ?? 0)
      )
  );

  let ultimoConDatos = null;
  let ultimoVacio = false;
  for (const pac of pacientes.json.datos) {
    for (const tipo of listaTiposUso) {
      const r = await pedir(
        `/estudios/ultimo?paciente_id=${pac.id}&tipo_estudio_id=${tipo.id}`,
        { token: medico.token }
      );
      if (r.status === 200 && r.json.datos && !ultimoConDatos) {
        ultimoConDatos = r.json.datos;
      }
      if (r.status === 200 && r.json.datos === null) ultimoVacio = true;
      if (ultimoConDatos && ultimoVacio) break;
    }
    if (ultimoConDatos && ultimoVacio) break;
  }
  ok(
    'estudios/ultimo devuelve el estudio previo del paciente y tipo',
    Boolean(ultimoConDatos && ultimoConDatos.id)
  );
  ok(
    'estudios/ultimo devuelve datos null si no hay estudio previo del tipo',
    ultimoVacio
  );

  // ── Fase 9: composición corporal (tabla dedicada) ───────────────────────
  const ccPaciente = await pedir('/composicion-corporal', { token: paciente.token });
  const listaPaciente = ccPaciente.json.datos ?? [];
  ok(
    'composición corporal: paciente ve sus mediciones',
    ccPaciente.status === 200 &&
      listaPaciente.length >= 3 &&
      listaPaciente.every(
        (m) => typeof m.fecha === 'string' && Array.isArray(m.fuera_de_rango)
      )
  );
  ok(
    'composición corporal: orden descendente por fecha',
    listaPaciente.length > 1 &&
      new Date(listaPaciente[0].fecha) > new Date(listaPaciente[listaPaciente.length - 1].fecha)
  );
  ok(
    'composición corporal: valores, complexión y estado clínico de la última toma',
    listaPaciente[0]?.peso_kg === 73.8 &&
      listaPaciente[0]?.imc === 25.4 &&
      listaPaciente[0]?.complexion === 'Normal' &&
      listaPaciente[0]?.frecuencia_cardiaca_reposo_lpm === 68 &&
      listaPaciente[0]?.registrado_por_nombre === 'Dr. Enrique Bujanda' &&
      listaPaciente[0]?.fuera_de_rango.includes('imc') &&
      !listaPaciente[0]?.fuera_de_rango.includes('grasa_visceral_indice') &&
      !listaPaciente[0]?.fuera_de_rango.includes('agua_corporal_total_pct')
  );
  ok(
    'composición corporal: valores extendidos y evaluaciones de la escala en la última toma',
    listaPaciente[0]?.edad_anios === 59 &&
      listaPaciente[0]?.genero === 'Mujer' &&
      listaPaciente[0]?.altura_cm === 170 &&
      listaPaciente[0]?.masa_grasa_kg === 22.21 &&
      listaPaciente[0]?.masa_muscular_esqueletica_kg === 30.1 &&
      listaPaciente[0]?.agua_corporal_l === 37.1 &&
      listaPaciente[0]?.control_peso_kg === -3.9 &&
      listaPaciente[0]?.relacion_cintura_cadera === 0.88 &&
      listaPaciente[0]?.pierna_derecha_grasa_segmentaria_pct === 4.3 &&
      String(listaPaciente[0]?.recomendaciones ?? '').includes('entrenamiento de fuerza') &&
      listaPaciente[0]?.evaluaciones_escala?.estados?.proteina_kg === 'por encima' &&
      listaPaciente[0]?.evaluaciones_escala?.segmentos?.grasa?.tronco === 'Alto' &&
      listaPaciente[0]?.evaluaciones_escala?.evaluacion_nutricional?.agua_corporal ===
        'normal' &&
      listaPaciente[0]?.evaluaciones_escala?.fuerza_corporal?.superior === 'normal'
  );

  const maria = pacientes.json.datos.find((p) => String(p.nombre).includes('María'));
  const jose = pacientes.json.datos.find((p) => String(p.nombre).includes('José'));
  ok('composición corporal: pacientes demo localizados', Boolean(maria && jose));
  const ccMedico = await pedir(`/composicion-corporal?paciente_id=${maria.id}`, {
    token: medico.token,
  });
  ok(
    'composición corporal: médico lista por paciente_id',
    ccMedico.status === 200 && (ccMedico.json.datos ?? []).length >= 3
  );
  const ccJoseVacio = await pedir(`/composicion-corporal?paciente_id=${jose.id}`, {
    token: medico.token,
  });
  ok(
    'composición corporal: estado vacío para paciente sin mediciones',
    ccJoseVacio.status === 200 && (ccJoseVacio.json.datos ?? []).length === 0
  );
  const ccPacienteAjeno = await pedir(`/composicion-corporal?paciente_id=${jose.id}`, {
    token: paciente.token,
  });
  ok('composición corporal: paciente no accede a otro paciente (403)', ccPacienteAjeno.status === 403);

  const medicionDemo = {
    paciente_id: jose.id,
    fecha: '2026-01-15',
    edad_anios: 72,
    genero: 'Hombre',
    altura_cm: 170,
    puntuacion_condicion_fisica: 82.5,
    peso_kg: 80.5,
    imc: 31.2,
    grasa_corporal_pct: 28.4,
    masa_grasa_kg: 22.86,
    grasa_visceral_indice: 12,
    grasa_subcutanea_pct: 22.1,
    masa_grasa_subcutanea_kg: 18.32,
    masa_libre_grasa_kg: 57.64,
    masa_magra_blanda_kg: 54.74,
    masa_muscular_kg: 35.2,
    masa_muscular_esqueletica_kg: 31.45,
    masa_muscular_esqueletica_pct: 41.5,
    indice_masa_muscular_pct: 74.2,
    smi: 7.9,
    masa_osea_kg: 2.9,
    proporcion_hueso_pct: 3.6,
    agua_corporal_total_pct: 46.8,
    agua_corporal_l: 37.67,
    proteinas_pct: 17.4,
    proteina_kg: 14.02,
    metabolismo_basal_kcal: 1620,
    edad_metabolica_anios: 48,
    peso_deseado_kg: 71.5,
    control_peso_kg: -9.0,
    control_grasa_kg: -8.4,
    control_muscular_kg: 0.6,
    complexion: 'Robusta',
    frecuencia_cardiaca_reposo_lpm: 74,
    relacion_cintura_cadera: 0.92,
    clasificacion_corporal: 'Sobrepeso',
    recomendaciones: 'Primera recomendación.\nSegunda recomendación.',
    equilibrio_superior: 'Equilibrado',
    equilibrio_inferior: 'Ligeramente desequilibrado',
    equilibrio_superior_inferior: 'Ligeramente desequilibrado',
    brazo_izquierdo_masa_magra_blanda_kg: 2.44,
    brazo_izquierdo_masa_magra_blanda_pct: 86.2,
    brazo_derecho_masa_magra_blanda_kg: 2.52,
    brazo_derecho_masa_magra_blanda_pct: 88.9,
    tronco_masa_magra_blanda_kg: 25.4,
    tronco_masa_magra_blanda_pct: 92.1,
    pierna_izquierda_masa_magra_blanda_kg: 8.12,
    pierna_izquierda_masa_magra_blanda_pct: 89.4,
    pierna_derecha_masa_magra_blanda_kg: 8.3,
    pierna_derecha_masa_magra_blanda_pct: 91.2,
    brazo_izquierdo_masa_magra_kg: 1.21,
    brazo_izquierdo_masa_magra_pct: 165.4,
    brazo_derecho_masa_magra_kg: 1.24,
    brazo_derecho_masa_magra_pct: 168.7,
    tronco_masa_magra_kg: 9.86,
    tronco_masa_magra_pct: 189.2,
    pierna_izquierda_masa_magra_kg: 2.48,
    pierna_izquierda_masa_magra_pct: 142.1,
    pierna_derecha_masa_magra_kg: 2.51,
    pierna_derecha_masa_magra_pct: 144.3,
    brazo_izquierdo_proporcion_muscular_pct: 3.8,
    brazo_derecho_proporcion_muscular_pct: 3.9,
    tronco_proporcion_muscular_pct: 32.7,
    pierna_izquierda_proporcion_muscular_pct: 10.9,
    pierna_derecha_proporcion_muscular_pct: 11.0,
    brazo_izquierdo_grasa_segmentaria_pct: 1.4,
    brazo_derecho_grasa_segmentaria_pct: 1.4,
    tronco_grasa_segmentaria_pct: 11.2,
    pierna_izquierda_grasa_segmentaria_pct: 3.1,
    pierna_derecha_grasa_segmentaria_pct: 3.1,
    evaluaciones_escala: {
      estados: { proteina_kg: 'por encima', masa_osea_kg: 'por debajo' },
      rangos: { proteina_kg: { min: 9.16, max: 11.19, texto: '9.16~11.19' } },
      segmentos: {
        equilibrio: { brazo_izquierdo: 'Cumplida', pierna_derecha: 'Por debajo' },
        grasa: { tronco: 'Alto' },
      },
      evaluacion_nutricional: { agua_corporal: 'normal', proteina: 'por encima' },
      fuerza_corporal: { superior: 'normal', musculo: 'normal' },
    },
    notas: 'Medición de prueba automática.',
  };
  const ccCrear = await pedir('/composicion-corporal', {
    method: 'POST',
    token: medico.token,
    body: medicionDemo,
  });
  const creada = ccCrear.json.datos;
  ok(
    'composición corporal: médico crea medición con los valores completos de la escala',
    ccCrear.status === 201 &&
      Boolean(creada?.id) &&
      creada.peso_kg === 80.5 &&
      creada.edad_anios === 72 &&
      creada.genero === 'Hombre' &&
      creada.altura_cm === 170 &&
      creada.puntuacion_condicion_fisica === 82.5 &&
      creada.masa_grasa_kg === 22.86 &&
      creada.masa_muscular_esqueletica_kg === 31.45 &&
      creada.masa_grasa_subcutanea_kg === 18.32 &&
      creada.control_peso_kg === -9 &&
      creada.relacion_cintura_cadera === 0.92 &&
      creada.pierna_derecha_grasa_segmentaria_pct === 3.1 &&
      creada.recomendaciones === 'Primera recomendación.\nSegunda recomendación.' &&
      creada.evaluaciones_escala?.estados?.proteina_kg === 'por encima' &&
      creada.evaluaciones_escala?.rangos?.proteina_kg?.max === 11.19 &&
      creada.evaluaciones_escala?.segmentos?.grasa?.tronco === 'Alto' &&
      creada.evaluaciones_escala?.evaluacion_nutricional?.agua_corporal === 'normal' &&
      creada.evaluaciones_escala?.fuerza_corporal?.musculo === 'normal' &&
      creada.edad_metabolica_anios === 48 &&
      creada.frecuencia_cardiaca_reposo_lpm === 74 &&
      creada.complexion === 'Robusta' &&
      creada.origen === 'manual' &&
      creada.registrado_por === medico.usuario.id &&
      creada.registrado_por_nombre === 'Dr. Enrique Bujanda'
  );
  ok(
    'composición corporal: marca valores fuera de rango de referencia',
    Array.isArray(creada?.fuera_de_rango) &&
      creada.fuera_de_rango.includes('imc') &&
      creada.fuera_de_rango.includes('grasa_visceral_indice') &&
      creada.fuera_de_rango.includes('agua_corporal_total_pct') &&
      !creada.fuera_de_rango.includes('peso_kg') &&
      !creada.fuera_de_rango.includes('grasa_corporal_pct')
  );

  const ccRangoInvalido = await pedir('/composicion-corporal', {
    method: 'POST',
    token: medico.token,
    body: {
      paciente_id: jose.id,
      fecha: '2026-01-15',
      imc: 999,
      frecuencia_cardiaca_reposo_lpm: 12.5,
    },
  });
  ok(
    'composición corporal: rechaza valores fuera de rango de captura',
    ccRangoInvalido.status === 400 &&
      (ccRangoInvalido.json.detalles ?? []).some((d) => d.campo === 'imc') &&
      (ccRangoInvalido.json.detalles ?? []).some(
        (d) => d.campo === 'frecuencia_cardiaca_reposo_lpm'
      )
  );
  const ccEscalaInvalida = await pedir('/composicion-corporal', {
    method: 'POST',
    token: medico.token,
    body: {
      paciente_id: jose.id,
      fecha: '2026-01-15',
      altura_cm: 20,
      evaluaciones_escala: ['no', 'es', 'objeto'],
    },
  });
  ok(
    'composición corporal: valida altura y evaluaciones_escala',
    ccEscalaInvalida.status === 400 &&
      (ccEscalaInvalida.json.detalles ?? []).some((d) => d.campo === 'altura_cm') &&
      (ccEscalaInvalida.json.detalles ?? []).some((d) => d.campo === 'evaluaciones_escala')
  );
  const ccVacia = await pedir('/composicion-corporal', {
    method: 'POST',
    token: medico.token,
    body: { paciente_id: jose.id, fecha: '2026-01-16', notas: 'sin valores' },
  });
  ok('composición corporal: exige al menos un valor', ccVacia.status === 400);
  const ccPacienteCrea = await pedir('/composicion-corporal', {
    method: 'POST',
    token: paciente.token,
    body: { paciente_id: maria.id, peso_kg: 70 },
  });
  ok('composición corporal: paciente no puede crear (403)', ccPacienteCrea.status === 403);

  const ccPatch = await pedir(`/composicion-corporal/${creada.id}`, {
    method: 'PATCH',
    token: staff.token,
    body: {
      peso_kg: 79.9,
      imc: 24.1,
      complexion: 'Atlética',
      edad_metabolica_anios: null,
      control_peso_kg: -8.4,
      recomendaciones: 'Recomendación actualizada.',
      notas: 'Actualizada por prueba.',
    },
  });
  ok(
    'composición corporal: bioanalista actualiza, limpia y conserva campos',
    ccPatch.status === 200 &&
      ccPatch.json.datos?.peso_kg === 79.9 &&
      ccPatch.json.datos?.imc === 24.1 &&
      ccPatch.json.datos?.complexion === 'Atlética' &&
      ccPatch.json.datos?.edad_metabolica_anios === null &&
      ccPatch.json.datos?.control_peso_kg === -8.4 &&
      ccPatch.json.datos?.recomendaciones === 'Recomendación actualizada.' &&
      ccPatch.json.datos?.evaluaciones_escala?.estados?.proteina_kg === 'por encima' &&
      ccPatch.json.datos?.evaluaciones_escala?.segmentos?.grasa?.tronco === 'Alto' &&
      ccPatch.json.datos?.notas === 'Actualizada por prueba.' &&
      !(ccPatch.json.datos?.fuera_de_rango ?? []).includes('imc')
  );
  const ccPatchInvalido = await pedir(`/composicion-corporal/${creada.id}`, {
    method: 'PATCH',
    token: medico.token,
    body: { imc: 900 },
  });
  ok(
    'composición corporal: PATCH valida rangos',
    ccPatchInvalido.status === 400 &&
      (ccPatchInvalido.json.detalles ?? []).some((d) => d.campo === 'imc')
  );

  const pdfPaciente = await pedirBinario(
    `/composicion-corporal/${listaPaciente[0].id}/pdf`,
    { token: paciente.token }
  );
  ok(
    'composición corporal: paciente descarga su PDF',
    pdfPaciente.status === 200 &&
      pdfPaciente.contentType.includes('application/pdf') &&
      pdfPaciente.magic === '%PDF-' &&
      pdfPaciente.bytes > 2000
  );
  const pdfAjeno = await pedirBinario(`/composicion-corporal/${creada.id}/pdf`, {
    token: paciente.token,
  });
  ok('composición corporal: paciente no descarga PDF ajeno (403)', pdfAjeno.status === 403);
  const pdfMedico = await pedirBinario(`/composicion-corporal/${creada.id}/pdf`, {
    token: medico.token,
  });
  ok(
    'composición corporal: médico descarga PDF con historial',
    pdfMedico.status === 200 && pdfMedico.magic === '%PDF-' && pdfMedico.bytes > 2000
  );

  const ccNueva = await pedir('/composicion-corporal', {
    method: 'POST',
    token: medico.token,
    body: { paciente_id: maria.id, fecha: '2020-01-01', peso_kg: 70.2, complexion: 'Normal' },
  });
  ok(
    'composición corporal: creación parcial válida',
    ccNueva.status === 201 &&
      ccNueva.json.datos?.peso_kg === 70.2 &&
      ccNueva.json.datos?.complexion === 'Normal'
  );
  const ccPatchVacia = await pedir(`/composicion-corporal/${ccNueva.json.datos.id}`, {
    method: 'PATCH',
    token: medico.token,
    body: { peso_kg: null, complexion: null },
  });
  ok(
    'composición corporal: PATCH no deja la medición sin valores',
    ccPatchVacia.status === 400
  );
  const notifs = await pedir('/notificaciones', { token: paciente.token });
  ok(
    'composición corporal: notifica al paciente al crear',
    notifs.status === 200 &&
      (notifs.json.datos ?? []).some(
        (n) =>
          n.tipo === 'nueva_medicion_corporal' &&
          n.data?.medicion_id === ccNueva.json.datos?.id &&
          n.data?.ruta === '/paciente/composicion-corporal'
      )
  );
  const ccDeletePaciente = await pedir(`/composicion-corporal/${ccNueva.json.datos.id}`, {
    method: 'DELETE',
    token: paciente.token,
  });
  ok('composición corporal: paciente no puede eliminar (403)', ccDeletePaciente.status === 403);
  const ccDelete = await pedir(`/composicion-corporal/${ccNueva.json.datos.id}`, {
    method: 'DELETE',
    token: medico.token,
  });
  ok(
    'composición corporal: eliminación lógica',
    ccDelete.status === 200 && ccDelete.json.datos?.eliminado === true
  );
  const ccDeleteRepetido = await pedir(`/composicion-corporal/${ccNueva.json.datos.id}`, {
    method: 'DELETE',
    token: medico.token,
  });
  ok('composición corporal: eliminar de nuevo devuelve 404', ccDeleteRepetido.status === 404);

  const ccJoseDespues = await pedir(`/composicion-corporal?paciente_id=${jose.id}`, {
    token: medico.token,
  });
  ok(
    'composición corporal: la medición de José sigue visible',
    ccJoseDespues.status === 200 &&
      (ccJoseDespues.json.datos ?? []).length === 1 &&
      ccJoseDespues.json.datos[0].id === creada.id
  );
  const ccDeleteJose = await pedir(`/composicion-corporal/${creada.id}`, {
    method: 'DELETE',
    token: medico.token,
  });
  const ccJoseVacioFinal = await pedir(`/composicion-corporal?paciente_id=${jose.id}`, {
    token: medico.token,
  });
  ok(
    'composición corporal: José vuelve a estado vacío tras eliminar',
    ccDeleteJose.status === 200 && (ccJoseVacioFinal.json.datos ?? []).length === 0
  );

  console.log(fallos === 0 ? '\nTodo OK.' : `\n${fallos} prueba(s) fallaron.`);
  process.exitCode = fallos === 0 ? 0 : 1;
};

main().catch((error) => {
  console.error('Error en smoke test:', error.message);
  process.exitCode = 1;
});
