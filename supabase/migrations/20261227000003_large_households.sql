-- RoomieHub · v0.7 · Hogares grandes: administradores, turnos ofrecidos, comentarios y
-- reacciones, lista de pasos por tarea y foto de evidencia.
-- Additive: new columns with defaults, new tables, new functions, and policies widened from
-- "owner" to "owner or admin". The role check gains 'admin' (v0.6 treats an admin as a member).

-- ---------------------------------------------------------------------------
-- Roles: owner + any number of admins
-- ---------------------------------------------------------------------------
alter table public.apartment_members drop constraint if exists apartment_members_role_check;
alter table public.apartment_members add constraint apartment_members_role_check check (role in ('owner', 'admin', 'member'));

create or replace function public.is_admin(p_apartment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.apartment_members m
    where m.apartment_id = p_apartment and m.user_id = auth.uid() and m.left_at is null and m.role in ('owner', 'admin')
  );
$$;

revoke execute on function public.is_admin(uuid) from public, anon;
grant execute on function public.is_admin(uuid) to authenticated;

-- Only the owner names or removes admins (ownership itself moves with transfer_ownership).
create or replace function public.set_member_role(p_apartment uuid, p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not public.is_owner(p_apartment) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  update public.apartment_members set role = p_role
   where apartment_id = p_apartment and user_id = p_user and left_at is null and role <> 'owner';
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;

-- Moderation that used to be owner-only is shared with admins.
drop policy if exists house_notes_update on public.house_notes;
create policy house_notes_update on public.house_notes for update to authenticated
  using (public.is_member(apartment_id) and (created_by = (select auth.uid()) or public.is_admin(apartment_id)))
  with check (public.is_member(apartment_id));
drop policy if exists house_notes_delete on public.house_notes;
create policy house_notes_delete on public.house_notes for delete to authenticated
  using (public.is_member(apartment_id) and (created_by = (select auth.uid()) or public.is_admin(apartment_id)));

drop policy if exists adhoc_tasks_delete on public.adhoc_tasks;
create policy adhoc_tasks_delete on public.adhoc_tasks for delete to authenticated
  using (public.is_member(apartment_id) and (created_by = auth.uid() or public.is_admin(apartment_id)));

-- admins can mark (or clear) any roomie as away, like the owner
drop policy if exists member_absences_insert on public.member_absences;
create policy member_absences_insert on public.member_absences for insert to authenticated
  with check (public.is_member(apartment_id) and (user_id = (select auth.uid()) or public.is_admin(apartment_id)));
drop policy if exists member_absences_update on public.member_absences;
create policy member_absences_update on public.member_absences for update to authenticated
  using (public.is_member(apartment_id) and (user_id = (select auth.uid()) or public.is_admin(apartment_id)))
  with check (public.is_member(apartment_id) and (user_id = (select auth.uid()) or public.is_admin(apartment_id)));
drop policy if exists member_absences_delete on public.member_absences;
create policy member_absences_delete on public.member_absences for delete to authenticated
  using (public.is_member(apartment_id) and (user_id = (select auth.uid()) or public.is_admin(apartment_id)));

-- ---------------------------------------------------------------------------
-- Offered turns: "¿alguien lo toma?" → "Tomar este turno"
-- ---------------------------------------------------------------------------
alter table public.chore_assignments
  add column if not exists offered_at timestamptz,
  add column if not exists offered_by uuid,
  -- indexes (0-based) of the chore's checklist steps already done in this turn
  add column if not exists checklist_done smallint[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chore_assignments_offered_by_fkey') then
    alter table public.chore_assignments add constraint chore_assignments_offered_by_fkey
      foreign key (apartment_id, offered_by) references public.apartment_members (apartment_id, user_id);
  end if;
end;
$$;

create or replace function public.offer_assignment(p_assignment uuid, p_offer boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.chore_assignments;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_row from public.chore_assignments where id = p_assignment for update;
  if v_row.id is null or not public.is_member(v_row.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;
  if v_row.assignee_id <> auth.uid() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform set_config('roomiehub.rpc', 'on', true);
  update public.chore_assignments
     set offered_at = case when p_offer then now() end,
         offered_by = case when p_offer then auth.uid() end
   where id = p_assignment;
end;
$$;

create or replace function public.take_assignment(p_assignment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.chore_assignments;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_row from public.chore_assignments where id = p_assignment for update;
  if v_row.id is null or not public.is_member(v_row.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' or v_row.offered_at is null then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;
  if v_row.assignee_id = auth.uid() then
    raise exception 'own_turn' using errcode = 'P0001';
  end if;
  -- offered_by stays: whoever offered it owes the favor
  perform set_config('roomiehub.rpc', 'on', true);
  update public.chore_assignments
     set assignee_id = auth.uid(), swapped_at = now(), offered_at = null
   where id = p_assignment;
end;
$$;

-- ---------------------------------------------------------------------------
-- Checklist steps per chore, ticked per turn
-- ---------------------------------------------------------------------------
alter table public.chores add column if not exists checklist text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chores_checklist_max') then
    alter table public.chores add constraint chores_checklist_max check (coalesce(array_length(checklist, 1), 0) <= 12);
  end if;
end;
$$;

create or replace function public.set_checklist_item(p_assignment uuid, p_index smallint, p_done boolean)
returns smallint[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.chore_assignments;
  v_steps int;
  v_done smallint[];
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_row from public.chore_assignments where id = p_assignment for update;
  if v_row.id is null or not public.is_member(v_row.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select coalesce(array_length(checklist, 1), 0) into v_steps from public.chores where id = v_row.chore_id;
  if p_index < 0 or p_index >= v_steps then
    raise exception 'invalid' using errcode = '22023';
  end if;
  v_done := array(select distinct x from unnest(array_remove(v_row.checklist_done, p_index) || case when p_done then array[p_index] else '{}'::smallint[] end) x order by x);
  perform set_config('roomiehub.rpc', 'on', true);
  update public.chore_assignments set checklist_done = v_done where id = p_assignment;
  return v_done;
end;
$$;

-- ---------------------------------------------------------------------------
-- Evidence photo when completing a turn (optional)
-- ---------------------------------------------------------------------------
alter table public.chore_completions add column if not exists photo_path text;

create or replace function public.set_completion_photo(p_assignment uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.chore_completions;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_c from public.chore_completions where assignment_id = p_assignment;
  if v_c.id is null or not public.is_member(v_c.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_c.completed_by <> auth.uid() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_path is not null and split_part(p_path, '/', 1) <> v_c.apartment_id::text then
    raise exception 'invalid' using errcode = '22023';
  end if;
  update public.chore_completions set photo_path = p_path where id = v_c.id;
end;
$$;

revoke execute on function public.offer_assignment(uuid, boolean) from public, anon;
revoke execute on function public.take_assignment(uuid) from public, anon;
revoke execute on function public.set_checklist_item(uuid, smallint, boolean) from public, anon;
revoke execute on function public.set_completion_photo(uuid, text) from public, anon;
grant execute on function public.offer_assignment(uuid, boolean) to authenticated;
grant execute on function public.take_assignment(uuid) to authenticated;
grant execute on function public.set_checklist_item(uuid, smallint, boolean) to authenticated;
grant execute on function public.set_completion_photo(uuid, text) to authenticated;
-- Members may update turns directly (v0.6 reassigns them that way), so a column grant cannot
-- protect the new columns: a trigger only lets them change inside the functions above, which
-- set a transaction-local flag.
create or replace function public.guard_assignment_internal_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.offered_at is distinct from old.offered_at or new.offered_by is distinct from old.offered_by or new.checklist_done is distinct from old.checklist_done)
     and coalesce(current_setting('roomiehub.rpc', true), '') <> 'on' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- whoever gets the turn by other means (swap, cover) no longer has it "on offer"
  if new.assignee_id is distinct from old.assignee_id and coalesce(current_setting('roomiehub.rpc', true), '') <> 'on' then
    new.offered_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists chore_assignments_guard_internal on public.chore_assignments;
create trigger chore_assignments_guard_internal before update on public.chore_assignments
  for each row execute function public.guard_assignment_internal_columns();

-- ---------------------------------------------------------------------------
-- Comments and reactions on turns, damage reports and timed tasks
-- ---------------------------------------------------------------------------
create or replace function public.entity_in_apartment(p_type text, p_id uuid, p_apartment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_type
    when 'assignment' then exists (select 1 from public.chore_assignments where id = p_id and apartment_id = p_apartment)
    when 'report' then exists (select 1 from public.maintenance_reports where id = p_id and apartment_id = p_apartment)
    when 'adhoc' then exists (select 1 from public.adhoc_tasks where id = p_id and apartment_id = p_apartment)
    else false
  end;
$$;

revoke execute on function public.entity_in_apartment(text, uuid, uuid) from public, anon;
grant execute on function public.entity_in_apartment(text, uuid, uuid) to authenticated;

create table if not exists public.comments (
  id            uuid primary key default gen_random_uuid(),
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  entity_type   text not null check (entity_type in ('assignment', 'report', 'adhoc')),
  entity_id     uuid not null,
  author_id     uuid not null default auth.uid(),
  body          text not null check (char_length(btrim(body)) between 1 and 500),
  created_at    timestamptz not null default now(),
  foreign key (apartment_id, author_id) references public.apartment_members (apartment_id, user_id)
);

create index if not exists comments_entity_idx on public.comments (entity_type, entity_id, created_at);
create index if not exists comments_apartment_idx on public.comments (apartment_id, created_at desc);

alter table public.comments enable row level security;
drop policy if exists comments_select on public.comments;
create policy comments_select on public.comments for select to authenticated using (public.is_member(apartment_id));
drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert to authenticated
  with check (public.is_member(apartment_id) and author_id = auth.uid() and public.entity_in_apartment(entity_type, entity_id, apartment_id));
drop policy if exists comments_delete on public.comments;
create policy comments_delete on public.comments for delete to authenticated
  using (public.is_member(apartment_id) and (author_id = auth.uid() or public.is_admin(apartment_id)));

revoke all on public.comments from public, anon;
revoke insert, update, delete on public.comments from authenticated;
grant select, delete on public.comments to authenticated;
grant insert (apartment_id, entity_type, entity_id, author_id, body) on public.comments to authenticated;
grant select, insert, update, delete on public.comments to service_role;

create table if not exists public.reactions (
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  entity_type   text not null check (entity_type in ('assignment', 'report', 'adhoc')),
  entity_id     uuid not null,
  user_id       uuid not null default auth.uid(),
  emoji         text not null check (emoji in ('👍', '🙏', '🎉', '😅', '❤️')),
  created_at    timestamptz not null default now(),
  primary key (entity_type, entity_id, user_id, emoji),
  foreign key (apartment_id, user_id) references public.apartment_members (apartment_id, user_id)
);

create index if not exists reactions_apartment_idx on public.reactions (apartment_id);

alter table public.reactions enable row level security;
drop policy if exists reactions_select on public.reactions;
create policy reactions_select on public.reactions for select to authenticated using (public.is_member(apartment_id));
drop policy if exists reactions_insert on public.reactions;
create policy reactions_insert on public.reactions for insert to authenticated
  with check (public.is_member(apartment_id) and user_id = auth.uid() and public.entity_in_apartment(entity_type, entity_id, apartment_id));
drop policy if exists reactions_delete on public.reactions;
create policy reactions_delete on public.reactions for delete to authenticated
  using (public.is_member(apartment_id) and user_id = auth.uid());

revoke all on public.reactions from public, anon;
revoke insert, update, delete on public.reactions from authenticated;
grant select, delete on public.reactions to authenticated;
grant insert (apartment_id, entity_type, entity_id, user_id, emoji) on public.reactions to authenticated;
grant select, insert, update, delete on public.reactions to service_role;

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['comments', 'reactions'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;
