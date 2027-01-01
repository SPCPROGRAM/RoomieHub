-- v0.7 · Fase 4: índices para hogares grandes y para los avisos programados.
-- Solo agrega índices (idempotente, aditivo). No cambia datos ni permisos.

-- avisos del día / por vencer: buscan turnos pendientes por fecha en todos los apartamentos
create index if not exists chore_assignments_due_pending_idx
  on public.chore_assignments (due_date) where status = 'pending';

-- resumen del domingo: turnos de una semana en todos los apartamentos
create index if not exists chore_assignments_week_all_idx
  on public.chore_assignments (week_start);

-- claves foráneas usadas al borrar (cascade / set null) y al vincular tareas
create index if not exists chore_assignments_chore_idx
  on public.chore_assignments (chore_id);
create index if not exists adhoc_tasks_linked_idx
  on public.adhoc_tasks (linked_assignment_id) where linked_assignment_id is not null;
create index if not exists adhoc_tasks_chore_idx
  on public.adhoc_tasks (chore_id) where chore_id is not null;

-- la app carga lo reciente de cada apartamento en este orden
create index if not exists reactions_apartment_created_idx
  on public.reactions (apartment_id, created_at desc);
create index if not exists shopping_items_apartment_created_idx
  on public.shopping_items (apartment_id, created_at desc);
