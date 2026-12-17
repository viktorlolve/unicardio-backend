-- ============================================================
-- Fase 4, 5 y 6: usuarios admin, agenda (plantilla + bloqueos),
-- notificaciones in-app, preferencia push y categoría biometría.
-- ============================================================

-- ───────────────────────────── USUARIOS ─────────────────────────────
alter table usuarios
  add column if not exists es_admin boolean not null default false;

alter table usuarios
  add column if not exists notificaciones_push_estado text not null default 'no_preguntado';

alter table usuarios
  drop constraint if exists usuarios_notificaciones_push_estado_check;

alter table usuarios
  add constraint usuarios_notificaciones_push_estado_check
  check (notificaciones_push_estado in ('no_preguntado', 'concedido', 'denegado', 'pospuesto'));

-- El primer administrador se siembra manualmente después de aplicar la migración:
-- update usuarios set es_admin = true where email = 'admin@unicardioha.com';

-- ─────────────────────────── AGENDA_BLOQUEOS ───────────────────────────
create table if not exists agenda_bloqueos (
  id uuid primary key default gen_random_uuid(),
  medico_id uuid not null references medicos(id) on delete cascade,
  fecha_inicio date not null,
  fecha_fin date not null,
  motivo text,
  creado_por uuid references usuarios(id),
  created_at timestamptz not null default now(),
  constraint chk_bloqueo_fechas check (fecha_fin >= fecha_inicio)
);

create index if not exists idx_agenda_bloqueos_medico
  on agenda_bloqueos(medico_id, fecha_inicio, fecha_fin);

-- ─────────────────────────── TIPOS_ESTUDIO: biometría ───────────────────────────
alter table tipos_estudio drop constraint if exists tipos_estudio_categoria_check;
alter table tipos_estudio
  add constraint tipos_estudio_categoria_check
  check (categoria in ('laboratorio', 'imagen', 'consulta', 'biometria', 'otro'));

insert into tipos_estudio (nombre, categoria, definicion_campos, visible_para_paciente_default)
select
  'Composición corporal',
  'biometria',
  '[
    {"clave": "peso", "etiqueta": "Peso", "tipo_dato": "numero", "unidad": "kg"},
    {"clave": "imc", "etiqueta": "Índice de masa corporal", "tipo_dato": "numero", "unidad": "kg/m²", "rango_min": 18.5, "rango_max": 24.9},
    {"clave": "grasa_corporal", "etiqueta": "Grasa corporal", "tipo_dato": "numero", "unidad": "%"},
    {"clave": "masa_muscular", "etiqueta": "Masa muscular", "tipo_dato": "numero", "unidad": "%"},
    {"clave": "grasa_visceral", "etiqueta": "Grasa visceral", "tipo_dato": "numero", "unidad": "nivel", "rango_min": 1, "rango_max": 9},
    {"clave": "masa_osea", "etiqueta": "Masa ósea", "tipo_dato": "numero", "unidad": "kg"},
    {"clave": "porcentaje_agua", "etiqueta": "Agua corporal", "tipo_dato": "numero", "unidad": "%", "rango_min": 50, "rango_max": 65},
    {"clave": "edad_metabolica", "etiqueta": "Edad metabólica", "tipo_dato": "numero", "unidad": "años"},
    {"clave": "tasa_metabolica_basal", "etiqueta": "Tasa metabólica basal", "tipo_dato": "numero", "unidad": "kcal"}
  ]'::jsonb,
  true
where not exists (
  select 1 from tipos_estudio where nombre = 'Composición corporal'
);

-- ─────────────────────────── NOTIFICACIONES ───────────────────────────
create table if not exists notificaciones (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references usuarios(id) on delete cascade,
  tipo text not null,
  titulo text not null,
  mensaje text,
  data jsonb not null default '{}'::jsonb,
  leida boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notificaciones_usuario
  on notificaciones(usuario_id, leida, created_at desc);
