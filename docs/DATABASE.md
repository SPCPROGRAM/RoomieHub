# Modelo de datos

Migraciones en [`supabase/migrations`](../supabase/migrations):

| Archivo | Contenido |
|---|---|
| `20261124000001_schema.sql` | Tablas, claves, restricciones, índices, `updated_at` |
| `20261124000002_functions.sql` | Helpers de membresía, RPCs, triggers (perfil, completados, cuadre de gastos, estados, historial), vista `member_balances`, permisos de funciones |
| `20261124000003_rls.sql` | Row Level Security y privilegios por columna |
| `20261124000004_storage_realtime.sql` | Bucket privado `maintenance-photos` con políticas, publicación Realtime |
| `20261125000001_grants.sql` | Permisos explícitos de tabla para usuarios autenticados (los proyectos nuevos de Supabase ya no los dan solos) |
| `20261126000001_notifications.sql` | Notificaciones push: dispositivos, preferencias, registro de envíos |
| `20261126000002_service_role_grants.sql` | Permisos del rol de servidor para la función `notify` |
| `20261126000003_chore_scheduling.sql` | Días específicos, modos de rotación y persona fija en tareas |
| `20261212000001_more_roomies.sql` | Hasta 20 integrantes e invitaciones de hasta 20 usos, 12 colores, color libre al unirse (trigger `assign_member_color`), `chores.participant_ids` |
| `20261219000001_member_absences.sql` | Tabla `member_absences` (fuera de casa): RLS (cada quien la suya, el administrador la de cualquiera), permisos explícitos y Realtime |
| `20261225000001_convivencia.sql` | v0.6: `chore_nudges` + `nudge_assignment()` (recordar, uno por turno al día), `notify_cover()` (aviso a quien cubre), `call_notify()` (llama a la función `notify` con los secretos de Vault), frecuencia `once` + `chores.due_on`, tabla `house_notes` (tablero), `rotation_settings.compensate_absences`, `member_absences.settled_at`, preferencias `notify_nudge` / `notify_cover` |

## Diagrama entidad-relación

```mermaid
erDiagram
  auth_users ||--|| profiles : "1:1"
  profiles ||--o{ apartment_members : ""
  apartments ||--o{ apartment_members : ""
  apartments ||--o{ invitations : ""
  apartments ||--|| rotation_settings : ""
  apartments ||--o{ categories : ""
  apartments ||--o{ chores : ""
  chores ||--o{ chore_assignments : ""
  chore_assignments ||--o| chore_completions : ""
  apartments ||--o{ expenses : ""
  expenses ||--|{ expense_shares : ""
  apartments ||--o{ settlements : ""
  apartments ||--o{ calendar_events : ""
  apartments ||--o{ shopping_items : ""
  apartments ||--o{ maintenance_reports : ""
  maintenance_reports ||--o{ expenses : "gastos de reparación"
  apartments ||--o{ activity_logs : ""
  categories ||--o{ chores : ""
  categories ||--o{ expenses : ""
  categories ||--o{ shopping_items : ""
  apartment_members ||--o{ chore_assignments : "assignee"
  apartment_members ||--o{ expenses : "paid_by"
  apartment_members ||--o{ expense_shares : "user"
  apartment_members ||--o{ settlements : "from / to"
```

## Tablas

| Tabla | Propósito | Notas |
|---|---|---|
| `profiles` | Identidad visible de cada usuario | Creada por trigger al registrarse |
| `apartments` | El hogar | `currency` (COP), `max_members` (3 por defecto, 1–20) |
| `apartment_members` | Pertenencia y rol (`owner`/`member`) | PK `(apartment_id, user_id)`; `left_at` en lugar de borrar |
| `invitations` | Códigos de invitación | Código único aleatorio, caducidad, usos, revocación |
| `categories` | Categorías por módulo (`chore`/`expense`/`shopping`) | Nombre único por apartamento y módulo |
| `chores` | Definición de tareas | Frecuencia, días, modo de rotación, `participant_ids` (vacío = todos), esfuerzo, `rotation_offset`, archivado |
| `rotation_settings` | Orden de rotación y ancla | Una fila por apartamento |
| `chore_assignments` | Turnos concretos por semana | `UNIQUE (chore_id, week_start, occurrence)`; `original_assignee_id` |
| `chore_completions` | Quién completó y cuándo | Trigger sincroniza `status` del turno |
| `expenses` | Gastos | `amount BIGINT > 0`; opcionalmente ligado a un reporte |
| `expense_shares` | Parte de cada integrante | Suma = monto (constraint trigger diferido) |
| `settlements` | Pagos entre roomies | `from_user <> to_user`; inmutables (crear/borrar) |
| `calendar_events` | Eventos, pagos, recordatorios | Recurrencia, visibilidad `shared`/`private` |
| `shopping_items` | Lista de mercado | Coherencia `status`/`purchased_at` |
| `maintenance_reports` | Daños | Hasta 6 rutas de foto; `resolved_at` automático |
| `member_absences` | Ausencias («fuera de casa») | Rango de fechas incluido; los turnos se cubren con `original_assignee_id` = el ausente; `settled_at` = ya se compensó (o se decidió no hacerlo) |
| `chore_nudges` | Recordatorios de un turno | Solo se escriben con `nudge_assignment()`; único por (turno, día) |
| `house_notes` | Tablero del hogar | `kind`: wifi, rule, contact, notice; `expires_on` oculta avisos vencidos; edita el autor o el administrador; el autor no se puede cambiar |
| `activity_logs` | Historial | Escrito solo por triggers; diff de cambios en `changes` |

## Funciones (RPC)

| Función | Uso |
|---|---|
| `create_apartment(name, currency)` | Crea apartamento + dueño + rotación + categorías por defecto |
| `invitation_preview(code)` | Nombre y cupo del apartamento antes de unirse |
| `accept_invitation(code)` | Unirse (valida caducidad, usos, cupo; idempotente si ya eres miembro) |
| `leave_apartment`, `remove_member`, `transfer_ownership` | Gestión de membresía |
| `swap_assignments(a, b)` | Intercambio de turnos pendientes de la misma semana |
| `create_expense(...)`, `update_expense(...)` | Gasto + partes en una sola transacción |
| `split_equally(amount, participants)` | División exacta con reparto de residuos |
| Vista `member_balances` | Saldo neto por integrante (`security_invoker`) |

## Cómo se verifican

`npm run test:db` ejecuta las migraciones reales sobre PostgreSQL embebido (PGlite) con un sustituto mínimo de Supabase (`auth.uid()`, roles) y comprueba: onboarding e invitaciones, aislamiento entre apartamentos, FKs compuestas, privilegios por columna, división y saldos, rechazo de partes descuadradas, sincronización de completados, intercambios, eventos privados, historial de daños, salida de integrantes y borrado en cascada.
