-- ============================================================
-- Fase 6.2: Composición corporal — valores completos de la báscula
-- ============================================================
-- Amplía `mediciones_composicion_corporal` con todos los valores
-- que imprime el informe PDF de la báscula de bioimpedancia:
-- datos generales, composición corporal, control de peso,
-- equilibrio muscular, análisis segmentario de masa magra,
-- proporción de masa muscular, grasa segmentaria, clasificación
-- corporal y recomendaciones.
--
-- `evaluaciones_escala` (JSONB) guarda los rangos personalizados y
-- las valoraciones cualitativas que calcula el equipo:
--   { "estados": { "<clave>": "<estado>" },
--     "rangos": { "<clave>": { "min": n, "max": n, "texto": "..." } },
--     "segmentos": { "equilibrio"|"analisis"|"proporcion_muscular"|"grasa":
--                    { "brazo_izquierdo"|...: "<evaluación>" } },
--     "evaluacion_nutricional": { "agua_corporal"|"proteina"|"masa_grasa"|"masa_osea": "<estado>" },
--     "fuerza_corporal": { "superior"|"inferior"|"musculo": "<estado>" } }
--
-- Idempotente: se puede ejecutar varias veces sin efectos duplicados.
-- ============================================================

begin;

-- 1) Precisión decimal: la báscula informa los kilogramos con 2 decimales.
alter table mediciones_composicion_corporal
  alter column peso_kg type numeric(6,2),
  alter column masa_libre_grasa_kg type numeric(6,2),
  alter column masa_muscular_kg type numeric(6,2),
  alter column masa_osea_kg type numeric(6,2);

-- 2) Datos generales y composición corporal
alter table mediciones_composicion_corporal
  add column if not exists edad_anios smallint
    check (edad_anios is null or (edad_anios >= 0 and edad_anios <= 120)),
  add column if not exists genero text
    check (genero is null or char_length(genero) <= 30),
  add column if not exists altura_cm numeric(5,1)
    check (altura_cm is null or (altura_cm >= 50 and altura_cm <= 250)),
  add column if not exists puntuacion_condicion_fisica numeric(5,1)
    check (puntuacion_condicion_fisica is null or (puntuacion_condicion_fisica >= 0 and puntuacion_condicion_fisica <= 100)),
  add column if not exists masa_grasa_kg numeric(6,2)
    check (masa_grasa_kg is null or (masa_grasa_kg >= 0 and masa_grasa_kg <= 500)),
  add column if not exists masa_grasa_subcutanea_kg numeric(6,2)
    check (masa_grasa_subcutanea_kg is null or (masa_grasa_subcutanea_kg >= 0 and masa_grasa_subcutanea_kg <= 500)),
  add column if not exists masa_magra_blanda_kg numeric(6,2)
    check (masa_magra_blanda_kg is null or (masa_magra_blanda_kg >= 0 and masa_magra_blanda_kg <= 500)),
  add column if not exists masa_muscular_esqueletica_kg numeric(6,2)
    check (masa_muscular_esqueletica_kg is null or (masa_muscular_esqueletica_kg >= 0 and masa_muscular_esqueletica_kg <= 500)),
  add column if not exists indice_masa_muscular_pct numeric(5,1)
    check (indice_masa_muscular_pct is null or (indice_masa_muscular_pct >= 0 and indice_masa_muscular_pct <= 200)),
  add column if not exists smi numeric(4,1)
    check (smi is null or (smi >= 0 and smi <= 50)),
  add column if not exists proporcion_hueso_pct numeric(5,1)
    check (proporcion_hueso_pct is null or (proporcion_hueso_pct >= 0 and proporcion_hueso_pct <= 100)),
  add column if not exists agua_corporal_l numeric(5,1)
    check (agua_corporal_l is null or (agua_corporal_l >= 0 and agua_corporal_l <= 200)),
  add column if not exists proteina_kg numeric(6,2)
    check (proteina_kg is null or (proteina_kg >= 0 and proteina_kg <= 200)),
  add column if not exists relacion_cintura_cadera numeric(4,2)
    check (relacion_cintura_cadera is null or (relacion_cintura_cadera >= 0 and relacion_cintura_cadera <= 5));

-- 3) Control de peso
alter table mediciones_composicion_corporal
  add column if not exists peso_deseado_kg numeric(6,2)
    check (peso_deseado_kg is null or (peso_deseado_kg >= 0 and peso_deseado_kg <= 500)),
  add column if not exists control_peso_kg numeric(6,2)
    check (control_peso_kg is null or (control_peso_kg >= -500 and control_peso_kg <= 500)),
  add column if not exists control_grasa_kg numeric(6,2)
    check (control_grasa_kg is null or (control_grasa_kg >= -500 and control_grasa_kg <= 500)),
  add column if not exists control_muscular_kg numeric(6,2)
    check (control_muscular_kg is null or (control_muscular_kg >= -500 and control_muscular_kg <= 500));

-- 4) Valoración clínica y textos del informe
alter table mediciones_composicion_corporal
  add column if not exists clasificacion_corporal text
    check (clasificacion_corporal is null or char_length(clasificacion_corporal) <= 200),
  add column if not exists recomendaciones text
    check (recomendaciones is null or char_length(recomendaciones) <= 4000),
  add column if not exists equilibrio_superior text
    check (equilibrio_superior is null or char_length(equilibrio_superior) <= 120),
  add column if not exists equilibrio_inferior text
    check (equilibrio_inferior is null or char_length(equilibrio_inferior) <= 120),
  add column if not exists equilibrio_superior_inferior text
    check (equilibrio_superior_inferior is null or char_length(equilibrio_superior_inferior) <= 120);

-- 5) Equilibrio muscular (masa magra blanda segmentaria)
alter table mediciones_composicion_corporal
  add column if not exists brazo_izquierdo_masa_magra_blanda_kg numeric(6,2)
    check (brazo_izquierdo_masa_magra_blanda_kg is null or (brazo_izquierdo_masa_magra_blanda_kg >= 0 and brazo_izquierdo_masa_magra_blanda_kg <= 500)),
  add column if not exists brazo_izquierdo_masa_magra_blanda_pct numeric(5,1)
    check (brazo_izquierdo_masa_magra_blanda_pct is null or (brazo_izquierdo_masa_magra_blanda_pct >= 0 and brazo_izquierdo_masa_magra_blanda_pct <= 300)),
  add column if not exists brazo_derecho_masa_magra_blanda_kg numeric(6,2)
    check (brazo_derecho_masa_magra_blanda_kg is null or (brazo_derecho_masa_magra_blanda_kg >= 0 and brazo_derecho_masa_magra_blanda_kg <= 500)),
  add column if not exists brazo_derecho_masa_magra_blanda_pct numeric(5,1)
    check (brazo_derecho_masa_magra_blanda_pct is null or (brazo_derecho_masa_magra_blanda_pct >= 0 and brazo_derecho_masa_magra_blanda_pct <= 300)),
  add column if not exists tronco_masa_magra_blanda_kg numeric(6,2)
    check (tronco_masa_magra_blanda_kg is null or (tronco_masa_magra_blanda_kg >= 0 and tronco_masa_magra_blanda_kg <= 500)),
  add column if not exists tronco_masa_magra_blanda_pct numeric(5,1)
    check (tronco_masa_magra_blanda_pct is null or (tronco_masa_magra_blanda_pct >= 0 and tronco_masa_magra_blanda_pct <= 300)),
  add column if not exists pierna_izquierda_masa_magra_blanda_kg numeric(6,2)
    check (pierna_izquierda_masa_magra_blanda_kg is null or (pierna_izquierda_masa_magra_blanda_kg >= 0 and pierna_izquierda_masa_magra_blanda_kg <= 500)),
  add column if not exists pierna_izquierda_masa_magra_blanda_pct numeric(5,1)
    check (pierna_izquierda_masa_magra_blanda_pct is null or (pierna_izquierda_masa_magra_blanda_pct >= 0 and pierna_izquierda_masa_magra_blanda_pct <= 300)),
  add column if not exists pierna_derecha_masa_magra_blanda_kg numeric(6,2)
    check (pierna_derecha_masa_magra_blanda_kg is null or (pierna_derecha_masa_magra_blanda_kg >= 0 and pierna_derecha_masa_magra_blanda_kg <= 500)),
  add column if not exists pierna_derecha_masa_magra_blanda_pct numeric(5,1)
    check (pierna_derecha_masa_magra_blanda_pct is null or (pierna_derecha_masa_magra_blanda_pct >= 0 and pierna_derecha_masa_magra_blanda_pct <= 300));

-- 6) Análisis segmentario de masa magra
alter table mediciones_composicion_corporal
  add column if not exists brazo_izquierdo_masa_magra_kg numeric(6,2)
    check (brazo_izquierdo_masa_magra_kg is null or (brazo_izquierdo_masa_magra_kg >= 0 and brazo_izquierdo_masa_magra_kg <= 500)),
  add column if not exists brazo_izquierdo_masa_magra_pct numeric(5,1)
    check (brazo_izquierdo_masa_magra_pct is null or (brazo_izquierdo_masa_magra_pct >= 0 and brazo_izquierdo_masa_magra_pct <= 500)),
  add column if not exists brazo_derecho_masa_magra_kg numeric(6,2)
    check (brazo_derecho_masa_magra_kg is null or (brazo_derecho_masa_magra_kg >= 0 and brazo_derecho_masa_magra_kg <= 500)),
  add column if not exists brazo_derecho_masa_magra_pct numeric(5,1)
    check (brazo_derecho_masa_magra_pct is null or (brazo_derecho_masa_magra_pct >= 0 and brazo_derecho_masa_magra_pct <= 500)),
  add column if not exists tronco_masa_magra_kg numeric(6,2)
    check (tronco_masa_magra_kg is null or (tronco_masa_magra_kg >= 0 and tronco_masa_magra_kg <= 500)),
  add column if not exists tronco_masa_magra_pct numeric(5,1)
    check (tronco_masa_magra_pct is null or (tronco_masa_magra_pct >= 0 and tronco_masa_magra_pct <= 500)),
  add column if not exists pierna_izquierda_masa_magra_kg numeric(6,2)
    check (pierna_izquierda_masa_magra_kg is null or (pierna_izquierda_masa_magra_kg >= 0 and pierna_izquierda_masa_magra_kg <= 500)),
  add column if not exists pierna_izquierda_masa_magra_pct numeric(5,1)
    check (pierna_izquierda_masa_magra_pct is null or (pierna_izquierda_masa_magra_pct >= 0 and pierna_izquierda_masa_magra_pct <= 500)),
  add column if not exists pierna_derecha_masa_magra_kg numeric(6,2)
    check (pierna_derecha_masa_magra_kg is null or (pierna_derecha_masa_magra_kg >= 0 and pierna_derecha_masa_magra_kg <= 500)),
  add column if not exists pierna_derecha_masa_magra_pct numeric(5,1)
    check (pierna_derecha_masa_magra_pct is null or (pierna_derecha_masa_magra_pct >= 0 and pierna_derecha_masa_magra_pct <= 500));

-- 7) Proporción de masa muscular
alter table mediciones_composicion_corporal
  add column if not exists brazo_izquierdo_proporcion_muscular_pct numeric(5,1)
    check (brazo_izquierdo_proporcion_muscular_pct is null or (brazo_izquierdo_proporcion_muscular_pct >= 0 and brazo_izquierdo_proporcion_muscular_pct <= 100)),
  add column if not exists brazo_derecho_proporcion_muscular_pct numeric(5,1)
    check (brazo_derecho_proporcion_muscular_pct is null or (brazo_derecho_proporcion_muscular_pct >= 0 and brazo_derecho_proporcion_muscular_pct <= 100)),
  add column if not exists tronco_proporcion_muscular_pct numeric(5,1)
    check (tronco_proporcion_muscular_pct is null or (tronco_proporcion_muscular_pct >= 0 and tronco_proporcion_muscular_pct <= 100)),
  add column if not exists pierna_izquierda_proporcion_muscular_pct numeric(5,1)
    check (pierna_izquierda_proporcion_muscular_pct is null or (pierna_izquierda_proporcion_muscular_pct >= 0 and pierna_izquierda_proporcion_muscular_pct <= 100)),
  add column if not exists pierna_derecha_proporcion_muscular_pct numeric(5,1)
    check (pierna_derecha_proporcion_muscular_pct is null or (pierna_derecha_proporcion_muscular_pct >= 0 and pierna_derecha_proporcion_muscular_pct <= 100));

-- 8) Grasa segmentaria
alter table mediciones_composicion_corporal
  add column if not exists brazo_izquierdo_grasa_segmentaria_pct numeric(5,1)
    check (brazo_izquierdo_grasa_segmentaria_pct is null or (brazo_izquierdo_grasa_segmentaria_pct >= 0 and brazo_izquierdo_grasa_segmentaria_pct <= 100)),
  add column if not exists brazo_derecho_grasa_segmentaria_pct numeric(5,1)
    check (brazo_derecho_grasa_segmentaria_pct is null or (brazo_derecho_grasa_segmentaria_pct >= 0 and brazo_derecho_grasa_segmentaria_pct <= 100)),
  add column if not exists tronco_grasa_segmentaria_pct numeric(5,1)
    check (tronco_grasa_segmentaria_pct is null or (tronco_grasa_segmentaria_pct >= 0 and tronco_grasa_segmentaria_pct <= 100)),
  add column if not exists pierna_izquierda_grasa_segmentaria_pct numeric(5,1)
    check (pierna_izquierda_grasa_segmentaria_pct is null or (pierna_izquierda_grasa_segmentaria_pct >= 0 and pierna_izquierda_grasa_segmentaria_pct <= 100)),
  add column if not exists pierna_derecha_grasa_segmentaria_pct numeric(5,1)
    check (pierna_derecha_grasa_segmentaria_pct is null or (pierna_derecha_grasa_segmentaria_pct >= 0 and pierna_derecha_grasa_segmentaria_pct <= 100));

-- 9) Evaluaciones y rangos de la escala (JSONB)
alter table mediciones_composicion_corporal
  add column if not exists evaluaciones_escala jsonb
    check (evaluaciones_escala is null or jsonb_typeof(evaluaciones_escala) = 'object');

-- 10) Regla de al menos un dato (reemplaza la lista anterior de 15 columnas)
alter table mediciones_composicion_corporal
  drop constraint if exists mediciones_cc_al_menos_un_dato;

alter table mediciones_composicion_corporal
  add constraint mediciones_cc_al_menos_un_dato check (
    num_nonnulls(
      edad_anios, genero, altura_cm, puntuacion_condicion_fisica,
      peso_kg, imc,
      grasa_corporal_pct, masa_grasa_kg, grasa_visceral_indice,
      grasa_subcutanea_pct, masa_grasa_subcutanea_kg,
      masa_libre_grasa_kg, masa_magra_blanda_kg, masa_muscular_kg,
      masa_muscular_esqueletica_kg, masa_muscular_esqueletica_pct,
      indice_masa_muscular_pct, smi, masa_osea_kg, proporcion_hueso_pct,
      agua_corporal_total_pct, agua_corporal_l, proteinas_pct, proteina_kg,
      metabolismo_basal_kcal, edad_metabolica_anios,
      peso_deseado_kg, control_peso_kg, control_grasa_kg, control_muscular_kg,
      complexion, frecuencia_cardiaca_reposo_lpm, relacion_cintura_cadera,
      clasificacion_corporal, recomendaciones,
      equilibrio_superior, equilibrio_inferior, equilibrio_superior_inferior,
      brazo_izquierdo_masa_magra_blanda_kg, brazo_izquierdo_masa_magra_blanda_pct,
      brazo_derecho_masa_magra_blanda_kg, brazo_derecho_masa_magra_blanda_pct,
      tronco_masa_magra_blanda_kg, tronco_masa_magra_blanda_pct,
      pierna_izquierda_masa_magra_blanda_kg, pierna_izquierda_masa_magra_blanda_pct,
      pierna_derecha_masa_magra_blanda_kg, pierna_derecha_masa_magra_blanda_pct,
      brazo_izquierdo_masa_magra_kg, brazo_izquierdo_masa_magra_pct,
      brazo_derecho_masa_magra_kg, brazo_derecho_masa_magra_pct,
      tronco_masa_magra_kg, tronco_masa_magra_pct,
      pierna_izquierda_masa_magra_kg, pierna_izquierda_masa_magra_pct,
      pierna_derecha_masa_magra_kg, pierna_derecha_masa_magra_pct,
      brazo_izquierdo_proporcion_muscular_pct, brazo_derecho_proporcion_muscular_pct,
      tronco_proporcion_muscular_pct, pierna_izquierda_proporcion_muscular_pct,
      pierna_derecha_proporcion_muscular_pct,
      brazo_izquierdo_grasa_segmentaria_pct, brazo_derecho_grasa_segmentaria_pct,
      tronco_grasa_segmentaria_pct, pierna_izquierda_grasa_segmentaria_pct,
      pierna_derecha_grasa_segmentaria_pct
    ) > 0
  );

-- 11) Documentación de columnas
comment on column mediciones_composicion_corporal.edad_anios is
  'Edad del paciente informada por la báscula (años) al momento de la medición.';
comment on column mediciones_composicion_corporal.masa_muscular_esqueletica_kg is
  'Músculo esquelético (kg) informado por la báscula.';
comment on column mediciones_composicion_corporal.masa_muscular_esqueletica_pct is
  'Proporción de músculo esquelético (%) respecto al peso.';
comment on column mediciones_composicion_corporal.indice_masa_muscular_pct is
  'Índice de masa muscular (%) informado por la báscula.';
comment on column mediciones_composicion_corporal.smi is
  'SMI: índice de músculo esquelético (kg/m²).';
comment on column mediciones_composicion_corporal.grasa_subcutanea_pct is
  'Índice de grasa subcutánea (%) informado por la báscula.';
comment on column mediciones_composicion_corporal.masa_grasa_subcutanea_kg is
  'Masa de grasa subcutánea (kg).';
comment on column mediciones_composicion_corporal.agua_corporal_l is
  'Agua corporal total en litros (la proporción está en agua_corporal_total_pct).';
comment on column mediciones_composicion_corporal.proteina_kg is
  'Masa proteica en kg (la proporción está en proteinas_pct).';
comment on column mediciones_composicion_corporal.relacion_cintura_cadera is
  'Relación cintura-cadera (adimensional).';
comment on column mediciones_composicion_corporal.evaluaciones_escala is
  'Rangos personalizados y valoraciones cualitativas del equipo de bioimpedancia: { estados, rangos, segmentos, evaluacion_nutricional, fuerza_corporal }.';

commit;

-- ------------------------------------------------------------
-- Reversa (usar con precaución; perdería los datos nuevos):
-- alter table mediciones_composicion_corporal drop column if exists edad_anios, ...;
-- ------------------------------------------------------------
