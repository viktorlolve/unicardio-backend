-- ============================================================
-- Fase 7: Flujo de staff y médico — pre-registro y activación
-- ============================================================
-- 1. `usuarios.email` se vuelve nullable (pacientes pre-registrados
--    sin correo aún). PostgreSQL permite múltiples nulos en una
--    columna `unique`, así que dos usuarios con email = null
--    coexisten sin conflicto.
-- 2. Nueva columna `cuenta_activada` (default false): solo true
--    tras que el paciente ejecute POST /auth/activar-cuenta.
-- 3. `password_hash` se vuelve nullable: nace null en pre-registro,
--    se define al activar la cuenta.

alter table usuarios
  alter column email drop not null;

alter table usuarios
  alter column password_hash drop not null;

alter table usuarios
  add column if not exists cuenta_activada boolean not null default false;

-- Si la columna ya existía con otro default, normalizarlo a false.
alter table usuarios
  alter column cuenta_activada set default false;

-- Las cuentas que ya existían antes de esta migración ya estaban operativas
-- (tienen contraseña): marcarlas como activadas para no bloquear su login.
update usuarios
   set cuenta_activada = true
 where password_hash is not null
   and cuenta_activada = false;

-- Índice auxiliar para consultas de activación por cédula + no activada.
create index if not exists idx_usuarios_cedula_activada
  on usuarios(cedula) where cuenta_activada = false;

-- Nota: `email` ya tenía `unique`; al ser nullable ahora, múltiples
-- filas con email = null son válidas en PostgreSQL (los nulos no se
-- comparan entre sí para unicacidad).
