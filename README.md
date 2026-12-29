# Backend — UnicardioHA API

API REST en Node.js + Express 5 (ESM) para la plataforma de la Unidad Cardiovascular e Hipertensión Arterial.

## Ejecución

```bash
# Desde la raíz del repositorio
npm run dev:api

# O directamente en este workspace
npm run dev
```

Por defecto escucha en `http://localhost:4000`.

El endpoint de salud es `GET /health`.

## Modo demo y modo PostgreSQL

El backend elige el repositorio al arrancar (`src/repositories/index.js`):

- **Sin `DATABASE_URL` (modo demo):** usa un store en memoria sembrado con datos de demostración (`src/data/seed.js`) con la forma de `cardiologia-schema.sql`. Los cambios se pierden al reiniciar el servidor.
- **Con `DATABASE_URL` (modo PostgreSQL):** usa `src/repositories/postgres.js`, que mapea el esquema real de [`../cardiologia-schema.sql`](../cardiologia-schema.sql). `GET /health` reporta `modo: "postgres"`. El pool en `src/config/db.js` activa SSL para hosts remotos.

Mapeos relevantes al esquema real:

- Laboratorio: `tipos_estudio` con `categoria = 'laboratorio'` y parámetros derivados de `definicion_campos[].clave` (usado como `parametro_id`).
- `estudios.estado = 'completado'` se expone como `cargado`; los resultados viven en `estudios.valores` (JSONB) y `fuera_de_rango` se calcula con `rango_min`/`rango_max`.
- Columnas `date` (`fecha`, `fecha_inicio`, `fecha_nacimiento`) se normalizan a `YYYY-MM-DD` y la API las expone como `${fecha}T12:00:00.000Z`.
- `documentos_clinicos.tipo`: `receta`, `orden_medica`, `referencia`, `otro`; `subido_por` guarda `usuarios.id`.
- `usuarios.cargo` se deriva de `rol` en `src/utils/serializar.js`.
- Errores PostgreSQL (`23505`, `23503`, `23514`, `22P02`) se traducen a respuestas HTTP claras en `src/middlewares/errorHandler.js`.

> Las migraciones antiguas de `backend/migrations/` quedaron obsoletas frente a `cardiologia-schema.sql` y se retiraron. Las migraciones versionadas desde 2026-12-15 están en `backend/migrations/`:
> - `2026-12-17-fase4-6-usuarios-agenda-notificaciones-biometria.sql`: añade `usuarios.es_admin`, `usuarios.notificaciones_push_estado`, `agenda_bloqueos`, `notificaciones`, la categoría `biometria` y el tipo “Composición corporal”. Aplicada en Supabase el 2026-12-17; el Dr. Enrique Bujanda quedó como primer `es_admin`.
> - `2026-12-28-mediciones-composicion-corporal.sql`: añade la tabla clínica `mediciones_composicion_corporal` (15 valores, `notas`, `origen`, auditoría y soft-delete). Idempotente y aplicada en Supabase el 2026-12-28 (0 filas en la base real). El modo demo ya la incluye en el seed (3 mediciones para María González).
> - `2026-12-29-mediciones-composicion-corporal-escala-completa.sql`: Fase 6.2; amplía `mediciones_composicion_corporal` a 68 valores clínicos en 11 grupos, añade `evaluaciones_escala` JSONB, amplía la precisión decimal de kg/control/segmentos y actualiza el constraint de al menos un dato a los 68 campos. Idempotente y aplicada en Supabase el 2026-12-29 (0 filas en la base real). El seed demo incluye las 3 mediciones de María González con todos los valores.

## Variables de entorno

Copiar `.env.example` a `.env` y ajustar:

```env
NODE_ENV=development
PORT=4000
CORS_ORIGIN=http://localhost:5173
JWT_SECRET=cambiar-por-un-secreto-largo-y-aleatorio
JWT_EXPIRES_IN=12h
DATABASE_URL=
SUPABASE_URL=
SUPABASE_SERVICE_KEY=
SUPABASE_BUCKET=
HOLD_MINUTOS=30
ENABLE_JOBS=true
```

En producción `JWT_SECRET` es obligatorio y no puede ser el valor de desarrollo. La `SUPABASE_SERVICE_KEY` omite RLS y debe permanecer solo en el backend, nunca en el frontend ni en el repositorio.

## Estructura

```text
src/
├── config/env.js           Variables y validaciones de entorno
├── config/db.js            Pool, consultas y transacciones PostgreSQL
├── controllers/            Lógica por módulo (auth, citas, pacientes, laboratorio…)
├── data/store.js           Store demo en memoria
├── data/seed.js            Datos de demostración (forma de cardiologia-schema.sql)
├── jobs/                   Holds, recordatorios 48 h/mismo día y generación nocturna de cupos
├── middlewares/            JWT, roles y manejo centralizado de errores
├── repositories/           index.js (selección), demo.js, postgres.js
├── routes/                 Routers de Express
├── services/               Supabase Storage (URLs firmadas), PDF de composición corporal e importación OCR del PDF
├── utils/                  Acceso, fechas, serialización y errores
├── app.js
└── server.js
assets/
└── tessdata/
    └── spa.traineddata.gz  Entrenamiento español de Tesseract para la importación PDF (offline)
scripts/
├── fixtures/
│   └── informe-bascula.pdf Informe real de la báscula usado por el smoke test
├── seed.mjs                Seed de datos de prueba en PostgreSQL real
└── smoke.mjs               Smoke test E2E contra la API
```

## Contrato de respuestas

```json
// Éxito
{ "datos": ... }

// Error
{ "error": "Mensaje legible", "detalles": [] }
```

Códigos usados: `200`, `201`, `400`, `401`, `403`, `404`, `409`, `413`, `422`, `500`, `502` y `503`.

## Roles

- `medico`: cartera propia, expedientes según visibilidad, agenda y configuración de su agenda, tratamientos, documentos, laboratorio y chat. Si además tiene `es_admin`, gestiona usuarios y agendas de otros médicos.
- `staff`: laboratorio clínico y apoyo administrativo. Ve todos los pacientes, confirma/reagenda citas, carga resultados, configura agendas y genera cupos; no usa el chat clínico.
- `paciente`: solo su perfil, citas, documentos, tratamientos, resultados, notificaciones, su última medición de composición corporal (solo lectura y PDF de esa toma) y conversación con su médico regente.

La regla de visibilidad del historial se valida en `src/utils/acceso.js`.

## Zona horaria

Las fechas se guardan en UTC y las consultas de agenda se resuelven con `America/Caracas` mediante `src/utils/fechas.js`.

## Documentos y Supabase Storage

Los archivos clínicos se guardan en el bucket privado configurado en `SUPABASE_BUCKET` (por defecto `documentos-clinicos`, límite 25 MB) y nunca se exponen como URLs públicas.

Flujo de carga (solo médico, `POST /api/documentos/url-carga`):

1. El médico solicita una URL de carga firmada indicando `paciente_id` y `nombre_archivo`; el backend valida visibilidad del paciente y devuelve `{ archivo_path, upload_url }`.
2. El frontend sube el archivo directo a `upload_url` con `PUT` (sin service key).
3. El médico registra el documento con `POST /api/documentos` indicando `archivo_path`. El backend valida que la ruta pertenezca al paciente (`<paciente_id>/<uuid>-<nombre>`), verifica que el objeto exista en el bucket y lo elimina si falla el registro en base de datos.
4. Al listar (`GET /api/documentos`, `GET /pacientes/:id`), el backend devuelve `url` como URL firmada de descarga con 1 h de vigencia para los archivos del bucket; las URLs externas registradas manualmente se conservan.

`GET /api/documentos/estado-storage` informa `{ archivos: boolean, max_bytes }` para que el frontend muestre el selector de archivos cuando Storage está disponible. En modo demo o sin credenciales de Storage se mantiene el registro con un enlace externo opcional.

## Composición corporal

Las mediciones de composición corporal viven en la tabla clínica `mediciones_composicion_corporal` (no en el JSONB `estudios`). Conserva los 15 valores originales y la Fase 6.2 la amplía a 68 columnas clínicas agrupadas en 11 grupos: `generales`, `antropometria`, `grasa`, `musculo`, `hidratacion`, `control_peso`, `clinica`, `equilibrio`, `segmentario`, `proporcion_muscular` y `grasa_segmentaria`. Añade `fecha`, `evaluaciones_escala` (JSONB), `notas`, `origen` (`manual` por defecto o `importacion_pdf` cuando se importa el informe), `registrado_por`, `actualizado_por`, `created_at`, `updated_at` y `eliminado_en`.

- Definiciones canónicas, límites de captura, metadatos de presentación (`decimales`, `familia`, `segmento`, `bloque`) y rangos de referencia en `src/utils/composicionCorporal.js` (el frontend replica la definición en `frontend/src/data/composicionCorporal.js`). Solo IMC (18.5–24.9), grasa visceral (1–9) y agua corporal total (50–65 %) tienen rango fijo y se marcan como `fuera_de_rango`; el resto no genera alertas clínicas.
- `evaluaciones_escala` guarda los datos cualitativos que informa el equipo: `{ estados: { <clave>: "<estado>" }, rangos: { <clave>: { min, max, texto } }, segmentos: { equilibrio | analisis | proporcion_muscular | grasa: { <segmento>: "<evaluación>" } }, evaluacion_nutricional: { agua_corporal, proteina, masa_grasa, masa_osea }, fuerza_corporal: { superior, inferior, musculo } }`. En la API se muestra como «Escala: rango · estado» en estilo neutro; no cuenta para el mínimo de un valor clínico ni genera `fuera_de_rango`.
- Endpoints (montados en `/api/composicion-corporal`):
  - `GET /`: el paciente recibe **solo su medición más reciente** (el repositorio ordena por `fecha desc, created_at desc` y el controlador recorta a una fila); médico y staff reciben el historial completo y deben indicar un `paciente_id` visible (el médico sin parámetro se limita a sus pacientes visibles y el staff obtiene todas).
  - `POST /`, `PATCH /:id`, `DELETE /:id`: solo médico y staff; se exige al menos un valor clínico entre los 68 campos (al crear y tras un `PATCH`, que rechaza con 400 si la medición quedaría sin valores); eliminar es borrado lógico. Al crear se notifica al paciente (`tipo: 'nueva_medicion_corporal'`, `ruta: '/paciente/composicion-corporal'`).
  - `POST /importar-pdf?paciente_id=<uuid>`: solo médico y staff; cuerpo binario `application/pdf` u `application/octet-stream` de hasta 10 MB (`express.raw`). Valida visibilidad del paciente, procesa el informe con `src/services/importarComposicionPdf.js`, reutiliza el esquema de creación y guarda la medición con `origen: 'importacion_pdf'`, la fecha impresa del informe en `fecha` y la misma notificación al paciente. Errores: 400 (sin PDF, no PDF o paciente inválido), 403 (paciente), 413 (> 10 MB), 422 (PDF que no corresponde al informe o no se puede leer). El archivo no se almacena.
  - `GET /:id/pdf`: devuelve el informe PDF. El paciente solo puede descargar su **última** medición (403 si es anterior) y su PDF incluye historial de una sola toma; médico y staff con acceso pueden descargar cualquier medición con el historial completo. El PDF lo genera `src/services/pdfComposicionCorporal.js` con PDFKit (encabezado de marca, panel del paciente, tarjetas destacadas, tablas por grupo solo con los valores informados, columna de referencia con rango fijo o «Escala: rango · estado», bloque de valoraciones de la escala, recomendaciones, notas e historial de las últimas 8 tomas).
- Importación del informe de la báscula (`src/services/importarComposicionPdf.js`): el PDF de la app “De Fit Profile” es de dos páginas con una imagen RGB por página y sin capa de texto. El servicio extrae las imágenes (`FlateDecode`, `ICCBased`/`DeviceRGB`), crea un worker de Tesseract.js (`OEM.LSTM_ONLY`, `spa`) por importación (serializadas en cola), lee recortes calibrados de encabezado, composición, análisis de grasa, diagnóstico, datos adicionales, bloques segmentarios y recomendaciones, y detecta por color de píxel las casillas marcadas y la celda seleccionada de “Formas del cuerpo”. Ensambla los 68 campos, los rangos y valoraciones en `evaluaciones_escala`, valida los valores con los límites de captura y devuelve la fecha impresa. Requiere `tesseract.js@7` (workspace `backend`) y el archivo local `assets/tessdata/spa.traineddata.gz`; se configura con `langPath` absoluto, `gzip: true`, `cacheMethod: 'none'`, por lo que no usa red ni caché en disco.
- No se almacenan artefactos del PDF sin significado clínico (ID del usuario, barras numéricas de referencia, casillas de diagnóstico de obesidad ni texto crudo de grasa visceral). La fecha de medición del PDF se guarda en `fecha`; los campos que el informe no imprime quedan `null` (`masa_muscular_kg`, `complexion`, `frecuencia_cardiaca_reposo_lpm`).
- El botón “Importar desde PDF” del frontend está activo para médico y staff: sube el PDF binario con `apiArchivo` (`Content-Type: application/pdf`), muestra estado de lectura y errores, y al terminar recarga y selecciona la medición importada. El panel del paciente oculta selector de fechas, tendencias e historial; el panel médico conserva historial, tendencias y PDF.

## Smoke test

Con la API corriendo:

```bash
node scripts/smoke.mjs
```

Verifica login de los tres roles, dashboard, pacientes, reserva y confirmación de citas, bloqueo de doble reserva, carga de resultados con detección de valores fuera de rango, documentos, chat, la regla de visibilidad y las fases 6.1/6.2/6.3 de composición corporal: CRUD, permisos, rangos, PDF, notificación, borrado lógico, valores extendidos y `evaluaciones_escala`, creación con la escala completa, validación de `altura_cm` y `evaluaciones_escala`, PATCH que conserva evaluaciones y limpia campos, PATCH que no deja la medición sin valores; el paciente solo recibe su última medición y no descarga PDF de tomas anteriores; e importación real del informe con el fixture `scripts/fixtures/informe-bascula.pdf` (fecha `2026-10-13`, `origen`, autor, notificación, datos generales/antropometría/composición, control de peso, clasificación, recomendaciones, equilibrio, segmentos, rangos, estados y valoraciones), rechazos 403/400/413/422 y limpieza final que restaura el estado vacío de José y la última medición de María. En modo demo pasa 88/88 (incluye 15 pruebas de importación PDF y privacidad del paciente).

> El smoke test **modifica los datos demo** (y en PostgreSQL crea registros reales). Reiniciar el backend restaura el seed original en modo demo.

## Seed en PostgreSQL (datos de prueba)

`scripts/seed.mjs` carga en la base real el mismo conjunto de datos del modo demo, adaptado a `cardiologia-schema.sql`:

- Reutiliza la sede existente (`Sede principal`) y los `tipos_estudio` que ya existan por nombre; inserta los que falten.
- Se niega a ejecutar si `usuarios` ya tiene filas, para no mezclar datos de prueba con datos reales.
- Todo corre en una transacción: si algo falla, no deja nada a medias.

```bash
npm run seed:dry   # valida las inserciones y hace ROLLBACK
npm run seed       # inserta y confirma (COMMIT)
```

> Solo para entornos de prueba/desarrollo. Antes de producción se deben retirar estos datos y crear usuarios reales con contraseñas nuevas.
