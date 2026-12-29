-- ============================================================
-- Fase 9: Mediciones de composición corporal (bioimpedancia)
-- ============================================================
-- Tabla clínica dedicada para las 15 mediciones de composición
-- corporal (peso, IMC, grasa, masa muscular, agua, metabolismo,
-- etc.), en reemplazo del almacenamiento genérico en JSONB de
-- `estudios`. Incluye borrado lógico y trazabilidad de auditoría.
-- ============================================================

begin;

create table if not exists mediciones_composicion_corporal (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid not null references pacientes(id) on delete cascade,
  fecha date not null default current_date,

  -- Antropometría
  peso_kg numeric(5,1) check (peso_kg is null or (peso_kg > 0 and peso_kg <= 500)),
  imc numeric(4,1) check (imc is null or (imc > 0 and imc <= 150)),

  -- Composición corporal (grasa)
  grasa_corporal_pct numeric(5,1)
    check (grasa_corporal_pct is null or (grasa_corporal_pct >= 0 and grasa_corporal_pct <= 100)),
  grasa_visceral_indice numeric(4,1)
    check (grasa_visceral_indice is null or (grasa_visceral_indice >= 1 and grasa_visceral_indice <= 50)),
  grasa_subcutanea_pct numeric(5,1)
    check (grasa_subcutanea_pct is null or (grasa_subcutanea_pct >= 0 and grasa_subcutanea_pct <= 100)),

  -- Masa magra y muscular
  masa_libre_grasa_kg numeric(5,1)
    check (masa_libre_grasa_kg is null or (masa_libre_grasa_kg > 0 and masa_libre_grasa_kg <= 500)),
  masa_muscular_kg numeric(5,1)
    check (masa_muscular_kg is null or (masa_muscular_kg > 0 and masa_muscular_kg <= 500)),
  masa_muscular_esqueletica_pct numeric(5,1)
    check (masa_muscular_esqueletica_pct is null or (masa_muscular_esqueletica_pct >= 0 and masa_muscular_esqueletica_pct <= 100)),

  -- Hidratación, hueso y metabolismo
  agua_corporal_total_pct numeric(5,1)
    check (agua_corporal_total_pct is null or (agua_corporal_total_pct >= 0 and agua_corporal_total_pct <= 100)),
  masa_osea_kg numeric(5,1)
    check (masa_osea_kg is null or (masa_osea_kg > 0 and masa_osea_kg <= 100)),
  proteinas_pct numeric(5,1)
    check (proteinas_pct is null or (proteinas_pct >= 0 and proteinas_pct <= 100)),
  metabolismo_basal_kcal numeric(7,1)
    check (metabolismo_basal_kcal is null or (metabolismo_basal_kcal > 0 and metabolismo_basal_kcal <= 20000)),
  edad_metabolica_anios numeric(5,1)
    check (edad_metabolica_anios is null or (edad_metabolica_anios >= 1 and edad_metabolica_anios <= 150)),

  -- Valoración clínica
  complexion text check (complexion is null or char_length(complexion) <= 200),
  frecuencia_cardiaca_reposo_lpm integer
    check (frecuencia_cardiaca_reposo_lpm is null or (frecuencia_cardiaca_reposo_lpm >= 20 and frecuencia_cardiaca_reposo_lpm <= 250)),

  -- Contexto y auditoría
  notas text,
  origen text not null default 'manual'
    check (origen in ('manual', 'importacion_pdf')),
  registrado_por uuid references usuarios(id),
  actualizado_por uuid references usuarios(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  eliminado_en timestamptz,

  constraint mediciones_cc_al_menos_un_dato check (
    num_nonnulls(
      peso_kg, imc, grasa_corporal_pct, grasa_visceral_indice, grasa_subcutanea_pct,
      masa_libre_grasa_kg, masa_muscular_kg, masa_muscular_esqueletica_pct,
      agua_corporal_total_pct, masa_osea_kg, proteinas_pct, metabolismo_basal_kcal,
      edad_metabolica_anios, complexion, frecuencia_cardiaca_reposo_lpm
    ) > 0
  )
);

create index if not exists idx_mediciones_cc_paciente_fecha
  on mediciones_composicion_corporal(paciente_id, fecha desc)
  where eliminado_en is null;

comment on table mediciones_composicion_corporal is
  'Mediciones de composición corporal (bioimpedancia) por paciente, con borrado lógico y trazabilidad.';
comment on column mediciones_composicion_corporal.grasa_visceral_indice is
  'Índice de grasa visceral en escala 1–50 según el modelo del equipo; referencia clínica 1–9.';
comment on column mediciones_composicion_corporal.origen is
  'Origen del registro: manual o importacion_pdf.';

commit;

-- ------------------------------------------------------------
-- Reversa (usar con precaución):
-- drop table if exists mediciones_composicion_corporal;
-- ------------------------------------------------------------
