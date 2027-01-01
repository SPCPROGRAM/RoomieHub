-- RoomieHub · v0.7 · Tareas con hora exacta ("Marcar tarea")
-- Additive only: the v0.6 app in production keeps working while this is applied.
--
-- Why a new table instead of chore_assignments + a "source" column: turns are tied to the weekly
-- rotation (week_start, occurrence, rotation_index, unique (chore_id, week_start, occurrence),
-- non-null chore_id). A free task with an exact time and its own lifecycle would need those
-- constraints relaxed (not additive) and v0.6 clients would show such rows as broken turns.
-- A task can still point at a chore (chore_id) and close a pending turn (linked_assignment_id).

alter table public.profiles add column if not exists notify_adhoc boolean not null default true;

create table if not exists public.adhoc_tasks (
  id                    uuid primary key default gen_random_uuid(),
  apartment_id          uuid not null references public.apartments (id) on delete cascade,
  chore_id              uuid,
  title                 text not null check (char_length(btrim(title)) between 1 and 80),
  -- null = "disponible": anyone can take it
  assignee_id           uuid,
  created_by            uuid not null default auth.uid(),
  scheduled_at          timestamptz not null,
  status                text not null default 'planned'
                          check (status in ('planned', 'in_progress', 'done', 'cancelled', 'not_done')),
  started_at            timestamptz,
  done_at               timestamptz,
  done_by               uuid,
  duration_min          smallint check (duration_min between 1 and 600),
  note                  text check (char_length(note) <= 300),
  photo_paths           text[] not null default '{}',
  linked_assignment_id  uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (apartment_id, id),
  foreign key (apartment_id, chore_id) references public.chores (apartment_id, id) on delete set null (chore_id),
  foreign key (apartment_id, assignee_id) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, created_by) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, done_by) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, linked_assignment_id) references public.chore_assignments (apartment_id, id) on delete set null (linked_assignment_id),
  constraint adhoc_done_has_time check (status <> 'done' or (done_at is not null and done_by is not null)),
  constraint adhoc_photos_max check (coalesce(array_length(photo_paths, 1), 0) <= 3)
);

create index if not exists adhoc_tasks_apartment_idx on public.adhoc_tasks (apartment_id, scheduled_at desc);
-- the 5-minute notification job only looks at planned tasks around "now"
create index if not exists adhoc_tasks_slot_idx on public.adhoc_tasks (scheduled_at) where status = 'planned';

drop trigger if exists adhoc_tasks_updated_at on public.adhoc_tasks;
create trigger adhoc_tasks_updated_at before update on public.adhoc_tasks
  for each row execute function public.set_updated_at();

-- Leaving "done" (reopening) clears who/when; going "in progress" stamps the start.
create or replace function public.adhoc_task_status_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'done' then
    new.done_at := null;
    new.done_by := null;
  end if;
  if new.status = 'in_progress' and new.started_at is null then
    new.started_at := now();
  end if;
  if new.status = 'planned' then
    new.started_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists adhoc_tasks_status_fields on public.adhoc_tasks;
create trigger adhoc_tasks_status_fields before insert or update on public.adhoc_tasks
  for each row execute function public.adhoc_task_status_fields();

-- ---------------------------------------------------------------------------
-- Activity feed: created / completed / cancelled / not done / deleted. Reschedules are not
-- logged (noise). A completion that also closed a turn is already logged by chore_completions.
-- ---------------------------------------------------------------------------
create or replace function public.log_adhoc_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.adhoc_tasks := coalesce(new, old);
  v_action text;
  v_actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    v_action := 'created';
  elsif tg_op = 'DELETE' then
    if not exists (select 1 from public.apartments where id = old.apartment_id) then
      return null; -- the whole apartment is being deleted
    end if;
    v_action := 'deleted';
  elsif new.status is distinct from old.status then
    if new.status = 'done' then
      if new.linked_assignment_id is not null then
        return null;
      end if;
      v_action := 'completed';
      v_actor := coalesce(new.done_by, v_actor);
    elsif new.status in ('cancelled', 'not_done') then
      v_action := 'status_changed';
    else
      return null;
    end if;
  else
    return null;
  end if;

  insert into public.activity_logs (apartment_id, actor_id, entity_type, entity_id, action, summary, changes)
  values (
    v_row.apartment_id,
    v_actor,
    'adhoc_task',
    v_row.id,
    v_action,
    left(v_row.title, 200),
    case when v_action = 'status_changed' then jsonb_build_object('status', jsonb_build_object('from', old.status, 'to', new.status)) end
  );
  return null;
end;
$$;

revoke execute on function public.log_adhoc_task() from public, anon, authenticated;

drop trigger if exists log_adhoc_tasks on public.adhoc_tasks;
create trigger log_adhoc_tasks after insert or update or delete on public.adhoc_tasks
  for each row execute function public.log_adhoc_task();

-- ---------------------------------------------------------------------------
-- RLS: members see and work on the household's tasks; the creator never changes; only the
-- creator or the owner deletes. "done" is only reached through complete_adhoc_task().
-- ---------------------------------------------------------------------------
alter table public.adhoc_tasks enable row level security;

drop policy if exists adhoc_tasks_select on public.adhoc_tasks;
create policy adhoc_tasks_select on public.adhoc_tasks
  for select to authenticated using (public.is_member(apartment_id));

drop policy if exists adhoc_tasks_insert on public.adhoc_tasks;
create policy adhoc_tasks_insert on public.adhoc_tasks
  for insert to authenticated
  with check (public.is_member(apartment_id) and created_by = auth.uid() and status in ('planned', 'in_progress'));

drop policy if exists adhoc_tasks_update on public.adhoc_tasks;
create policy adhoc_tasks_update on public.adhoc_tasks
  for update to authenticated
  using (public.is_member(apartment_id))
  with check (public.is_member(apartment_id) and status <> 'done');

drop policy if exists adhoc_tasks_delete on public.adhoc_tasks;
create policy adhoc_tasks_delete on public.adhoc_tasks
  for delete to authenticated
  using (public.is_member(apartment_id) and (created_by = auth.uid() or public.is_owner(apartment_id)));

revoke all on public.adhoc_tasks from public, anon;
revoke insert, update, delete on public.adhoc_tasks from authenticated;
grant select, delete on public.adhoc_tasks to authenticated;
grant insert (id, apartment_id, chore_id, title, assignee_id, created_by, scheduled_at, status, duration_min, note, photo_paths, linked_assignment_id)
  on public.adhoc_tasks to authenticated;
-- no update of id, apartment_id, created_by, created_at, done_at, done_by
grant update (chore_id, title, assignee_id, scheduled_at, status, duration_min, note, photo_paths, linked_assignment_id)
  on public.adhoc_tasks to authenticated;
grant select, insert, update, delete on public.adhoc_tasks to service_role;

-- ---------------------------------------------------------------------------
-- complete_adhoc_task: mark done (now, or earlier for "ya la hice") and close the linked
-- pending turn, credited to whoever did it (a favor when that is not the turn's assignee).
-- Taking an "available" task makes you its assignee. Idempotent.
-- ---------------------------------------------------------------------------
create or replace function public.complete_adhoc_task(p_id uuid, p_done_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.adhoc_tasks;
  v_done timestamptz := coalesce(p_done_at, now());
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_task from public.adhoc_tasks where id = p_id for update;
  if v_task.id is null or not public.is_member(v_task.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_task.status = 'done' then
    return;
  end if;
  if v_task.status = 'cancelled' then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;
  if v_done > now() + interval '5 minutes' or v_done < now() - interval '30 days' then
    raise exception 'invalid_time' using errcode = '22007';
  end if;

  update public.adhoc_tasks
     set status = 'done', done_at = v_done, done_by = v_uid, assignee_id = coalesce(assignee_id, v_uid)
   where id = p_id;

  if v_task.linked_assignment_id is not null then
    insert into public.chore_completions (apartment_id, assignment_id, completed_by, completed_at, note)
    select a.apartment_id, a.id, v_uid, v_done, null
      from public.chore_assignments a
     where a.id = v_task.linked_assignment_id and a.status = 'pending'
    on conflict (assignment_id) do nothing;
  end if;
end;
$$;

revoke execute on function public.complete_adhoc_task(uuid, timestamptz) from public, anon;
grant execute on function public.complete_adhoc_task(uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime + the 5-minute "slot" notification job (Supabase only: pg_cron + Vault secrets).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'adhoc_tasks') then
    alter publication supabase_realtime add table public.adhoc_tasks;
  end if;
end;
$$;

do $outer$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'roomiehub-slot') then
      perform cron.unschedule('roomiehub-slot');
    end if;
    perform cron.schedule('roomiehub-slot', '*/5 * * * *', $job$ select public.call_notify('{"job":"slot"}'::jsonb) $job$);
  end if;
end;
$outer$;
