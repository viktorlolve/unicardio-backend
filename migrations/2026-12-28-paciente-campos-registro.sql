-- ============================================================
-- Fase 8: Campos adicionales en registro de paciente
-- ============================================================
-- Agrega campos de identificación, contacto y antecedentes clínicos
-- capturados en el formulario POST /auth/registro-paciente.
-- ============================================================

begin;

-- ───────────────────────────── USUARIOS ─────────────────────────────

-- Tratamiento / honorífico (Dr., Dra., Ing., Psic., etc.)
alter table usuarios
  add column if not exists tratamiento_honorifico text;

-- Género del paciente
alter table usuarios
  add column if not exists genero text;

-- Dirección de domicilio
alter table usuarios
  add column if not exists direccion text;

-- Check de valores válidos para genero (opcional, solo documentación)
alter table usuarios
  drop constraint if exists usuarios_genero_check;

alter table usuarios
  add constraint usuarios_genero_check
  check (genero is null or genero in ('Hombre', 'Mujer', 'Prefiero no decirlo'));

-- ───────────────────────────── PACIENTES ────────────────────────────

-- Sector de ocupación / trabajo del paciente
alter table pacientes
  add column if not exists sector_ocupacional text;

-- Alergias declaradas (array JSONB de objetos)
alter table pacientes
  add column if not exists alergias jsonb not null default '[]'::jsonb;

-- Cirugías / operaciones previas (array JSONB de objetos)
alter table pacientes
  add column if not exists cirugias jsonb not null default '[]'::jsonb;

-- Índices auxiliares para consultas frecuentes
create index if not exists idx_pacientes_sector_ocupacional
  on pacientes(sector_ocupacional)
  where sector_ocupacional is not null;

commit;

-- ------------------------------------------------------------
-- Reversa (usar con precaución):
-- alter table pacientes drop column if exists cirugias;
-- alter table pacientes drop column if exists alergias;
-- alter table pacientes drop column if exists sector_ocupacional;
-- alter table usuarios drop constraint if exists usuarios_genero_check;
-- alter table usuarios drop column if exists direccion;
-- alter table usuarios drop column if exists genero;
-- alter table usuarios drop column if exists tratamiento_honorifico;
-- ------------------------------------------------------------
