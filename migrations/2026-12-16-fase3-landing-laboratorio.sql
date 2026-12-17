-- ============================================================
-- Migración 2026-12-16 — Fase 3: landing pública, precios y citas de laboratorio
-- ============================================================
-- Aplica los cambios descritos en `cardiologia-fase3-landing-laboratorio.md`
-- y reflejados en `cardiologia-schema.sql`:
--   * `configuracion` (clave/valor genérico) sembrada con el cupo diario de laboratorio.
--   * `citas_laboratorio` (citas por día, con confirmación automática).
--   * `tipos_estudio.precio` y `tipos_estudio.mostrar_publico`.
--
-- Es idempotente: puede ejecutarse sobre una base existente o sobre una base
-- donde ya se haya corrido el esquema completo actualizado.
-- ============================================================

begin;

-- ===================== CONFIGURACION =====================
create table if not exists configuracion (
  clave text primary key,
  valor jsonb not null
);

insert into configuracion (clave, valor) values
  ('laboratorio_cupo_maximo_diario', '30'::jsonb)
on conflict (clave) do nothing;

-- ===================== CITAS_LABORATORIO =====================
create table if not exists citas_laboratorio (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid not null references pacientes(id),
  fecha date not null,
  estado text not null default 'confirmada' check (estado in (
    'confirmada', 'cancelada', 'completada', 'no_asistio'
  )),
  creado_por uuid references usuarios(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  eliminado_en timestamptz
);

create index if not exists idx_citas_laboratorio_fecha on citas_laboratorio(fecha);
create index if not exists idx_citas_laboratorio_paciente on citas_laboratorio(paciente_id);
-- El control de cupo (comparar contra `configuracion.laboratorio_cupo_maximo_diario`)
-- se valida en el backend al crear, no con un constraint — permite cambiar el cupo
-- sin tocar filas existentes.

-- ===================== TIPOS_ESTUDIO =====================
alter table tipos_estudio add column if not exists precio numeric(10,2);
alter table tipos_estudio add column if not exists mostrar_publico boolean not null default true;

-- Precios de referencia iniciales (solo si el tipo aún no tiene precio;
-- no sobrescribe ajustes realizados por el personal de la unidad).
update tipos_estudio
   set precio = case nombre
     when 'Hemograma completo' then 20
     when 'Perfil lipídico' then 25
     when 'Glicemia en ayunas' then 10
     when 'Función renal' then 18
     when 'Electrolitos séricos' then 15
     when 'Perfil tiroideo' then 30
     when 'Hemoglobina glicosilada (HbA1c)' then 28
     when 'Coagulación (INR)' then 22
     when 'Consulta general' then 40
     when 'Ecocardiograma' then 60
     else precio
   end
 where precio is null
   and nombre in (
     'Hemograma completo',
     'Perfil lipídico',
     'Glicemia en ayunas',
     'Función renal',
     'Electrolitos séricos',
     'Perfil tiroideo',
     'Hemoglobina glicosilada (HbA1c)',
     'Coagulación (INR)',
     'Consulta general',
     'Ecocardiograma'
   );

commit;

-- ------------------------------------------------------------
-- Reversa (usar con precaución: borra citas de laboratorio):
-- drop table if exists citas_laboratorio;
-- alter table tipos_estudio drop column if exists mostrar_publico;
-- alter table tipos_estudio drop column if exists precio;
-- drop table if exists configuracion;
-- ------------------------------------------------------------
