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
  const fechaObjetivo = new Date(Date.UTC(anioHoy, mesHoy - 1, diaHoy + 15))
    .toISOString()
    .slice(0, 10);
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

  console.log(fallos === 0 ? '\nTodo OK.' : `\n${fallos} prueba(s) fallaron.`);
  process.exitCode = fallos === 0 ? 0 : 1;
};

main().catch((error) => {
  console.error('Error en smoke test:', error.message);
  process.exitCode = 1;
});
