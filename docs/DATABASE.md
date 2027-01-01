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
| `20261227000001_adhoc_tasks.sql` | v0.7: tabla `adhoc_tasks` (tareas con hora exacta), RPC `complete_adhoc_task` (cierra el turno vinculado), historial, preferencia `notify_adhoc`, cron `roomiehub-slot` (cada 5 min) |
| `20261227000002_fairness.sql` | v0.7: `rotation_settings.fairness_weeks` / `fairness_threshold` / `streaks_enabled`, preferencia `notify_weekly`, cron `roomiehub-weekly` (domingo 6:00 p. m. Bogotá) |
| `20261227000003_large_households.sql` | v0.7: rol `admin` + `is_admin()` / `set_member_role()`, ofrecer/tomar turno (`offered_by`, `offered_at`, RPC `offer_assignment` / `take_assignment`, trigger de columnas internas), pasos (`chores.checklist`, `chore_assignments.checklist_done`), foto de evidencia (`chore_completions.photo_path`), tablas `comments` y `reactions` |
| `20261227000004_performance_indexes.sql` | v0.7: solo índices |
| `20261227000005_onboarding.sql` | v0.7: `profiles.onboarding_completed_at` / `onboarding_version` (guía rápida) |
| `20261227000006_modules.sql` | v0.7: `apartments.finances_enabled` / `shopping_enabled` (los existentes quedan encendidos; los nuevos nacen apagados), `module_enabled()`, `set_apartment_modules()` y políticas que bloquean escrituras con el módulo apagado |
| `20261227000007_finances.sql` | v0.7: divisiones flexibles (`expenses.split_mode`, `expense_shares.weight`, `create_expense_split` / `update_expense_split` / `split_weighted`), `expenses.receipt_path`, tabla `recurring_expenses` + `generate_recurring_expenses()`, pagos por confirmar (`settlements.status` / `responded_at`, `respond_settlement`), `categories.monthly_budget` |
| `20261227000008_shopping.sql` | v0.7: `shopping_items.owner_id` / `expense_id` (compra → gasto con `shopping_to_expense`, sin contar doble), tabla `shopping_templates` |

Todas son **aditivas** (la 0.6 sigue funcionando sobre ellas) e idempotentes. `supabase/setup_all.sql` las junta en orden (`npm run db:bundle`).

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
  apartments ||--o{ member_absences : ""
  apartments ||--o{ house_notes : ""
  chore_assignments ||--o{ chore_nudges : ""
  apartments ||--o{ adhoc_tasks : ""
  chores ||--o{ adhoc_tasks : "tipo de tarea"
  chore_assignments ||--o| adhoc_tasks : "turno vinculado"
  apartments ||--o{ comments : "turnos, daños, tareas con hora"
  apartments ||--o{ reactions : ""
  apartments ||--o{ recurring_expenses : ""
  recurring_expenses ||--o{ expenses : "generados"
  expenses ||--o{ shopping_items : "compra → gasto"
  apartments ||--o{ shopping_templates : ""
```

## Tablas

| Tabla | Propósito | Notas |
|---|---|---|
| `profiles` | Identidad visible de cada usuario | Creada por trigger al registrarse |
| `apartments` | El hogar | `currency` (COP), `timezone`, `max_members` (1–20), `finances_enabled` / `shopping_enabled` (0.7) |
| `apartment_members` | Pertenencia y rol (`owner`/`admin`/`member`) | PK `(apartment_id, user_id)`; `left_at` en lugar de borrar |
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
| `adhoc_tasks` | Tareas con hora exacta (0.7) | `scheduled_at`, duración, responsable (o disponible), estado `planned`/`in_progress`/`done`/`not_done`/`cancelled`; «hecha» solo por `complete_adhoc_task`; `linked_assignment_id` |
| `comments` | Comentarios (0.7) | En turnos, daños y tareas con hora (`entity_type` + `entity_id`); 1–500 caracteres |
| `reactions` | Reacciones (0.7) | 👍 🙏 🎉 😅 ❤️; una de cada tipo por persona |
| `recurring_expenses` | Gastos recurrentes (0.7) | Plantilla mensual o semanal (`anchor_on`, `next_on`, `paused`); los gastos generados llevan `recurring_id` + `occurrence_on` (sin duplicados) |
| `shopping_templates` | Plantillas de lista (0.7) | `items` jsonb (hasta 100) |
| `activity_logs` | Historial | Escrito solo por triggers; diff de cambios en `changes` |

## Funciones (RPC)

| Función | Uso |
|---|---|
| `create_apartment(name, currency)` | Crea apartamento + dueño + rotación + categorías por defecto (Finanzas y Mercado apagados). Las tareas típicas que se ofrecen al crearlo (Cocina, Baños, Basura) las crea la app después, con `createChore` |
| `invitation_preview(code)` | Nombre y cupo del apartamento antes de unirse |
| `accept_invitation(code)` | Unirse (valida caducidad, usos, cupo; idempotente si ya eres miembro) |
| `leave_apartment`, `remove_member`, `transfer_ownership` | Gestión de membresía |
| `swap_assignments(a, b)` | Intercambio de turnos pendientes de la misma semana |
| `create_expense(...)`, `update_expense(...)` | Gasto + partes en una sola transacción |
| `split_equally(amount, participants)` | División exacta con reparto de residuos |
| `complete_adhoc_task(id, ...)` | Marca hecha una tarea con hora y cierra el turno vinculado (0.7) |
| `offer_assignment`, `take_assignment` | Ofrecer un turno y tomarlo (0.7) |
| `set_member_role(apartment, user, role)` | El propietario nombra o quita administradores (0.7) |
| `set_apartment_modules(apartment, finances, shopping)` | Encender/apagar Finanzas y Mercado; solo propietario o administrador (0.7) |
| `create_expense_split(...)`, `update_expense_split(...)` | Gasto con división igual, por montos, % o partes (0.7) |
| `generate_recurring_expenses(apartment)` | Crea los gastos recurrentes que tocan (idempotente) (0.7) |
| `respond_settlement(id, accept)` | Quien recibe confirma o rechaza un pago (0.7) |
| `shopping_to_expense(...)` | Convierte compras en un gasto dividido, una sola vez (0.7) |
| Vista `member_balances` | Saldo neto por integrante (`security_invoker`) |

## Cómo se verifican

`npm run test:db` ejecuta las migraciones reales sobre PostgreSQL embebido (PGlite) con un sustituto mínimo de Supabase (`auth.uid()`, roles) y comprueba: onboarding e invitaciones, aislamiento entre apartamentos, FKs compuestas, privilegios por columna, división y saldos, rechazo de partes descuadradas, sincronización de completados, intercambios, eventos privados, historial de daños, salida de integrantes y borrado en cascada.
