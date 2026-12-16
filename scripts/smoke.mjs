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
