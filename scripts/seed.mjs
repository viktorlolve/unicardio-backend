/**
 * Carga los datos de demostración (los mismos del modo demo) en la base
 * PostgreSQL real respetando `cardiologia-schema.sql`.
 *
 * Uso:
 *   node scripts/seed.mjs --dry-run   # valida todo dentro de una transacción y hace ROLLBACK
 *   node scripts/seed.mjs             # inserta los datos (COMMIT)
 *
 * Seguridad: se niega a ejecutar si `usuarios` ya tiene filas, para no
 * mezclar datos de prueba con datos reales. Reutiliza la sede existente y los
 * tipos de estudio que ya existan (coincidencia por nombre).
 */
import 'dotenv/config';
import pg from 'pg';
import { crearDatosDemo } from '../src/data/seed.js';

const DRY_RUN = process.argv.includes('--dry-run');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL no está configurada. Configure backend/.env primero.');
  process.exit(1);
}

const url = new URL(process.env.DATABASE_URL);
const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: local ? false : { rejectUnauthorized: false },
  max: 2,
  connectionTimeoutMillis: 15000,
});

const datos = crearDatosDemo();

const insertar = async (client, tabla, fila) => {
  const columnas = Object.keys(fila);
  const valores = Object.values(fila);
  const marcadores = valores.map((_, i) => `$${i + 1}`).join(', ');
  await client.query(
    `insert into ${tabla} (${columnas.join(', ')}) values (${marcadores})`,
    valores
  );
};

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: conteoUsuarios } = await client.query(
      'select count(*)::int as n from usuarios'
    );
    if (conteoUsuarios[0].n > 0) {
      throw new Error(
        `La tabla usuarios ya tiene ${conteoUsuarios[0].n} fila(s). ` +
          'No se cargaron datos de prueba para no mezclarlos con datos reales.'
      );
    }

    // ── Sede: reutilizar la existente o crear la del seed ────────────────
    const sedeDemo = datos.sedes[0];
    const { rows: sedes } = await client.query(
      'select id from sedes where nombre = $1 order by created_at asc limit 1',
      [sedeDemo.nombre]
    );
    let sedeId;
    if (sedes[0]) {
      sedeId = sedes[0].id;
      console.log(`· Sede existente reutilizada: ${sedeDemo.nombre} (${sedeId})`);
    } else {
      sedeId = sedeDemo.id;
      await insertar(client, 'sedes', {
        id: sedeId,
        nombre: sedeDemo.nombre,
        direccion: sedeDemo.direccion,
        telefono: sedeDemo.telefono,
        created_at: sedeDemo.created_at,
      });
      console.log(`· Sede creada: ${sedeDemo.nombre} (${sedeId})`);
    }

    // ── Tipos de estudio: reutilizar por nombre e insertar los que falten ─
    const mapaTipos = new Map();
    for (const tipo of datos.tipos_estudio) {
      const { rows } = await client.query(
        'select id from tipos_estudio where nombre = $1 order by created_at asc limit 1',
        [tipo.nombre]
      );
      if (rows[0]) {
        mapaTipos.set(tipo.id, rows[0].id);
      } else {
        await insertar(client, 'tipos_estudio', {
          id: tipo.id,
          nombre: tipo.nombre,
          categoria: tipo.categoria,
          definicion_campos: JSON.stringify(tipo.definicion_campos ?? []),
          visible_para_paciente_default: tipo.visible_para_paciente_default ?? true,
          precio: tipo.precio ?? null,
          mostrar_publico: tipo.mostrar_publico !== false,
          activo: tipo.activo !== false,
          created_at: tipo.created_at,
        });
        mapaTipos.set(tipo.id, tipo.id);
      }
    }
    console.log(
      `· Tipos de estudio: ${datos.tipos_estudio.length} en el seed, ` +
        `${mapaTipos.size} disponibles (se insertaron los faltantes).`
    );

    // ── Usuarios y médicos ────────────────────────────────────────────────
    for (const u of datos.usuarios) {
      await insertar(client, 'usuarios', {
        id: u.id,
        email: u.email,
        cedula: u.cedula ?? null,
        password_hash: u.password_hash,
        rol: u.rol,
        nombre: u.nombre,
        telefono: u.telefono ?? null,
        token_version: u.token_version ?? 0,
        activo: u.activo !== false,
        cuenta_activada: u.cuenta_activada !== false,
        es_admin: Boolean(u.es_admin),
        notificaciones_push_estado:
          u.notificaciones_push_estado ?? 'no_preguntado',
        created_at: u.created_at,
      });
    }
    for (const m of datos.medicos) {
      await insertar(client, 'medicos', {
        id: m.id,
        user_id: m.user_id,
        especialidad: m.especialidad ?? null,
        cedula_profesional: m.cedula_profesional ?? null,
        created_at: m.created_at,
      });
    }
    for (const ms of datos.medico_sede) {
      await insertar(client, 'medico_sede', {
        medico_id: ms.medico_id,
        sede_id: sedeId,
      });
    }

    // ── Pacientes ─────────────────────────────────────────────────────────
    for (const p of datos.pacientes) {
      await insertar(client, 'pacientes', {
        id: p.id,
        user_id: p.user_id,
        medico_tratante_id: p.medico_tratante_id ?? null,
        compartir_con_otros_medicos: Boolean(p.compartir_con_otros_medicos),
        fecha_nacimiento: p.fecha_nacimiento ?? null,
        telefono_contacto: p.telefono_contacto ?? null,
        creado_por: p.creado_por ?? null,
        created_at: p.created_at,
        updated_at: p.updated_at,
        eliminado_en: p.eliminado_en ?? null,
      });
    }

    // ── Configuración global ──────────────────────────────────────────────
    for (const c of datos.configuracion ?? []) {
      await client.query(
        `insert into configuracion (clave, valor)
         values ($1, $2::jsonb)
         on conflict (clave) do nothing`,
        [c.clave, JSON.stringify(c.valor)]
      );
    }

    // ── Citas de laboratorio (por día) ────────────────────────────────────
    for (const c of datos.citas_laboratorio ?? []) {
      await insertar(client, 'citas_laboratorio', {
        id: c.id,
        paciente_id: c.paciente_id,
        fecha: c.fecha,
        estado: c.estado ?? 'confirmada',
        creado_por: c.creado_por ?? null,
        created_at: c.created_at,
        updated_at: c.updated_at,
        eliminado_en: c.eliminado_en ?? null,
      });
    }

    // ── Disponibilidad y citas ────────────────────────────────────────────
    for (const d of datos.disponibilidad) {
      await insertar(client, 'disponibilidad', {
        id: d.id,
        medico_id: d.medico_id,
        sede_id: sedeId,
        dia_semana: d.dia_semana ?? null,
        fecha_especifica: d.fecha_especifica ?? null,
        hora_inicio: d.hora_inicio,
        hora_fin: d.hora_fin,
        duracion_slot_minutos: d.duracion_slot_minutos ?? 45,
      });
    }
    for (const c of datos.citas) {
      await insertar(client, 'citas', {
        id: c.id,
        medico_id: c.medico_id,
        paciente_id: c.paciente_id ?? null,
        sede_id: sedeId,
        fecha_hora: c.fecha_hora,
        duracion_minutos: c.duracion_minutos ?? 45,
        estado: c.estado ?? 'disponible',
        hold_expira_en: c.hold_expira_en ?? null,
        confirmada_por: c.confirmada_por ?? null,
        confirmada_en: c.confirmada_en ?? null,
        motivo_consulta: c.motivo_consulta ?? null,
        creado_por: c.creado_por ?? null,
        created_at: c.created_at,
        updated_at: c.updated_at,
        eliminado_en: c.eliminado_en ?? null,
      });
    }

    // ── Bloqueos de agenda y notificaciones ───────────────────────────────
    for (const b of datos.agenda_bloqueos ?? []) {
      await insertar(client, 'agenda_bloqueos', {
        id: b.id,
        medico_id: b.medico_id,
        fecha_inicio: b.fecha_inicio,
        fecha_fin: b.fecha_fin,
        motivo: b.motivo ?? null,
        creado_por: b.creado_por ?? null,
        created_at: b.created_at,
      });
    }
    for (const n of datos.notificaciones ?? []) {
      await insertar(client, 'notificaciones', {
        id: n.id,
        usuario_id: n.usuario_id,
        tipo: n.tipo,
        titulo: n.titulo,
        mensaje: n.mensaje ?? null,
        data: JSON.stringify(n.data ?? {}),
        leida: Boolean(n.leida),
        created_at: n.created_at,
      });
    }

    // ── Tratamientos ──────────────────────────────────────────────────────
    for (const t of datos.tratamientos) {
      await insertar(client, 'tratamientos', {
        id: t.id,
        paciente_id: t.paciente_id,
        medico_id: t.medico_id,
        nombre_tratamiento: t.nombre_tratamiento,
        descripcion: t.descripcion ?? null,
        fecha_inicio: t.fecha_inicio,
        duracion_estimada_texto: t.duracion_estimada_texto ?? null,
        estado: t.estado ?? 'activo',
        recomendaciones_proxima_consulta: t.recomendaciones_proxima_consulta ?? null,
        creado_por: t.creado_por ?? null,
        created_at: t.created_at,
        updated_at: t.updated_at,
        eliminado_en: t.eliminado_en ?? null,
      });
    }

    // ── Conversaciones y mensajes ─────────────────────────────────────────
    for (const c of datos.conversaciones) {
      await insertar(client, 'conversaciones', {
        id: c.id,
        paciente_id: c.paciente_id,
        medico_id: c.medico_id,
        estado: c.estado ?? 'abierta',
        created_at: c.created_at,
        updated_at: c.updated_at,
      });
    }
    for (const m of datos.mensajes) {
      await insertar(client, 'mensajes', {
        id: m.id,
        conversacion_id: m.conversacion_id,
        autor_id: m.autor_id,
        autor_rol: m.autor_rol,
        contenido: m.contenido,
        leido: Boolean(m.leido),
        created_at: m.created_at,
      });
    }

    // ── Estudios / laboratorio ────────────────────────────────────────────
    for (const e of datos.estudios) {
      const tipoId = mapaTipos.get(e.tipo_estudio_id) ?? e.tipo_estudio_id;
      await insertar(client, 'estudios', {
        id: e.id,
        paciente_id: e.paciente_id,
        medico_id: e.medico_id,
        tipo_estudio_id: tipoId,
        fecha: e.fecha,
        estado: e.estado,
        valores: JSON.stringify(e.valores ?? {}),
        visible_para_paciente: e.visible_para_paciente !== false,
        creado_por: e.creado_por ?? null,
        modificado_por: e.modificado_por ?? null,
        created_at: e.created_at,
        updated_at: e.updated_at,
        eliminado_en: e.eliminado_en ?? null,
      });
    }

    // ── Mediciones de composición corporal ────────────────────────────────
    for (const m of datos.mediciones_composicion_corporal ?? []) {
      await insertar(client, 'mediciones_composicion_corporal', {
        id: m.id,
        paciente_id: m.paciente_id,
        fecha: m.fecha,
        peso_kg: m.peso_kg ?? null,
        imc: m.imc ?? null,
        grasa_corporal_pct: m.grasa_corporal_pct ?? null,
        grasa_visceral_indice: m.grasa_visceral_indice ?? null,
        grasa_subcutanea_pct: m.grasa_subcutanea_pct ?? null,
        masa_libre_grasa_kg: m.masa_libre_grasa_kg ?? null,
        masa_muscular_kg: m.masa_muscular_kg ?? null,
        masa_muscular_esqueletica_pct: m.masa_muscular_esqueletica_pct ?? null,
        agua_corporal_total_pct: m.agua_corporal_total_pct ?? null,
        masa_osea_kg: m.masa_osea_kg ?? null,
        proteinas_pct: m.proteinas_pct ?? null,
        metabolismo_basal_kcal: m.metabolismo_basal_kcal ?? null,
        edad_metabolica_anios: m.edad_metabolica_anios ?? null,
        complexion: m.complexion ?? null,
        frecuencia_cardiaca_reposo_lpm: m.frecuencia_cardiaca_reposo_lpm ?? null,
        notas: m.notas ?? null,
        origen: m.origen ?? 'manual',
        registrado_por: m.registrado_por ?? null,
        actualizado_por: m.actualizado_por ?? null,
        created_at: m.created_at,
        updated_at: m.updated_at,
        eliminado_en: m.eliminado_en ?? null,
      });
    }

    // ── Documentos clínicos ───────────────────────────────────────────────
    for (const d of datos.documentos_clinicos) {
      await insertar(client, 'documentos_clinicos', {
        id: d.id,
        paciente_id: d.paciente_id,
        subido_por: d.subido_por,
        tipo: d.tipo,
        url: d.url || '',
        nombre_archivo: d.nombre_archivo,
        fecha: d.fecha,
        creado_por: d.creado_por ?? null,
        created_at: d.created_at,
        eliminado_en: d.eliminado_en ?? null,
      });
    }

    if (DRY_RUN) {
      await client.query('ROLLBACK');
      console.log('\nDRY-RUN: todas las inserciones son válidas; transacción revertida (sin cambios).');
    } else {
      await client.query('COMMIT');
      console.log('\nDatos de demostración cargados correctamente.');
      console.log('Cuentas: ebujanda@unicardioha.com / Cardio2026*');
      console.log('         nbujanda@unicardioha.com / Lab2026*');
      console.log('         paciente@unicardioha.com / Paciente2026*');
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(`\nNo se cargó nada: ${error.message}`);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end().catch(() => {});
  }
}

main();
