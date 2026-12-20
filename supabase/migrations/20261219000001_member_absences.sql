-- RoomieHub · 0010 · Fuera de casa (ausencias)
-- A roomie marks the days they are away; their chore turns on those days go to the next available
-- person in that chore's rotation (the turn keeps original_assignee_id = the absent person, so the
-- app shows "covers for …"). Safe to run more than once.

create table if not exists public.member_absences (
  id            uuid primary key default gen_random_uuid(),
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  user_id       uuid not null,
  starts_on     date not null,
  ends_on       date not null,
  note          text check (char_length(note) <= 120),
  created_by    uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (apartment_id, user_id) references public.apartment_members (apartment_id, user_id) on delete cascade,
  constraint member_absences_range check (ends_on >= starts_on and ends_on - starts_on <= 365)
);

create index if not exists member_absences_apartment_idx on public.member_absences (apartment_id, ends_on);

alter table public.member_absences enable row level security;

-- everyone in the household sees who is away; you manage your own absences, the admin anyone's
drop policy if exists member_absences_select on public.member_absences;
create policy member_absences_select on public.member_absences for select to authenticated
  using (public.is_member(apartment_id));

drop policy if exists member_absences_insert on public.member_absences;
create policy member_absences_insert on public.member_absences for insert to authenticated
  with check (public.is_member(apartment_id) and (user_id = (select auth.uid()) or public.is_owner(apartment_id)));

drop policy if exists member_absences_update on public.member_absences;
create policy member_absences_update on public.member_absences for update to authenticated
  using (public.is_member(apartment_id) and (user_id = (select auth.uid()) or public.is_owner(apartment_id)))
  with check (public.is_member(apartment_id) and (user_id = (select auth.uid()) or public.is_owner(apartment_id)));

drop policy if exists member_absences_delete on public.member_absences;
create policy member_absences_delete on public.member_absences for delete to authenticated
  using (public.is_member(apartment_id) and (user_id = (select auth.uid()) or public.is_owner(apartment_id)));

-- new projects grant nothing by default (see 0005): be explicit
grant select, insert, update, delete on public.member_absences to authenticated;
grant select on public.member_absences to service_role;

-- live updates for the other roomies
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'member_absences'
     ) then
    alter publication supabase_realtime add table public.member_absences;
  end if;
end;
$$;
