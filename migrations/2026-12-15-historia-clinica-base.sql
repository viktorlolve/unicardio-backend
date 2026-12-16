-- ============================================================
-- Migración 2026-12-15 — historia_clinica_base
-- ============================================================
-- Aplicada manualmente sobre el proyecto Supabase
-- (rmxshrpbonzfwglbmwvg) el 2026-12-15.
--
-- Crea la ficha técnica del paciente (1:1 con `pacientes`), definida en
-- `cardiologia-arquitectura.md` §4 y en
-- `cardiologia-fase2-pacientes-historial.md`.
--
-- Notas:
--  * `paciente_id` es UNIQUE: una sola ficha por paciente.
--  * `factores_riesgo` es un array JSONB de strings, para agregar factores
--    sin migrar el esquema.
--  * La tabla NUNCA se expone al rol `paciente`; el backend debe responder
--    403 en cualquier ruta de lectura/escritura de esta ficha para ese rol.
--  * `ON DELETE CASCADE` sobre `pacientes` solo actúa en borrado físico; el
--    proyecto usa soft-delete (`pacientes.eliminado_en`).
-- ============================================================

begin;

create table historia_clinica_base (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid not null references pacientes(id) on delete cascade,
  tipo_sangre text,
  alergias text,
  antecedentes_personales text,
  antecedentes_familiares text,
  factores_riesgo jsonb not null default '[]'::jsonb,
  actualizado_por uuid references usuarios(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index idx_historia_clinica_base_paciente on historia_clinica_base(paciente_id);

commit;

-- ------------------------------------------------------------
-- Reversa
-- drop table historia_clinica_base;
-- ------------------------------------------------------------
