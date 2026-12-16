-- ============================================================
-- Migración 2026-12-15 — cédula, médico tratante y visibilidad
-- ============================================================
-- Aplicada manualmente sobre el proyecto Supabase
-- (rmxshrpbonzfwglbmwvg) el 2026-12-15.
--
-- Objetivo: alinear la base real con cardiologia-arquitectura.md §3
-- (login por cédula, médico tratante y visibilidad de estudios).
--
-- Notas:
--  * `medico_regente_id` se renombra a `medico_tratante_id`. PostgreSQL
--    actualiza el índice y la FK automáticamente, pero el índice conserva
--    el nombre viejo (`idx_pacientes_medico_regente`). Renombrarlo es
--    cosmético y opcional; ver bloque final.
--  * `usuarios.cedula` queda nullable para no romper filas existentes.
--    Es única, pero PostgreSQL permite varios NULL.
--  * `estudios.visible_para_paciente` se llena con `true` en las filas
--    existentes (todas son de laboratorio, por lo que es correcto).
-- ============================================================

begin;

-- 1) Cédula de identidad (login del paciente)
alter table usuarios add column cedula text unique;

-- 2) Médico regente → médico tratante
alter table pacientes rename column medico_regente_id to medico_tratante_id;

-- 3) Visibilidad por defecto del catálogo de estudios
alter table tipos_estudio
  add column visible_para_paciente_default boolean not null default true;

update tipos_estudio
   set visible_para_paciente_default = false
 where categoria = 'consulta';

-- 4) Visibilidad por estudio (override caso por caso)
alter table estudios
  add column visible_para_paciente boolean not null default true;

commit;

-- ------------------------------------------------------------
-- Opcional (no aplicado): alinear el nombre del índice.
-- alter index idx_pacientes_medico_regente
--   rename to idx_pacientes_medico_tratante;
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- Reversa (solo si hubiera que deshacer; pierde la columna cedula)
-- alter table estudios drop column visible_para_paciente;
-- alter table tipos_estudio drop column visible_para_paciente_default;
-- alter table pacientes rename column medico_tratante_id to medico_regente_id;
-- alter table usuarios drop column cedula;
-- ------------------------------------------------------------
