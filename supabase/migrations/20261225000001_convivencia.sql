-- RoomieHub · 0011 · Convivencia (v0.6.0)
--   1. Recordar a un roomie: one reminder per turn per day, sent as a push by the "notify" function.
--   2. Avisar a quien cubre: push to whoever takes a turn because someone is away.
--   3. Tareas puntuales: chores that happen once (frequency 'once' + due_on).
--   4. Tablero del hogar: WiFi, house rules, useful contacts and notices.
--   5. Compensar al volver: optional per household; an absence is "settled" once handled.
-- Everything is additive: the previous version of the app keeps working with it. Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Preferences for the new notices (on unless the person turns them off)
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists notify_nudge boolean not null default true,  -- a roomie reminds you of a turn
  add column if not exists notify_cover boolean not null default true;  -- you cover someone who is away

-- ---------------------------------------------------------------------------
-- 3. One-off chores
-- ---------------------------------------------------------------------------
alter table public.chores add column if not exists due_on date;

alter table public.chores drop constraint if exists chores_frequency_check;
alter table public.chores add constraint chores_frequency_check
  check (frequency in ('daily', 'twice_weekly', 'weekly', 'biweekly', 'monthly', 'custom_days', 'once'));

alter table public.chores drop constraint if exists chores_once_due_check;
alter table public.chores add constraint chores_once_due_check
  check (frequency <> 'once' or due_on is not null);

-- ---------------------------------------------------------------------------
-- 5. Compensation after an absence
-- ---------------------------------------------------------------------------
alter table public.rotation_settings
  add column if not exists compensate_absences boolean not null default false;

-- set when the returning roomie gave back the covered turns, or chose not to
alter table public.member_absences add column if not exists settled_at timestamptz;

-- ---------------------------------------------------------------------------
-- Calls the "notify" Edge Function (same Vault secrets as the damage notice).
-- Never fails the caller: without pg_net / secrets it does nothing.
-- ---------------------------------------------------------------------------
create or replace function public.call_notify(p_body jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'roomiehub_notify_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'roomiehub_cron_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := p_body
  );
exception when others then
  return;
end;
$$;

revoke execute on function public.call_notify(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Reminders ("nudges")
-- ---------------------------------------------------------------------------
create table if not exists public.chore_nudges (
  id             uuid primary key default gen_random_uuid(),
  apartment_id   uuid not null references public.apartments (id) on delete cascade,
  assignment_id  uuid not null references public.chore_assignments (id) on delete cascade,
  sent_by        uuid references public.profiles (id) on delete set null,
  sent_to        uuid not null references public.profiles (id) on delete cascade,
  sent_on        date not null,
  created_at     timestamptz not null default now(),
  constraint chore_nudges_once_a_day unique (assignment_id, sent_on)
);

create index if not exists chore_nudges_apartment_idx on public.chore_nudges (apartment_id, sent_on);

alter table public.chore_nudges enable row level security;

drop policy if exists chore_nudges_select on public.chore_nudges;
create policy chore_nudges_select on public.chore_nudges for select to authenticated
  using (public.is_member(apartment_id));

-- rows are only written by nudge_assignment(), which applies the rules
grant select on public.chore_nudges to authenticated;
revoke insert, update, delete on public.chore_nudges from authenticated;
revoke all on public.chore_nudges from anon;
grant all on public.chore_nudges to service_role;

-- Remind whoever has a pending turn. Returns 'sent', or 'already' when that turn was already
-- reminded today (by anyone). You cannot remind yourself.
create or replace function public.nudge_assignment(p_assignment uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  a public.chore_assignments%rowtype;
  v_today date;
  v_id uuid;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into a from public.chore_assignments where id = p_assignment;
  if not found or not public.is_member(a.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if a.status <> 'pending' then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;
  if a.assignee_id = v_me then
    raise exception 'own_turn' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.chores c where c.id = a.chore_id and (c.archived_at is not null or not c.active)) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select (now() at time zone coalesce(ap.timezone, 'America/Bogota'))::date into v_today
  from public.apartments ap where ap.id = a.apartment_id;

  insert into public.chore_nudges (apartment_id, assignment_id, sent_by, sent_to, sent_on)
  values (a.apartment_id, a.id, v_me, a.assignee_id, v_today)
  on conflict (assignment_id, sent_on) do nothing
  returning id into v_id;

  if v_id is null then
    return 'already';
  end if;
  perform public.call_notify(jsonb_build_object('job', 'nudge', 'nudge_id', v_id));
  return 'sent';
end;
$$;

revoke execute on function public.nudge_assignment(uuid) from public, anon;
grant execute on function public.nudge_assignment(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Tell whoever covers an absent roomie. The app calls it after reorganising turns; only turns
-- that really are covers (pending, not swapped, taken by someone else) are passed on, and the
-- function sends each one at most once per person.
-- ---------------------------------------------------------------------------
create or replace function public.notify_cover(p_assignment_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select coalesce(array_agg(a.id), '{}') into v_ids
  from (
    select a.id from public.chore_assignments a
    where a.id = any (p_assignment_ids)
      and public.is_member(a.apartment_id)
      and a.status = 'pending'
      and a.swapped_at is null
      and a.assignee_id <> a.original_assignee_id
      and a.assignee_id <> auth.uid()
    limit 100
  ) a;
  if cardinality(v_ids) > 0 then
    perform public.call_notify(jsonb_build_object('job', 'cover', 'assignment_ids', to_jsonb(v_ids)));
  end if;
  return cardinality(v_ids);
end;
$$;

revoke execute on function public.notify_cover(uuid[]) from public, anon;
grant execute on function public.notify_cover(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. House board
-- ---------------------------------------------------------------------------
create table if not exists public.house_notes (
  id            uuid primary key default gen_random_uuid(),
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  kind          text not null check (kind in ('wifi', 'rule', 'contact', 'notice')),
  title         text not null check (char_length(btrim(title)) between 1 and 80),
  body          text check (char_length(body) <= 1000),
  pinned        boolean not null default false,
  expires_on    date,
  created_by    uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists house_notes_apartment_idx on public.house_notes (apartment_id, kind);

drop trigger if exists house_notes_updated_at on public.house_notes;
create trigger house_notes_updated_at before update on public.house_notes
  for each row execute function public.set_updated_at();

alter table public.house_notes enable row level security;

-- everyone in the household reads and adds; you edit your own, the admin anyone's
drop policy if exists house_notes_select on public.house_notes;
create policy house_notes_select on public.house_notes for select to authenticated
  using (public.is_member(apartment_id));

drop policy if exists house_notes_insert on public.house_notes;
create policy house_notes_insert on public.house_notes for insert to authenticated
  with check (public.is_member(apartment_id) and created_by = (select auth.uid()));

drop policy if exists house_notes_update on public.house_notes;
create policy house_notes_update on public.house_notes for update to authenticated
  using (public.is_member(apartment_id) and (created_by = (select auth.uid()) or public.is_owner(apartment_id)))
  with check (public.is_member(apartment_id));

drop policy if exists house_notes_delete on public.house_notes;
create policy house_notes_delete on public.house_notes for delete to authenticated
  using (public.is_member(apartment_id) and (created_by = (select auth.uid()) or public.is_owner(apartment_id)));

grant select, insert, delete on public.house_notes to authenticated;
-- the author and the household never change after creation
revoke update on public.house_notes from authenticated;
grant update (kind, title, body, pinned, expires_on) on public.house_notes to authenticated;
revoke all on public.house_notes from anon;
grant all on public.house_notes to service_role;

-- ---------------------------------------------------------------------------
-- Live updates for the other roomies
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['house_notes', 'chore_nudges'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;
