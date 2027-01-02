-- RoomieHub: todas las migraciones en un solo archivo (generado). Solo para un proyecto NUEVO y vacío.
-- No lo edites a mano: cambia supabase/migrations/ y corre `npm run db:bundle`.

-- ===== 20261124000001_schema.sql =====
-- RoomieHub · 0001 · Schema
-- Tables, keys, constraints and indexes. Every household table carries apartment_id and
-- references its parents through COMPOSITE foreign keys (apartment_id, id) so a row can
-- never point to data from another apartment, even if a client forges ids.
-- Money is stored as BIGINT whole units of the apartment currency (COP has no cents in practice).

set check_function_bodies = off;

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Human-friendly, crypto-random invitation code (10 chars, ~50 bits, no ambiguous chars).
create or replace function public.generate_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 symbols
  raw bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  result text := '';
  i int := 0;
begin
  -- bytes 6 and 8 of a v4 uuid carry version/variant bits; skip them for uniform randomness
  while length(result) < 10 loop
    if i % 16 not in (6, 8) then
      result := result || substr(alphabet, (get_byte(raw, i) % 32) + 1, 1);
    end if;
    i := i + 1;
  end loop;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null check (char_length(btrim(display_name)) between 1 and 60),
  avatar_color  text not null default 'teal'
                check (avatar_color in ('teal', 'violet', 'coral', 'amber', 'sky', 'rose', 'lime', 'slate')),
  locale        text not null default 'es' check (locale in ('es', 'en')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Apartments & membership
-- ---------------------------------------------------------------------------
create table public.apartments (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  currency     text not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  timezone     text not null default 'America/Bogota',
  max_members  smallint not null default 3 check (max_members between 1 and 10),
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger apartments_updated_at before update on public.apartments
  for each row execute function public.set_updated_at();

-- Members are never hard-deleted while they have history: leaving sets left_at.
create table public.apartment_members (
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  role          text not null default 'member' check (role in ('owner', 'member')),
  joined_at     timestamptz not null default now(),
  left_at       timestamptz,
  primary key (apartment_id, user_id)
);

create index apartment_members_user_idx on public.apartment_members (user_id) where left_at is null;

create table public.invitations (
  id            uuid primary key default gen_random_uuid(),
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  code          text not null unique default public.generate_invite_code()
                check (code ~ '^[A-Z0-9]{10}$'),
  created_by    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  expires_at    timestamptz not null default (now() + interval '7 days'),
  max_uses      smallint not null default 2 check (max_uses between 1 and 10),
  uses          smallint not null default 0 check (uses >= 0),
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  constraint invitations_uses_le_max check (uses <= max_uses),
  constraint invitations_expiry_window check (expires_at <= created_at + interval '30 days')
);

create index invitations_apartment_idx on public.invitations (apartment_id);

-- ---------------------------------------------------------------------------
-- Categories (customisable per apartment and module)
-- ---------------------------------------------------------------------------
create table public.categories (
  id            uuid primary key default gen_random_uuid(),
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  scope         text not null check (scope in ('chore', 'expense', 'shopping')),
  name          text not null check (char_length(btrim(name)) between 1 and 40),
  color         text not null default 'slate'
                check (color in ('teal', 'violet', 'coral', 'amber', 'sky', 'rose', 'lime', 'slate')),
  created_at    timestamptz not null default now(),
  unique (apartment_id, id)
);

create unique index categories_unique_name on public.categories (apartment_id, scope, lower(name));

-- ---------------------------------------------------------------------------
-- Chores & weekly rotation
-- ---------------------------------------------------------------------------
create table public.chores (
  id               uuid primary key default gen_random_uuid(),
  apartment_id     uuid not null references public.apartments (id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 100),
  description      text check (char_length(description) <= 500),
  category_id      uuid,
  frequency        text not null default 'weekly'
                   check (frequency in ('daily', 'twice_weekly', 'weekly', 'biweekly', 'monthly')),
  due_weekday      smallint not null default 7 check (due_weekday between 1 and 7), -- ISO: 1 = Monday
  rotation_offset  smallint not null default 0 check (rotation_offset >= 0),
  effort           smallint not null default 2 check (effort between 1 and 5),
  active           boolean not null default true,
  archived_at      timestamptz,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (apartment_id, id),
  foreign key (apartment_id, category_id) references public.categories (apartment_id, id) on delete set null (category_id)
);

create index chores_apartment_idx on public.chores (apartment_id) where archived_at is null;
create trigger chores_updated_at before update on public.chores
  for each row execute function public.set_updated_at();

create table public.rotation_settings (
  apartment_id          uuid primary key references public.apartments (id) on delete cascade,
  member_order          uuid[] not null default '{}',
  anchor_week           date not null default (date_trunc('week', now())::date),
  auto_generate         boolean not null default true,
  repetition_threshold  smallint not null default 3 check (repetition_threshold between 2 and 10),
  last_generated_week   date,
  updated_by            uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at            timestamptz not null default now(),
  constraint rotation_anchor_is_monday check (extract(isodow from anchor_week) = 1)
);

create trigger rotation_settings_updated_at before update on public.rotation_settings
  for each row execute function public.set_updated_at();

create table public.chore_assignments (
  id                    uuid primary key default gen_random_uuid(),
  apartment_id          uuid not null references public.apartments (id) on delete cascade,
  chore_id              uuid not null,
  week_start            date not null check (extract(isodow from week_start) = 1),
  occurrence            smallint not null default 0 check (occurrence between 0 and 6),
  rotation_index        integer not null check (rotation_index >= 0),
  assignee_id           uuid not null,
  original_assignee_id  uuid not null,
  due_date              date not null,
  status                text not null default 'pending' check (status in ('pending', 'done', 'skipped')),
  completed_at          timestamptz,
  swapped_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (apartment_id, id),
  -- idempotent generation: a chore occurrence exists at most once per week
  unique (chore_id, week_start, occurrence),
  foreign key (apartment_id, chore_id) references public.chores (apartment_id, id) on delete cascade,
  foreign key (apartment_id, assignee_id) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, original_assignee_id) references public.apartment_members (apartment_id, user_id),
  constraint assignment_due_in_week check (due_date between week_start and week_start + 6),
  constraint assignment_done_has_time check (status <> 'done' or completed_at is not null)
);

create index chore_assignments_week_idx on public.chore_assignments (apartment_id, week_start);
create index chore_assignments_assignee_idx on public.chore_assignments (apartment_id, assignee_id);
create trigger chore_assignments_updated_at before update on public.chore_assignments
  for each row execute function public.set_updated_at();

create table public.chore_completions (
  id             uuid primary key default gen_random_uuid(),
  apartment_id   uuid not null references public.apartments (id) on delete cascade,
  assignment_id  uuid not null unique,
  completed_by   uuid not null default auth.uid(),
  completed_at   timestamptz not null default now(),
  note           text check (char_length(note) <= 300),
  foreign key (apartment_id, assignment_id) references public.chore_assignments (apartment_id, id) on delete cascade,
  foreign key (apartment_id, completed_by) references public.apartment_members (apartment_id, user_id)
);

create index chore_completions_apartment_idx on public.chore_completions (apartment_id, completed_at desc);

-- ---------------------------------------------------------------------------
-- Maintenance reports (declared before expenses: repairs link to them)
-- ---------------------------------------------------------------------------
create table public.maintenance_reports (
  id              uuid primary key default gen_random_uuid(),
  apartment_id    uuid not null references public.apartments (id) on delete cascade,
  title           text not null check (char_length(btrim(title)) between 1 and 120),
  description     text check (char_length(description) <= 2000),
  location        text check (char_length(location) <= 80),
  status          text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  priority        text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  occurred_on     date not null default current_date,
  reported_by     uuid not null default auth.uid(),
  responsible_id  uuid,
  photo_paths     text[] not null default '{}' check (cardinality(photo_paths) <= 6),
  resolved_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (apartment_id, id),
  foreign key (apartment_id, reported_by) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, responsible_id) references public.apartment_members (apartment_id, user_id)
);

create index maintenance_reports_apartment_idx on public.maintenance_reports (apartment_id, status);
create trigger maintenance_reports_updated_at before update on public.maintenance_reports
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Finances
-- ---------------------------------------------------------------------------
create table public.expenses (
  id                     uuid primary key default gen_random_uuid(),
  apartment_id           uuid not null references public.apartments (id) on delete cascade,
  description            text not null check (char_length(btrim(description)) between 1 and 120),
  amount                 bigint not null check (amount > 0 and amount <= 1000000000000),
  category_id            uuid,
  paid_by                uuid not null,
  spent_on               date not null default current_date,
  split_mode             text not null default 'equal' check (split_mode in ('equal')),
  notes                  text check (char_length(notes) <= 500),
  maintenance_report_id  uuid,
  created_by             uuid not null default auth.uid(),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (apartment_id, id),
  foreign key (apartment_id, category_id) references public.categories (apartment_id, id) on delete set null (category_id),
  foreign key (apartment_id, paid_by) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, maintenance_report_id)
    references public.maintenance_reports (apartment_id, id) on delete set null (maintenance_report_id)
);

create index expenses_apartment_date_idx on public.expenses (apartment_id, spent_on desc);
create index expenses_report_idx on public.expenses (maintenance_report_id) where maintenance_report_id is not null;
create trigger expenses_updated_at before update on public.expenses
  for each row execute function public.set_updated_at();

create table public.expense_shares (
  expense_id    uuid not null,
  apartment_id  uuid not null,
  user_id       uuid not null,
  amount        bigint not null check (amount >= 0),
  primary key (expense_id, user_id),
  foreign key (apartment_id, expense_id) references public.expenses (apartment_id, id) on delete cascade,
  foreign key (apartment_id, user_id) references public.apartment_members (apartment_id, user_id)
);

create index expense_shares_user_idx on public.expense_shares (apartment_id, user_id);

-- Settlements are payments between roomies. They are NOT expenses, so they never
-- inflate spending statistics; they only move balances.
create table public.settlements (
  id            uuid primary key default gen_random_uuid(),
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  from_user     uuid not null,
  to_user       uuid not null,
  amount        bigint not null check (amount > 0 and amount <= 1000000000000),
  settled_on    date not null default current_date,
  note          text check (char_length(note) <= 300),
  created_by    uuid not null default auth.uid(),
  created_at    timestamptz not null default now(),
  constraint settlement_distinct_users check (from_user <> to_user),
  foreign key (apartment_id, from_user) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, to_user) references public.apartment_members (apartment_id, user_id)
);

create index settlements_apartment_idx on public.settlements (apartment_id, settled_on desc);

-- ---------------------------------------------------------------------------
-- Calendar
-- ---------------------------------------------------------------------------
create table public.calendar_events (
  id                     uuid primary key default gen_random_uuid(),
  apartment_id           uuid not null references public.apartments (id) on delete cascade,
  title                  text not null check (char_length(btrim(title)) between 1 and 120),
  description            text check (char_length(description) <= 1000),
  kind                   text not null default 'event' check (kind in ('event', 'payment', 'reminder', 'maintenance')),
  starts_at              timestamptz not null,
  ends_at                timestamptz,
  all_day                boolean not null default false,
  recurrence             text not null default 'none' check (recurrence in ('none', 'weekly', 'monthly')),
  remind_minutes_before  integer check (remind_minutes_before between 0 and 43200),
  amount                 bigint check (amount is null or amount > 0),
  visibility             text not null default 'shared' check (visibility in ('shared', 'private')),
  created_by             uuid not null default auth.uid(),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint event_end_after_start check (ends_at is null or ends_at >= starts_at),
  foreign key (apartment_id, created_by) references public.apartment_members (apartment_id, user_id)
);

create index calendar_events_range_idx on public.calendar_events (apartment_id, starts_at);
create trigger calendar_events_updated_at before update on public.calendar_events
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Shopping list
-- ---------------------------------------------------------------------------
create table public.shopping_items (
  id               uuid primary key default gen_random_uuid(),
  apartment_id     uuid not null references public.apartments (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 80),
  quantity         numeric(10, 2) not null default 1 check (quantity > 0 and quantity <= 9999),
  unit             text check (char_length(unit) <= 16),
  category_id      uuid,
  status           text not null default 'pending' check (status in ('pending', 'purchased')),
  assigned_to      uuid,
  estimated_price  bigint check (estimated_price is null or estimated_price >= 0),
  notes            text check (char_length(notes) <= 300),
  added_by         uuid not null default auth.uid(),
  purchased_by     uuid,
  purchased_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint shopping_purchase_consistency check (
    (status = 'pending' and purchased_at is null) or (status = 'purchased' and purchased_at is not null)
  ),
  foreign key (apartment_id, category_id) references public.categories (apartment_id, id) on delete set null (category_id),
  foreign key (apartment_id, assigned_to) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, purchased_by) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, added_by) references public.apartment_members (apartment_id, user_id)
);

create index shopping_items_apartment_idx on public.shopping_items (apartment_id, status);
create trigger shopping_items_updated_at before update on public.shopping_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Activity log (written only by triggers / security-definer code)
-- ---------------------------------------------------------------------------
create table public.activity_logs (
  id            bigint generated always as identity primary key,
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  actor_id      uuid references public.profiles (id) on delete set null,
  entity_type   text not null,
  entity_id     uuid,
  action        text not null,
  summary       text,
  changes       jsonb,
  created_at    timestamptz not null default now()
);

create index activity_logs_apartment_idx on public.activity_logs (apartment_id, created_at desc);
create index activity_logs_entity_idx on public.activity_logs (entity_type, entity_id);

-- ===== 20261124000002_functions.sql =====
-- RoomieHub · 0002 · Functions, RPCs and triggers

-- ---------------------------------------------------------------------------
-- Membership helpers used by RLS. SECURITY DEFINER avoids recursive RLS checks on
-- apartment_members; search_path is pinned to prevent hijacking.
-- ---------------------------------------------------------------------------
create or replace function public.is_member(p_apartment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.apartment_members m
    where m.apartment_id = p_apartment
      and m.user_id = (select auth.uid())
      and m.left_at is null
  );
$$;

create or replace function public.is_owner(p_apartment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.apartment_members m
    where m.apartment_id = p_apartment
      and m.user_id = (select auth.uid())
      and m.role = 'owner'
      and m.left_at is null
  );
$$;

-- True when the current user is an active member of an apartment where p_user is (or was) a member.
create or replace function public.shares_apartment_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.apartment_members me
    join public.apartment_members other on other.apartment_id = me.apartment_id
    where me.user_id = (select auth.uid())
      and me.left_at is null
      and other.user_id = p_user
  );
$$;

-- ---------------------------------------------------------------------------
-- Profile bootstrap on sign-up
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');
  v_locale text := coalesce(new.raw_user_meta_data ->> 'locale', 'es');
begin
  insert into public.profiles (id, display_name, locale)
  values (
    new.id,
    left(coalesce(v_name, split_part(coalesce(new.email, 'roomie'), '@', 1), 'Roomie'), 60),
    case when v_locale in ('es', 'en') then v_locale else 'es' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Apartments & invitations
-- ---------------------------------------------------------------------------
create or replace function public.create_apartment(p_name text, p_currency text default 'COP')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if (select count(*) from public.apartment_members where user_id = v_uid and left_at is null) >= 5 then
    raise exception 'too_many_apartments' using errcode = 'P0001';
  end if;

  insert into public.apartments (name, currency, created_by)
  values (btrim(p_name), upper(coalesce(p_currency, 'COP')), v_uid)
  returning id into v_id;

  insert into public.apartment_members (apartment_id, user_id, role) values (v_id, v_uid, 'owner');
  insert into public.rotation_settings (apartment_id, member_order, updated_by) values (v_id, array[v_uid], v_uid);

  -- sensible default categories; fully editable afterwards
  insert into public.categories (apartment_id, scope, name, color) values
    (v_id, 'chore', 'Limpieza', 'teal'),
    (v_id, 'chore', 'Cocina', 'amber'),
    (v_id, 'chore', 'Basura y reciclaje', 'lime'),
    (v_id, 'expense', 'Arriendo', 'violet'),
    (v_id, 'expense', 'Servicios', 'sky'),
    (v_id, 'expense', 'Mercado', 'teal'),
    (v_id, 'expense', 'Internet', 'coral'),
    (v_id, 'expense', 'Reparaciones', 'rose'),
    (v_id, 'expense', 'Otros', 'slate'),
    (v_id, 'shopping', 'Despensa', 'amber'),
    (v_id, 'shopping', 'Aseo', 'sky'),
    (v_id, 'shopping', 'Frescos', 'lime');

  insert into public.activity_logs (apartment_id, actor_id, entity_type, entity_id, action, summary)
  values (v_id, v_uid, 'apartment', v_id, 'created', btrim(p_name));

  return v_id;
end;
$$;

-- What a would-be member may learn from a code before joining: the apartment name and capacity.
create or replace function public.invitation_preview(p_code text)
returns table (apartment_name text, member_count integer, max_members integer, expires_at timestamptz, valid boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.name,
         (select count(*)::int from public.apartment_members m where m.apartment_id = a.id and m.left_at is null),
         a.max_members::int,
         i.expires_at,
         (i.revoked_at is null and i.expires_at > now() and i.uses < i.max_uses)
  from public.invitations i
  join public.apartments a on a.id = i.apartment_id
  where i.code = upper(btrim(p_code))
    and auth.uid() is not null;
$$;

create or replace function public.accept_invitation(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.invitations%rowtype;
  v_active int;
  v_max int;
  v_existing public.apartment_members%rowtype;
  v_was_member boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_inv from public.invitations where code = upper(btrim(p_code)) for update;
  if not found then
    raise exception 'invitation_not_found' using errcode = 'P0002';
  end if;
  select * into v_existing from public.apartment_members
  where apartment_id = v_inv.apartment_id and user_id = v_uid;
  v_was_member := found;
  if v_was_member and v_existing.left_at is null then
    return v_inv.apartment_id; -- already a member: idempotent, does not consume a use
  end if;

  if v_inv.revoked_at is not null or v_inv.expires_at <= now() or v_inv.uses >= v_inv.max_uses then
    raise exception 'invitation_invalid' using errcode = 'P0001';
  end if;

  select count(*), max(a.max_members) into v_active, v_max
  from public.apartment_members m join public.apartments a on a.id = m.apartment_id
  where m.apartment_id = v_inv.apartment_id and m.left_at is null;
  if v_active >= v_max then
    raise exception 'apartment_full' using errcode = 'P0001';
  end if;

  if v_was_member then
    update public.apartment_members set left_at = null, role = 'member', joined_at = now()
    where apartment_id = v_inv.apartment_id and user_id = v_uid;
  else
    insert into public.apartment_members (apartment_id, user_id, role)
    values (v_inv.apartment_id, v_uid, 'member');
  end if;

  update public.invitations set uses = uses + 1 where id = v_inv.id;

  update public.rotation_settings
  set member_order = array_append(array_remove(member_order, v_uid), v_uid), updated_by = v_uid
  where apartment_id = v_inv.apartment_id;

  return v_inv.apartment_id;
end;
$$;

create or replace function public.leave_apartment(p_apartment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_others int;
begin
  select role into v_role from public.apartment_members
  where apartment_id = p_apartment and user_id = v_uid and left_at is null;
  if v_role is null then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select count(*) into v_others from public.apartment_members
  where apartment_id = p_apartment and user_id <> v_uid and left_at is null;
  if v_role = 'owner' and v_others > 0 then
    raise exception 'owner_must_transfer' using errcode = 'P0001';
  end if;

  update public.apartment_members set left_at = now() where apartment_id = p_apartment and user_id = v_uid;
  update public.rotation_settings set member_order = array_remove(member_order, v_uid)
  where apartment_id = p_apartment;
end;
$$;

create or replace function public.remove_member(p_apartment uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_owner(p_apartment) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'cannot_remove_self' using errcode = 'P0001';
  end if;
  update public.apartment_members set left_at = now()
  where apartment_id = p_apartment and user_id = p_user and left_at is null;
  update public.rotation_settings set member_order = array_remove(member_order, p_user)
  where apartment_id = p_apartment;
  insert into public.activity_logs (apartment_id, actor_id, entity_type, entity_id, action, summary)
  values (p_apartment, auth.uid(), 'member', p_user, 'removed',
          (select display_name from public.profiles where id = p_user));
end;
$$;

create or replace function public.transfer_ownership(p_apartment uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_owner(p_apartment) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.apartment_members
                 where apartment_id = p_apartment and user_id = p_user and left_at is null) then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  update public.apartment_members set role = 'member' where apartment_id = p_apartment and user_id = auth.uid();
  update public.apartment_members set role = 'owner' where apartment_id = p_apartment and user_id = p_user;
end;
$$;

-- ---------------------------------------------------------------------------
-- Chores
-- ---------------------------------------------------------------------------
-- Swap who does two pending assignments of the same week. Runs with the caller's
-- privileges, so RLS still applies.
create or replace function public.swap_assignments(p_a uuid, p_b uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.chore_assignments%rowtype;
  b public.chore_assignments%rowtype;
begin
  select * into a from public.chore_assignments where id = p_a for update;
  select * into b from public.chore_assignments where id = p_b for update;
  if a.id is null or b.id is null then
    raise exception 'assignment_not_found' using errcode = 'P0002';
  end if;
  if a.apartment_id <> b.apartment_id or a.week_start <> b.week_start then
    raise exception 'swap_requires_same_week' using errcode = 'P0001';
  end if;
  if a.status <> 'pending' or b.status <> 'pending' then
    raise exception 'swap_requires_pending' using errcode = 'P0001';
  end if;
  if a.assignee_id = b.assignee_id then
    raise exception 'swap_same_person' using errcode = 'P0001';
  end if;
  update public.chore_assignments set assignee_id = b.assignee_id, swapped_at = now() where id = a.id;
  update public.chore_assignments set assignee_id = a.assignee_id, swapped_at = now() where id = b.id;
end;
$$;

-- Completing / un-completing keeps chore_assignments.status in step with chore_completions.
create or replace function public.sync_assignment_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.chore_assignments
    set status = 'done', completed_at = new.completed_at
    where id = new.assignment_id;
    return new;
  else
    update public.chore_assignments
    set status = 'pending', completed_at = null
    where id = old.assignment_id and status = 'done';
    return old;
  end if;
end;
$$;

create trigger chore_completions_sync
  after insert or delete on public.chore_completions
  for each row execute function public.sync_assignment_status();

-- ---------------------------------------------------------------------------
-- Finances
-- ---------------------------------------------------------------------------
-- Equal split in whole units. The remainder (amount mod n) is given, one unit each,
-- to the first participants in the given order, so the shares always add up exactly.
-- Mirrors splitEqually() in src/domain/money.ts (both are tested).
create or replace function public.split_equally(p_amount bigint, p_participants uuid[])
returns table (user_id uuid, amount bigint)
language sql
immutable
set search_path = ''
as $$
  select p.uid,
         (p_amount / cardinality(p_participants)) + case when p.ord <= (p_amount % cardinality(p_participants)) then 1 else 0 end
  from unnest(p_participants) with ordinality as p(uid, ord);
$$;

-- Deferred constraint: at commit, every expense's shares must sum to its amount.
create or replace function public.check_expense_shares()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_expense uuid;
  v_amount bigint;
  v_sum bigint;
begin
  v_expense := case when tg_table_name = 'expenses' then (v_row ->> 'id')::uuid
                    else (v_row ->> 'expense_id')::uuid end;
  select amount into v_amount from public.expenses where id = v_expense;
  if v_amount is null then
    return null; -- expense deleted: shares cascade
  end if;
  select coalesce(sum(amount), 0) into v_sum from public.expense_shares where expense_id = v_expense;
  if v_sum <> v_amount then
    raise exception 'expense_shares_mismatch: shares % <> amount %', v_sum, v_amount using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger expense_shares_sum_check
  after insert or update or delete on public.expense_shares
  deferrable initially deferred
  for each row execute function public.check_expense_shares();

create constraint trigger expense_amount_sum_check
  after insert or update of amount on public.expenses
  deferrable initially deferred
  for each row execute function public.check_expense_shares();

create or replace function public.create_expense(
  p_apartment uuid,
  p_description text,
  p_amount bigint,
  p_paid_by uuid,
  p_spent_on date,
  p_participants uuid[],
  p_category uuid default null,
  p_notes text default null,
  p_maintenance_report uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_participants is null or cardinality(p_participants) = 0 then
    raise exception 'participants_required' using errcode = 'P0001';
  end if;
  if (select count(distinct x) from unnest(p_participants) x) <> cardinality(p_participants) then
    raise exception 'participants_duplicated' using errcode = 'P0001';
  end if;

  insert into public.expenses (apartment_id, description, amount, paid_by, spent_on, category_id, notes, maintenance_report_id)
  values (p_apartment, btrim(p_description), p_amount, p_paid_by, coalesce(p_spent_on, current_date),
          p_category, nullif(btrim(p_notes), ''), p_maintenance_report)
  returning id into v_id;

  insert into public.expense_shares (expense_id, apartment_id, user_id, amount)
  select v_id, p_apartment, s.user_id, s.amount from public.split_equally(p_amount, p_participants) s;

  return v_id;
end;
$$;

create or replace function public.update_expense(
  p_expense uuid,
  p_description text,
  p_amount bigint,
  p_paid_by uuid,
  p_spent_on date,
  p_participants uuid[],
  p_category uuid default null,
  p_notes text default null,
  p_maintenance_report uuid default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_apartment uuid;
begin
  if p_participants is null or cardinality(p_participants) = 0 then
    raise exception 'participants_required' using errcode = 'P0001';
  end if;
  select apartment_id into v_apartment from public.expenses where id = p_expense for update;
  if v_apartment is null then
    raise exception 'expense_not_found' using errcode = 'P0002';
  end if;

  update public.expenses
  set description = btrim(p_description), amount = p_amount, paid_by = p_paid_by,
      spent_on = p_spent_on, category_id = p_category, notes = nullif(btrim(p_notes), ''),
      maintenance_report_id = p_maintenance_report
  where id = p_expense;

  delete from public.expense_shares where expense_id = p_expense;
  insert into public.expense_shares (expense_id, apartment_id, user_id, amount)
  select p_expense, v_apartment, s.user_id, s.amount from public.split_equally(p_amount, p_participants) s;
end;
$$;

-- Net balance per member: positive = the others owe them, negative = they owe.
-- security_invoker makes the view obey the caller's RLS.
create or replace view public.member_balances
with (security_invoker = true)
as
select m.apartment_id,
       m.user_id,
       coalesce(paid.total, 0) - coalesce(owed.total, 0)
         + coalesce(sent.total, 0) - coalesce(recv.total, 0) as balance
from public.apartment_members m
left join (select apartment_id, paid_by, sum(amount) total from public.expenses group by 1, 2) paid
  on paid.apartment_id = m.apartment_id and paid.paid_by = m.user_id
left join (select apartment_id, user_id, sum(amount) total from public.expense_shares group by 1, 2) owed
  on owed.apartment_id = m.apartment_id and owed.user_id = m.user_id
left join (select apartment_id, from_user, sum(amount) total from public.settlements group by 1, 2) sent
  on sent.apartment_id = m.apartment_id and sent.from_user = m.user_id
left join (select apartment_id, to_user, sum(amount) total from public.settlements group by 1, 2) recv
  on recv.apartment_id = m.apartment_id and recv.to_user = m.user_id;

-- ---------------------------------------------------------------------------
-- Maintenance: keep resolved_at coherent with status
-- ---------------------------------------------------------------------------
create or replace function public.maintenance_status_timestamps()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('resolved', 'closed') and new.resolved_at is null then
    new.resolved_at := now();
  elsif new.status in ('open', 'in_progress') then
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

create trigger maintenance_reports_status_ts
  before insert or update of status on public.maintenance_reports
  for each row execute function public.maintenance_status_timestamps();

-- ---------------------------------------------------------------------------
-- Activity log triggers: server-side, so history cannot be skipped or forged by clients.
-- ---------------------------------------------------------------------------
create or replace function public.log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_entity text := tg_argv[0];
  v_action text;
  v_changes jsonb;
  v_summary text;
  v_key text;
begin
  v_action := case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
  v_summary := coalesce(v_row ->> 'title', v_row ->> 'name', v_row ->> 'description');

  if tg_op = 'UPDATE' then
    v_changes := '{}'::jsonb;
    for v_key in select jsonb_object_keys(v_new) loop
      if v_key not in ('updated_at', 'created_at') and (v_new -> v_key) is distinct from (v_old -> v_key) then
        v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_object('from', v_old -> v_key, 'to', v_new -> v_key));
      end if;
    end loop;
    if v_changes = '{}'::jsonb then
      return null;
    end if;
    if v_entity = 'chore_assignment' then
      if v_changes ? 'assignee_id' then
        v_action := 'swapped';
      else
        return null; -- status changes are logged through chore_completions
      end if;
    elsif v_changes ? 'status' then
      v_action := 'status_changed';
    end if;
  elsif v_entity = 'chore_completion' then
    v_action := case tg_op when 'INSERT' then 'completed' else 'uncompleted' end;
    select c.title into v_summary
    from public.chore_assignments a join public.chores c on c.id = a.chore_id
    where a.id = (v_row ->> 'assignment_id')::uuid;
  elsif v_entity = 'settlement' then
    v_summary := v_row ->> 'amount';
  elsif v_entity = 'member' then
    v_summary := (select display_name from public.profiles where id = (v_row ->> 'user_id')::uuid);
    v_action := case tg_op when 'INSERT' then 'joined' else v_action end;
  end if;

  if v_entity = 'chore_assignment' then
    select c.title into v_summary from public.chores c where c.id = (v_row ->> 'chore_id')::uuid;
  end if;

  -- private calendar events are not broadcast to the household feed
  if v_entity = 'calendar_event' and (v_row ->> 'visibility') = 'private' then
    return null;
  end if;

  -- when the whole apartment is being deleted, its log goes with it
  if not exists (select 1 from public.apartments where id = (v_row ->> 'apartment_id')::uuid) then
    return null;
  end if;

  insert into public.activity_logs (apartment_id, actor_id, entity_type, entity_id, action, summary, changes)
  values (
    (v_row ->> 'apartment_id')::uuid,
    auth.uid(),
    v_entity,
    case when v_entity = 'member' then (v_row ->> 'user_id')::uuid else (v_row ->> 'id')::uuid end,
    v_action,
    left(v_summary, 200),
    v_changes
  );
  return null;
end;
$$;

create trigger log_chores after insert or update or delete on public.chores
  for each row execute function public.log_activity('chore');
create trigger log_chore_assignments after update on public.chore_assignments
  for each row execute function public.log_activity('chore_assignment');
create trigger log_chore_completions after insert or delete on public.chore_completions
  for each row execute function public.log_activity('chore_completion');
create trigger log_expenses after insert or update or delete on public.expenses
  for each row execute function public.log_activity('expense');
create trigger log_settlements after insert or delete on public.settlements
  for each row execute function public.log_activity('settlement');
create trigger log_calendar_events after insert or update or delete on public.calendar_events
  for each row execute function public.log_activity('calendar_event');
create trigger log_shopping_items after insert or update or delete on public.shopping_items
  for each row execute function public.log_activity('shopping_item');
create trigger log_maintenance_reports after insert or update or delete on public.maintenance_reports
  for each row execute function public.log_activity('maintenance_report');
create trigger log_members after insert on public.apartment_members
  for each row execute function public.log_activity('member');

-- ---------------------------------------------------------------------------
-- Function privileges: RPCs are for signed-in users only.
-- ---------------------------------------------------------------------------
revoke execute on function public.create_apartment(text, text) from public, anon;
revoke execute on function public.invitation_preview(text) from public, anon;
revoke execute on function public.accept_invitation(text) from public, anon;
revoke execute on function public.leave_apartment(uuid) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
revoke execute on function public.transfer_ownership(uuid, uuid) from public, anon;
revoke execute on function public.swap_assignments(uuid, uuid) from public, anon;
revoke execute on function public.create_expense(uuid, text, bigint, uuid, date, uuid[], uuid, text, uuid) from public, anon;
revoke execute on function public.update_expense(uuid, text, bigint, uuid, date, uuid[], uuid, text, uuid) from public, anon;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

grant execute on function public.create_apartment(text, text) to authenticated;
grant execute on function public.invitation_preview(text) to authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.leave_apartment(uuid) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.transfer_ownership(uuid, uuid) to authenticated;
grant execute on function public.swap_assignments(uuid, uuid) to authenticated;
grant execute on function public.create_expense(uuid, text, bigint, uuid, date, uuid[], uuid, text, uuid) to authenticated;
grant execute on function public.update_expense(uuid, text, bigint, uuid, date, uuid[], uuid, text, uuid) to authenticated;

-- ===== 20261124000003_rls.sql =====
-- RoomieHub · 0003 · Row Level Security
-- Multi-tenant isolation: a user only sees and changes rows of apartments where they are an
-- ACTIVE member. The frontend is never trusted; these policies are the security boundary.

alter table public.profiles            enable row level security;
alter table public.apartments          enable row level security;
alter table public.apartment_members   enable row level security;
alter table public.invitations         enable row level security;
alter table public.categories          enable row level security;
alter table public.chores              enable row level security;
alter table public.rotation_settings   enable row level security;
alter table public.chore_assignments   enable row level security;
alter table public.chore_completions   enable row level security;
alter table public.maintenance_reports enable row level security;
alter table public.expenses            enable row level security;
alter table public.expense_shares      enable row level security;
alter table public.settlements         enable row level security;
alter table public.calendar_events     enable row level security;
alter table public.shopping_items      enable row level security;
alter table public.activity_logs       enable row level security;

-- Anonymous visitors get nothing from the data API.
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_apartment_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- apartments (created only through create_apartment())
-- ---------------------------------------------------------------------------
create policy apartments_select on public.apartments for select to authenticated
  using (public.is_member(id));
create policy apartments_update on public.apartments for update to authenticated
  using (public.is_owner(id)) with check (public.is_owner(id));
create policy apartments_delete on public.apartments for delete to authenticated
  using (public.is_owner(id));

-- ---------------------------------------------------------------------------
-- apartment_members (joins/leaves only through RPCs)
-- ---------------------------------------------------------------------------
create policy members_select on public.apartment_members for select to authenticated
  using (public.is_member(apartment_id));

-- ---------------------------------------------------------------------------
-- invitations
-- ---------------------------------------------------------------------------
create policy invitations_select on public.invitations for select to authenticated
  using (public.is_member(apartment_id));
create policy invitations_insert on public.invitations for insert to authenticated
  with check (public.is_member(apartment_id) and created_by = (select auth.uid()) and uses = 0 and revoked_at is null);
-- Only revoking is allowed from the client; use counts are maintained by accept_invitation().
create policy invitations_update on public.invitations for update to authenticated
  using (public.is_member(apartment_id)) with check (public.is_member(apartment_id));
revoke update on public.invitations from authenticated;
grant update (revoked_at) on public.invitations to authenticated;

-- ---------------------------------------------------------------------------
-- Household tables: full CRUD for active members of the apartment.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'categories', 'chores', 'chore_assignments', 'maintenance_reports', 'shopping_items'
  ] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member(apartment_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_member(apartment_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_member(apartment_id)) with check (public.is_member(apartment_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_member(apartment_id))', t || '_delete', t);
  end loop;
end;
$$;

-- rotation_settings: one row per apartment, created by create_apartment()
create policy rotation_select on public.rotation_settings for select to authenticated
  using (public.is_member(apartment_id));
create policy rotation_update on public.rotation_settings for update to authenticated
  using (public.is_member(apartment_id)) with check (public.is_member(apartment_id));

-- chore_completions: you record your own completions
create policy completions_select on public.chore_completions for select to authenticated
  using (public.is_member(apartment_id));
create policy completions_insert on public.chore_completions for insert to authenticated
  with check (public.is_member(apartment_id) and completed_by = (select auth.uid()));
create policy completions_delete on public.chore_completions for delete to authenticated
  using (public.is_member(apartment_id));

-- expenses: anyone in the household may record or correct an expense; creator is stamped.
create policy expenses_select on public.expenses for select to authenticated
  using (public.is_member(apartment_id));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (public.is_member(apartment_id) and created_by = (select auth.uid()));
create policy expenses_update on public.expenses for update to authenticated
  using (public.is_member(apartment_id)) with check (public.is_member(apartment_id));
create policy expenses_delete on public.expenses for delete to authenticated
  using (public.is_member(apartment_id));
-- Column privileges: the creator stamp and the tenant column can never be rewritten.
revoke update on public.expenses from authenticated;
grant update (description, amount, paid_by, spent_on, category_id, notes, maintenance_report_id)
  on public.expenses to authenticated;

create policy shares_select on public.expense_shares for select to authenticated
  using (public.is_member(apartment_id));
create policy shares_insert on public.expense_shares for insert to authenticated
  with check (public.is_member(apartment_id));
create policy shares_delete on public.expense_shares for delete to authenticated
  using (public.is_member(apartment_id));

-- settlements are immutable records: create or delete (to undo a mistake), never edit.
create policy settlements_select on public.settlements for select to authenticated
  using (public.is_member(apartment_id));
create policy settlements_insert on public.settlements for insert to authenticated
  with check (public.is_member(apartment_id) and created_by = (select auth.uid()));
create policy settlements_delete on public.settlements for delete to authenticated
  using (public.is_member(apartment_id) and created_by = (select auth.uid()));

-- calendar: shared events visible to the household, private ones only to their creator
create policy events_select on public.calendar_events for select to authenticated
  using (public.is_member(apartment_id) and (visibility = 'shared' or created_by = (select auth.uid())));
create policy events_insert on public.calendar_events for insert to authenticated
  with check (public.is_member(apartment_id) and created_by = (select auth.uid()));
create policy events_update on public.calendar_events for update to authenticated
  using (public.is_member(apartment_id) and (visibility = 'shared' or created_by = (select auth.uid())))
  with check (public.is_member(apartment_id));
create policy events_delete on public.calendar_events for delete to authenticated
  using (public.is_member(apartment_id) and (visibility = 'shared' or created_by = (select auth.uid())));

-- activity log: read-only for members (written by triggers)
create policy activity_select on public.activity_logs for select to authenticated
  using (public.is_member(apartment_id));
revoke insert, update, delete on public.activity_logs from authenticated;

-- ===== 20261124000004_storage_realtime.sql =====
-- RoomieHub · 0004 · Storage (maintenance photos) and Realtime

-- Extract the apartment id from an object path "<apartment_id>/<report_id>/<file>".
-- Returns null instead of raising when the path is malformed.
create or replace function public.storage_apartment_id(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage')
     and exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then

    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('maintenance-photos', 'maintenance-photos', false, 5242880,
            array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;

    execute $p$create policy "maintenance photos read" on storage.objects for select to authenticated
      using (bucket_id = 'maintenance-photos' and public.is_member(public.storage_apartment_id(name)))$p$;
    execute $p$create policy "maintenance photos insert" on storage.objects for insert to authenticated
      with check (bucket_id = 'maintenance-photos' and public.is_member(public.storage_apartment_id(name)))$p$;
    execute $p$create policy "maintenance photos delete" on storage.objects for delete to authenticated
      using (bucket_id = 'maintenance-photos' and public.is_member(public.storage_apartment_id(name)))$p$;
  end if;
end;
$$;

-- Realtime: other roomies' changes refresh open apps. RLS applies to realtime events.
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'apartment_members', 'chores', 'chore_assignments', 'chore_completions', 'expenses',
      'settlements', 'calendar_events', 'shopping_items', 'maintenance_reports', 'activity_logs'
    ] loop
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

-- ===== 20261125000001_grants.sql =====
-- RoomieHub · 0005 · Explicit table privileges
-- Newer Supabase projects no longer grant privileges on new public tables to the API roles
-- automatically. Grant them explicitly to signed-in users only; RLS still decides WHICH rows.
-- Safe to run more than once.

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Re-apply the column/command restrictions from 0003 (a table-wide grant would widen them).
revoke update on public.invitations from authenticated;
grant update (revoked_at) on public.invitations to authenticated;

revoke update on public.expenses from authenticated;
grant update (description, amount, paid_by, spent_on, category_id, notes, maintenance_report_id)
  on public.expenses to authenticated;

revoke insert, update, delete on public.activity_logs from authenticated;
revoke insert, update, delete on public.member_balances from authenticated;

-- Anonymous visitors still get nothing.
revoke all on all tables in schema public from anon;

-- Tables added by future migrations get the same baseline (they must still enable RLS).
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;

-- ===== 20261126000001_notifications.sql =====
-- RoomieHub · 0006 · Push notifications
-- Devices subscribe (one row per browser/phone), each person chooses which notices to get,
-- and a scheduled Edge Function ("notify") sends them. Secrets (function URL + shared secret)
-- live in Supabase Vault, never in this file.

-- ---------------------------------------------------------------------------
-- Preferences (per person)
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists notify_daily  boolean not null default true,  -- 7:00 "today you have…"
  add column if not exists notify_due    boolean not null default true,  -- 20:00 "still pending…"
  add column if not exists notify_damage boolean not null default true;  -- new damage report

-- ---------------------------------------------------------------------------
-- Push subscriptions (per device)
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles (id) on delete cascade,
  endpoint         text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh           text not null check (char_length(p256dh) <= 200),
  auth             text not null check (char_length(auth) <= 100),
  user_agent       text check (char_length(user_agent) <= 300),
  created_at       timestamptz not null default now(),
  last_success_at  timestamptz
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists push_select on public.push_subscriptions;
drop policy if exists push_delete on public.push_subscriptions;
create policy push_select on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_delete on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- writes go through save_push_subscription() only
grant select, delete on public.push_subscriptions to authenticated;
revoke insert, update on public.push_subscriptions from authenticated;
revoke all on public.push_subscriptions from anon;

-- Register (or move) a device to the current user. A phone that changes hands moves its
-- subscription to the new owner instead of failing on the unique endpoint.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
end;
$$;

revoke execute on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Delivery log: makes every scheduled run idempotent (one daily digest per person per day…)
-- Only the Edge Function (service role) reads/writes it.
-- ---------------------------------------------------------------------------
create table if not exists public.notification_deliveries (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  dedupe_key  text not null,
  sent_at     timestamptz not null default now(),
  primary key (user_id, dedupe_key)
);

alter table public.notification_deliveries enable row level security;
revoke all on public.notification_deliveries from anon, authenticated;

-- ---------------------------------------------------------------------------
-- New damage report -> call the Edge Function right away (via pg_net).
-- Never blocks or fails the insert: if anything is missing, it simply does nothing.
-- ---------------------------------------------------------------------------
create or replace function public.notify_new_damage()
returns trigger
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
    return new;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := jsonb_build_object('job', 'damage', 'report_id', new.id)
  );
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists maintenance_reports_notify on public.maintenance_reports;
create trigger maintenance_reports_notify
  after insert on public.maintenance_reports
  for each row execute function public.notify_new_damage();

-- ---------------------------------------------------------------------------
-- Schedules (Supabase only: needs pg_cron + pg_net). Times are UTC; Colombia is UTC-5:
--   12:00 UTC = 07:00 Bogotá (daily digest) · 01:00 UTC = 20:00 Bogotá (still pending)
-- ---------------------------------------------------------------------------
do $outer$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron with schema pg_catalog;

    perform cron.schedule('roomiehub-daily', '0 12 * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'roomiehub_notify_url'),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
                   (select decrypted_secret from vault.decrypted_secrets where name = 'roomiehub_cron_secret')),
        body := '{"job":"daily"}'::jsonb)
    $job$);

    perform cron.schedule('roomiehub-due', '0 1 * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'roomiehub_notify_url'),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
                   (select decrypted_secret from vault.decrypted_secrets where name = 'roomiehub_cron_secret')),
        body := '{"job":"due"}'::jsonb)
    $job$);
  end if;
end;
$outer$;

-- ===== 20261126000002_service_role_grants.sql =====
-- RoomieHub · 0007 · Privileges for the server role
-- New Supabase projects don't grant table privileges to service_role automatically either.
-- The "notify" Edge Function uses service_role (it bypasses RLS by design, server-side only)
-- and failed with "permission denied for table chore_assignments". Safe to run more than once.

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- ===== 20261126000003_chore_scheduling.sql =====
-- RoomieHub · 0008 · Flexible chore scheduling
--   frequency 'custom_days'  -> specific weekdays (e.g. Mon/Wed/Fri = "día por medio")
--   rotation_mode 'weekly'          -> same person for the whole cycle (original behaviour)
--                 'per_occurrence'  -> each occurrence goes to the next person ("hoy yo, mañana otro")
--                 'fixed'           -> always the same person (fixed_assignee_id)
-- Existing chores keep working unchanged (defaults). Safe to run more than once.

alter table public.chores
  add column if not exists schedule_days smallint[] not null default '{}',
  add column if not exists rotation_mode text not null default 'weekly',
  add column if not exists fixed_assignee_id uuid;

alter table public.chores drop constraint if exists chores_frequency_check;
alter table public.chores add constraint chores_frequency_check
  check (frequency in ('daily', 'twice_weekly', 'weekly', 'biweekly', 'monthly', 'custom_days'));

alter table public.chores drop constraint if exists chores_rotation_mode_check;
alter table public.chores add constraint chores_rotation_mode_check
  check (rotation_mode in ('weekly', 'per_occurrence', 'fixed'));

alter table public.chores drop constraint if exists chores_schedule_days_check;
alter table public.chores add constraint chores_schedule_days_check
  check (
    schedule_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
    and (frequency <> 'custom_days' or cardinality(schedule_days) between 1 and 7)
  );

alter table public.chores drop constraint if exists chores_fixed_assignee_check;
alter table public.chores add constraint chores_fixed_assignee_check
  check (rotation_mode <> 'fixed' or fixed_assignee_id is not null);

alter table public.chores drop constraint if exists chores_fixed_assignee_fkey;
alter table public.chores add constraint chores_fixed_assignee_fkey
  foreign key (apartment_id, fixed_assignee_id) references public.apartment_members (apartment_id, user_id);

-- ===== 20261212000001_more_roomies.sql =====
-- RoomieHub · 0009 · Más roomies (v0.4.0)
--   * apartments can have up to 20 members (was 10); invitations up to 20 uses (was 10)
--   * 4 more colours (indigo, emerald, fuchsia, cyan) so bigger households stay distinguishable
--   * when someone joins, they get a colour nobody else in the apartment is using (if any is free)
--   * chores.participant_ids: who takes part in a chore's rotation (empty = everyone)
-- Existing data keeps working unchanged. Safe to run more than once.

-- capacity -------------------------------------------------------------------
alter table public.apartments drop constraint if exists apartments_max_members_check;
alter table public.apartments add constraint apartments_max_members_check
  check (max_members between 1 and 20);

alter table public.invitations drop constraint if exists invitations_max_uses_check;
alter table public.invitations add constraint invitations_max_uses_check
  check (max_uses between 1 and 20);

-- colours --------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_avatar_color_check;
alter table public.profiles add constraint profiles_avatar_color_check
  check (avatar_color in ('teal', 'violet', 'coral', 'amber', 'sky', 'rose', 'lime', 'slate', 'indigo', 'emerald', 'fuchsia', 'cyan'));

alter table public.categories drop constraint if exists categories_color_check;
alter table public.categories add constraint categories_color_check
  check (color in ('teal', 'violet', 'coral', 'amber', 'sky', 'rose', 'lime', 'slate', 'indigo', 'emerald', 'fuchsia', 'cyan'));

-- A member who joins (or comes back) keeps their colour unless another active member already
-- has it; then they get the first free one. With every colour taken nothing changes.
create or replace function public.assign_member_color()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_palette constant text[] := array['teal', 'violet', 'coral', 'amber', 'sky', 'rose', 'lime', 'indigo', 'emerald', 'fuchsia', 'cyan', 'slate'];
  v_current text;
  v_taken text[];
  v_free text;
begin
  if new.left_at is not null then
    return new;
  end if;
  select avatar_color into v_current from public.profiles where id = new.user_id;
  select coalesce(array_agg(p.avatar_color), '{}') into v_taken
  from public.apartment_members m join public.profiles p on p.id = m.user_id
  where m.apartment_id = new.apartment_id and m.left_at is null and m.user_id <> new.user_id;
  if v_current is null or not (v_current = any (v_taken)) then
    return new;
  end if;
  select c into v_free from unnest(v_palette) with ordinality as t(c, i)
  where not (c = any (v_taken)) order by i limit 1;
  if v_free is not null then
    update public.profiles set avatar_color = v_free where id = new.user_id;
  end if;
  return new;
end;
$$;

revoke all on function public.assign_member_color() from public, anon, authenticated;

drop trigger if exists apartment_members_assign_color on public.apartment_members;
create trigger apartment_members_assign_color
  after insert or update of left_at on public.apartment_members
  for each row execute function public.assign_member_color();

-- chore participants ---------------------------------------------------------
alter table public.chores
  add column if not exists participant_ids uuid[] not null default '{}';

alter table public.chores drop constraint if exists chores_participants_check;
alter table public.chores add constraint chores_participants_check
  check (cardinality(participant_ids) <= 20);

-- ===== 20261219000001_member_absences.sql =====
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

-- ===== 20261225000001_convivencia.sql =====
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

-- ===== 20261227000001_adhoc_tasks.sql =====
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

-- ===== 20261227000002_fairness.sql =====
-- RoomieHub · v0.7 · Equidad: reparto de la carga, favores, rachas y resumen semanal
-- Additive only. Favors and the fair-load score are computed in the app (src/domain/stats.ts)
-- from turns and completions that already exist; here only the household's settings and the
-- Sunday summary job.

alter table public.rotation_settings
  add column if not exists fairness_weeks smallint not null default 4,
  add column if not exists fairness_threshold numeric(3, 2) not null default 0.25,
  add column if not exists streaks_enabled boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rotation_fairness_weeks_check') then
    alter table public.rotation_settings add constraint rotation_fairness_weeks_check check (fairness_weeks in (4, 8));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rotation_fairness_threshold_check') then
    alter table public.rotation_settings add constraint rotation_fairness_threshold_check check (fairness_threshold between 0.05 and 1);
  end if;
end;
$$;

alter table public.profiles add column if not exists notify_weekly boolean not null default true;

-- Sunday 18:00 Bogotá (23:00 UTC): "your week" summary push (Supabase only)
do $outer$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'roomiehub-weekly') then
      perform cron.unschedule('roomiehub-weekly');
    end if;
    perform cron.schedule('roomiehub-weekly', '0 23 * * 0', $job$ select public.call_notify('{"job":"weekly"}'::jsonb) $job$);
  end if;
end;
$outer$;

-- ===== 20261227000003_large_households.sql =====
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

-- ===== 20261227000004_performance_indexes.sql =====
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

-- ===== 20261227000005_onboarding.sql =====
-- v0.7 · Guía rápida de bienvenida (Fase 5b). Solo cambios aditivos; la 0.6 no lee estas columnas.
--
-- onboarding_completed_at: cuándo la persona terminó o saltó la guía (null = todavía no).
-- onboarding_version:      versión de la guía que vio. 0 = ya usaba RoomieHub antes de la guía
--                          (no se le abre de golpe: se le ofrece con una tarjeta descartable).
--
-- Idempotente: las columnas se agregan con "if not exists" y el valor 0 para quienes ya existían
-- se pone UNA sola vez, en la misma ejecución que crea la columna. Repetir el archivo no cambia nada
-- (quien se registre después sigue en null y ve la guía completa).

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'onboarding_version'
  ) then
    alter table public.profiles add column onboarding_version integer;
    update public.profiles set onboarding_version = 0;
  end if;
end
$$;

alter table public.profiles add column if not exists onboarding_completed_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_onboarding_version_check') then
    alter table public.profiles add constraint profiles_onboarding_version_check check (onboarding_version between 0 and 1000);
  end if;
end
$$;

-- ===== 20261227000006_modules.sql =====
-- v0.7 · Fase 6.1: Finanzas y Mercado se encienden por apartamento. Solo cambios aditivos.
--
-- * apartments.finances_enabled / shopping_enabled: false por defecto (los apartamentos NUEVOS nacen
--   con ambos apagados; quien administra los enciende en Ajustes → Módulos).
-- * Los apartamentos que YA existen quedan con ambos ENCENDIDOS. Se hace una sola vez, en la misma
--   ejecución que crea las columnas: repetir este archivo no vuelve a encender nada.
-- * El servidor rechaza escrituras en gastos, partes, pagos y compras si el módulo está apagado
--   (políticas RESTRICTIVAS: se suman a las que ya existen, no las reemplazan). Leer sigue
--   permitido: al volver a encender, los datos reaparecen intactos.
-- * set_apartment_modules(): solo propietario o administradores.
-- * apartments entra a realtime para que el cambio llegue al instante a todos los roomies.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'apartments' and column_name = 'finances_enabled'
  ) then
    alter table public.apartments add column finances_enabled boolean not null default false;
    alter table public.apartments add column if not exists shopping_enabled boolean not null default false;
    update public.apartments set finances_enabled = true, shopping_enabled = true;
  end if;
end
$$;

alter table public.apartments add column if not exists shopping_enabled boolean not null default false;

-- ---------------------------------------------------------------------------
create or replace function public.module_enabled(p_apartment uuid, p_module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case p_module when 'finances' then a.finances_enabled when 'shopping' then a.shopping_enabled else false end
    from public.apartments a
    where a.id = p_apartment
  ), false);
$$;
revoke execute on function public.module_enabled(uuid, text) from public, anon;
grant execute on function public.module_enabled(uuid, text) to authenticated;

-- writes only while the module is on (restrictive: ANDed with the existing member policies)
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('expenses', 'finances'), ('expense_shares', 'finances'), ('settlements', 'finances'), ('shopping_items', 'shopping')
    ) as x(tbl, module)
  loop
    execute format('drop policy if exists %I on public.%I', r.tbl || '_module_insert', r.tbl);
    execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (public.module_enabled(apartment_id, %L))', r.tbl || '_module_insert', r.tbl, r.module);
    execute format('drop policy if exists %I on public.%I', r.tbl || '_module_update', r.tbl);
    execute format('create policy %I on public.%I as restrictive for update to authenticated using (public.module_enabled(apartment_id, %L)) with check (public.module_enabled(apartment_id, %L))', r.tbl || '_module_update', r.tbl, r.module, r.module);
    execute format('drop policy if exists %I on public.%I', r.tbl || '_module_delete', r.tbl);
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using (public.module_enabled(apartment_id, %L))', r.tbl || '_module_delete', r.tbl, r.module);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
create or replace function public.set_apartment_modules(p_apartment uuid, p_finances boolean default null, p_shopping boolean default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin(p_apartment) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.apartments
  set finances_enabled = coalesce(p_finances, finances_enabled),
      shopping_enabled = coalesce(p_shopping, shopping_enabled)
  where id = p_apartment;
end;
$$;
revoke execute on function public.set_apartment_modules(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_apartment_modules(uuid, boolean, boolean) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'apartments'
     ) then
    alter publication supabase_realtime add table public.apartments;
  end if;
end
$$;

-- ===== 20261227000007_finances.sql =====
-- v0.7 · Fase 6.2: Finanzas. Cambios aditivos e idempotentes; la 0.6 sigue funcionando igual
-- (sus funciones create_expense / update_expense no cambian).
--
-- 1. Divisiones flexibles: además de partes iguales, montos exactos, porcentajes y "partes".
--    Siempre en enteros; el residuo se reparte por mayor resto (empate: el orden dado). Las partes
--    suman exactamente el total (lo valida esta función y el trigger diferido que ya existía).
-- 2. Gastos recurrentes (arriendo, internet…): plantillas que se generan solas al abrir la app.
-- 3. Pagos entre roomies confirmados por quien recibe (pendiente → confirmado / rechazado).
-- 4. Foto del recibo (ruta en Storage) y presupuesto mensual por categoría.

-- ---------------------------------------------------------------------------
-- 1. Split modes
-- ---------------------------------------------------------------------------
alter table public.expenses drop constraint if exists expenses_split_mode_check;
alter table public.expenses add constraint expenses_split_mode_check
  check (split_mode in ('equal', 'exact', 'percent', 'shares'));

-- what each person entered: the exact amount, basis points (100 % = 10000) or units of "partes"
alter table public.expense_shares add column if not exists weight bigint check (weight is null or weight > 0);
alter table public.expenses add column if not exists receipt_path text check (receipt_path is null or char_length(receipt_path) <= 300);

grant update (description, amount, paid_by, spent_on, category_id, notes, maintenance_report_id, split_mode, receipt_path)
  on public.expenses to authenticated;

create or replace function public.split_weighted(p_amount bigint, p_mode text, p_users uuid[], p_weights bigint[])
returns table (user_id uuid, amount bigint, weight bigint)
language plpgsql
immutable
set search_path = ''
as $$
#variable_conflict use_column
declare
  n int := coalesce(cardinality(p_users), 0);
  total numeric;
begin
  if n = 0 then
    raise exception 'participants_required' using errcode = 'P0001';
  end if;
  if (select count(distinct x) from unnest(p_users) x) <> n then
    raise exception 'participants_duplicated' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_split' using errcode = 'P0001';
  end if;

  if p_mode = 'equal' then
    return query select s.user_id, s.amount, null::bigint from public.split_equally(p_amount, p_users) s;
    return;
  end if;

  if p_weights is null or cardinality(p_weights) <> n
     or exists (select 1 from unnest(p_weights) w where w is null or w <= 0) then
    raise exception 'invalid_split' using errcode = 'P0001';
  end if;
  total := (select sum(w) from unnest(p_weights) w);

  if p_mode = 'exact' then
    if total <> p_amount then
      raise exception 'split_sum_mismatch' using errcode = 'P0001';
    end if;
    return query select t.u, t.w, t.w from unnest(p_users, p_weights) with ordinality as t(u, w, i) order by t.i;
  elsif p_mode in ('percent', 'shares') then
    if p_mode = 'percent' and total <> 10000 then
      raise exception 'split_sum_mismatch' using errcode = 'P0001';
    end if;
    if p_mode = 'shares' and exists (select 1 from unnest(p_weights) w where w > 1000) then
      raise exception 'invalid_split' using errcode = 'P0001';
    end if;
    return query
      with base as (
        select t.u, t.w, t.i, floor(p_amount::numeric * t.w / total)::bigint as part, (p_amount::numeric * t.w) % total as rest
        from unnest(p_users, p_weights) with ordinality as t(u, w, i)
      ),
      ranked as (
        select b.*, row_number() over (order by b.rest desc, b.i) as rk,
               p_amount - sum(b.part) over () as leftover
        from base b
      )
      select r.u, r.part + case when r.rk <= r.leftover then 1 else 0 end, r.w
      from ranked r
      order by r.i;
  else
    raise exception 'invalid_split' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.split_weighted(bigint, text, uuid[], bigint[]) from public, anon;
grant execute on function public.split_weighted(bigint, text, uuid[], bigint[]) to authenticated;

create or replace function public.create_expense_split(
  p_apartment uuid,
  p_description text,
  p_amount bigint,
  p_paid_by uuid,
  p_spent_on date,
  p_mode text,
  p_users uuid[],
  p_weights bigint[] default null,
  p_category uuid default null,
  p_notes text default null,
  p_maintenance_report uuid default null,
  p_receipt_path text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.expenses (apartment_id, description, amount, paid_by, spent_on, category_id, notes, maintenance_report_id, split_mode, receipt_path)
  values (p_apartment, btrim(p_description), p_amount, p_paid_by, coalesce(p_spent_on, current_date),
          p_category, nullif(btrim(p_notes), ''), p_maintenance_report, p_mode, p_receipt_path)
  returning id into v_id;

  insert into public.expense_shares (expense_id, apartment_id, user_id, amount, weight)
  select v_id, p_apartment, s.user_id, s.amount, s.weight from public.split_weighted(p_amount, p_mode, p_users, p_weights) s;
  return v_id;
end;
$$;
revoke execute on function public.create_expense_split(uuid, text, bigint, uuid, date, text, uuid[], bigint[], uuid, text, uuid, text) from public, anon;
grant execute on function public.create_expense_split(uuid, text, bigint, uuid, date, text, uuid[], bigint[], uuid, text, uuid, text) to authenticated;

create or replace function public.update_expense_split(
  p_expense uuid,
  p_description text,
  p_amount bigint,
  p_paid_by uuid,
  p_spent_on date,
  p_mode text,
  p_users uuid[],
  p_weights bigint[] default null,
  p_category uuid default null,
  p_notes text default null,
  p_maintenance_report uuid default null,
  p_receipt_path text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_apartment uuid;
begin
  select apartment_id into v_apartment from public.expenses where id = p_expense for update;
  if v_apartment is null then
    raise exception 'expense_not_found' using errcode = 'P0002';
  end if;

  update public.expenses
  set description = btrim(p_description), amount = p_amount, paid_by = p_paid_by, spent_on = p_spent_on,
      category_id = p_category, notes = nullif(btrim(p_notes), ''), maintenance_report_id = p_maintenance_report,
      split_mode = p_mode, receipt_path = p_receipt_path
  where id = p_expense;

  delete from public.expense_shares where expense_id = p_expense;
  insert into public.expense_shares (expense_id, apartment_id, user_id, amount, weight)
  select p_expense, v_apartment, s.user_id, s.amount, s.weight from public.split_weighted(p_amount, p_mode, p_users, p_weights) s;
end;
$$;
revoke execute on function public.update_expense_split(uuid, text, bigint, uuid, date, text, uuid[], bigint[], uuid, text, uuid, text) from public, anon;
grant execute on function public.update_expense_split(uuid, text, bigint, uuid, date, text, uuid[], bigint[], uuid, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Recurring expenses
-- ---------------------------------------------------------------------------
create table if not exists public.recurring_expenses (
  id            uuid primary key default gen_random_uuid(),
  apartment_id  uuid not null references public.apartments (id) on delete cascade,
  description   text not null check (char_length(btrim(description)) between 1 and 120),
  amount        bigint not null check (amount > 0 and amount <= 1000000000000),
  paid_by       uuid not null,
  category_id   uuid,
  split_mode    text not null default 'equal' check (split_mode in ('equal', 'exact', 'percent', 'shares')),
  participants  uuid[] not null check (cardinality(participants) between 1 and 20),
  weights       bigint[],
  frequency     text not null check (frequency in ('monthly', 'weekly')),
  -- first occurrence; the n-th is anchor + n months/weeks (no drift at month ends)
  anchor_on     date not null,
  cycles        integer not null default 0 check (cycles >= 0),
  next_on       date not null,
  paused        boolean not null default false,
  created_by    uuid not null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (apartment_id, id),
  constraint recurring_weights_match check (weights is null or cardinality(weights) = cardinality(participants)),
  foreign key (apartment_id, paid_by) references public.apartment_members (apartment_id, user_id),
  foreign key (apartment_id, category_id) references public.categories (apartment_id, id) on delete set null (category_id)
);
create index if not exists recurring_expenses_due_idx on public.recurring_expenses (apartment_id, next_on) where not paused;

alter table public.expenses add column if not exists recurring_id uuid;
alter table public.expenses add column if not exists occurrence_on date;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'expenses_recurring_fk') then
    alter table public.expenses add constraint expenses_recurring_fk foreign key (apartment_id, recurring_id)
      references public.recurring_expenses (apartment_id, id) on delete set null (recurring_id);
  end if;
end
$$;
create unique index if not exists expenses_recurring_once_idx on public.expenses (recurring_id, occurrence_on) where recurring_id is not null;

alter table public.recurring_expenses enable row level security;
revoke all on public.recurring_expenses from public, anon;
grant select, insert, update, delete on public.recurring_expenses to authenticated;
grant select, insert, update, delete on public.recurring_expenses to service_role;

drop policy if exists recurring_expenses_select on public.recurring_expenses;
create policy recurring_expenses_select on public.recurring_expenses for select to authenticated
  using (public.is_member(apartment_id));
drop policy if exists recurring_expenses_insert on public.recurring_expenses;
create policy recurring_expenses_insert on public.recurring_expenses for insert to authenticated
  with check (public.is_member(apartment_id) and public.module_enabled(apartment_id, 'finances'));
drop policy if exists recurring_expenses_update on public.recurring_expenses;
create policy recurring_expenses_update on public.recurring_expenses for update to authenticated
  using (public.is_member(apartment_id) and public.module_enabled(apartment_id, 'finances'))
  with check (public.is_member(apartment_id) and public.module_enabled(apartment_id, 'finances'));
drop policy if exists recurring_expenses_delete on public.recurring_expenses;
create policy recurring_expenses_delete on public.recurring_expenses for delete to authenticated
  using (public.is_member(apartment_id) and public.module_enabled(apartment_id, 'finances'));

-- schedule bookkeeping: a new or moved start resets the count; the start cannot go far back
create or replace function public.recurring_expense_schedule()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' or new.anchor_on is distinct from old.anchor_on or new.frequency is distinct from old.frequency then
    if new.anchor_on < current_date - 31 then
      raise exception 'invalid_start' using errcode = 'P0001';
    end if;
    if tg_op = 'UPDATE' and new.anchor_on < current_date then
      raise exception 'invalid_start' using errcode = 'P0001';
    end if;
    new.cycles := 0;
    new.next_on := new.anchor_on;
  elsif tg_op = 'UPDATE' and current_setting('rh.recurring_generate', true) is distinct from 'on' then
    -- only the generator moves the schedule forward
    new.cycles := old.cycles;
    new.next_on := old.next_on;
  end if;
  if (new.split_mode = 'equal') <> (new.weights is null) then
    raise exception 'invalid_split' using errcode = 'P0001';
  end if;
  -- a template that could not be split is refused now, not when it is due
  perform public.split_weighted(new.amount, new.split_mode, new.participants, new.weights);
  return new;
end;
$$;
revoke execute on function public.recurring_expense_schedule() from public, anon, authenticated;
drop trigger if exists recurring_expenses_schedule on public.recurring_expenses;
create trigger recurring_expenses_schedule before insert or update on public.recurring_expenses
  for each row execute function public.recurring_expense_schedule();

-- Creates the expenses that are due (in the apartment's time zone). Idempotent: an occurrence is
-- created once (unique index); templates are locked while generating, so two phones never race.
create or replace function public.generate_recurring_expenses(p_apartment uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r record;
  v_today date;
  v_count integer := 0;
  v_users uuid[];
  v_weights bigint[];
  v_id uuid;
  v_guard integer;
begin
  if not public.is_member(p_apartment) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.module_enabled(p_apartment, 'finances') then
    return 0;
  end if;
  select (now() at time zone a.timezone)::date into v_today from public.apartments a where a.id = p_apartment;
  perform set_config('rh.recurring_generate', 'on', true);

  for r in
    select * from public.recurring_expenses
    where apartment_id = p_apartment and not paused and next_on <= v_today
    order by next_on
    for update
  loop
    v_guard := 0;
    while r.next_on <= v_today and v_guard < 24 loop
      select array_agg(t.u order by t.i), array_agg(t.w order by t.i) into v_users, v_weights
      from unnest(r.participants, coalesce(r.weights, array_fill(null::bigint, array[cardinality(r.participants)]))) with ordinality as t(u, w, i)
      join public.apartment_members m on m.apartment_id = p_apartment and m.user_id = t.u and m.left_at is null;

      -- someone involved left: pause instead of guessing a new split
      if v_users is null
         or cardinality(v_users) <> cardinality(r.participants)
         or not exists (select 1 from public.apartment_members m where m.apartment_id = p_apartment and m.user_id = r.paid_by and m.left_at is null) then
        update public.recurring_expenses set paused = true where id = r.id;
        exit;
      end if;

      v_id := null;
      insert into public.expenses (apartment_id, description, amount, paid_by, spent_on, category_id, split_mode, recurring_id, occurrence_on)
      values (p_apartment, r.description, r.amount, r.paid_by, r.next_on, r.category_id, r.split_mode, r.id, r.next_on)
      on conflict (recurring_id, occurrence_on) where recurring_id is not null do nothing
      returning id into v_id;
      if v_id is not null then
        insert into public.expense_shares (expense_id, apartment_id, user_id, amount, weight)
        select v_id, p_apartment, s.user_id, s.amount, s.weight
        from public.split_weighted(r.amount, r.split_mode, v_users, case when r.split_mode = 'equal' then null else v_weights end) s;
        v_count := v_count + 1;
      end if;

      r.cycles := r.cycles + 1;
      r.next_on := case r.frequency
        when 'monthly' then (r.anchor_on + make_interval(months => r.cycles))::date
        else r.anchor_on + 7 * r.cycles
      end;
      v_guard := v_guard + 1;
    end loop;
    update public.recurring_expenses set cycles = r.cycles, next_on = r.next_on where id = r.id and not paused;
  end loop;

  perform set_config('rh.recurring_generate', 'off', true);
  return v_count;
end;
$$;
revoke execute on function public.generate_recurring_expenses(uuid) from public, anon;
grant execute on function public.generate_recurring_expenses(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Settlements confirmed by the receiver
-- ---------------------------------------------------------------------------
-- existing payments stay confirmed; from now on only the receiver confirms
alter table public.settlements add column if not exists status text not null default 'confirmed'
  check (status in ('pending', 'confirmed', 'rejected'));
alter table public.settlements add column if not exists responded_at timestamptz;

create or replace function public.settlement_initial_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- the receiver noting "they paid me" needs no confirmation; anyone else's note waits for it
  if auth.uid() is not null and auth.uid() = new.to_user then
    new.status := 'confirmed';
    new.responded_at := now();
  else
    new.status := 'pending';
    new.responded_at := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.settlement_initial_status() from public, anon, authenticated;
drop trigger if exists settlements_initial_status on public.settlements;
create trigger settlements_initial_status before insert on public.settlements
  for each row execute function public.settlement_initial_status();

create or replace function public.respond_settlement(p_settlement uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.settlements%rowtype;
begin
  select * into s from public.settlements where id = p_settlement for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if s.to_user is distinct from auth.uid() or not public.is_member(s.apartment_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.module_enabled(s.apartment_id, 'finances') then
    raise exception 'module_off' using errcode = 'P0001';
  end if;
  if s.status <> 'pending' then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;
  update public.settlements
  set status = case when p_accept then 'confirmed' else 'rejected' end, responded_at = now()
  where id = p_settlement;
end;
$$;
revoke execute on function public.respond_settlement(uuid, boolean) from public, anon;
grant execute on function public.respond_settlement(uuid, boolean) to authenticated;

-- balances only move with confirmed payments (same columns as before)
create or replace view public.member_balances
with (security_invoker = true)
as
select m.apartment_id,
       m.user_id,
       coalesce(paid.total, 0) - coalesce(owed.total, 0)
         + coalesce(sent.total, 0) - coalesce(recv.total, 0) as balance
from public.apartment_members m
left join (select apartment_id, paid_by, sum(amount) total from public.expenses group by 1, 2) paid
  on paid.apartment_id = m.apartment_id and paid.paid_by = m.user_id
left join (select apartment_id, user_id, sum(amount) total from public.expense_shares group by 1, 2) owed
  on owed.apartment_id = m.apartment_id and owed.user_id = m.user_id
left join (select apartment_id, from_user, sum(amount) total from public.settlements where status = 'confirmed' group by 1, 2) sent
  on sent.apartment_id = m.apartment_id and sent.from_user = m.user_id
left join (select apartment_id, to_user, sum(amount) total from public.settlements where status = 'confirmed' group by 1, 2) recv
  on recv.apartment_id = m.apartment_id and recv.to_user = m.user_id;

-- ---------------------------------------------------------------------------
-- 4. Budgets
-- ---------------------------------------------------------------------------
alter table public.categories add column if not exists monthly_budget bigint
  check (monthly_budget is null or (monthly_budget > 0 and monthly_budget <= 1000000000000));

-- ---------------------------------------------------------------------------
-- realtime
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'recurring_expenses'
     ) then
    alter publication supabase_realtime add table public.recurring_expenses;
  end if;
end
$$;

-- ===== 20261227000008_shopping.sql =====
-- v0.7 · Fase 6.3: Mercado. Solo cambios aditivos: la 0.6 sigue funcionando igual.
--
-- * shopping_items.owner_id: de quién es el artículo (vacío = de la casa).
-- * shopping_items.expense_id: el gasto en que se convirtió la compra. Una compra entra a lo sumo a UN
--   gasto (no se cuenta doble). Si se borra el gasto, la compra queda libre otra vez.
-- * shopping_templates: listas guardadas («Despensa mensual», «Aseo»…); los artículos van en JSON.
-- * shopping_to_expense(): convierte compras en un gasto en una sola operación (requiere Finanzas
--   y Mercado encendidos; las políticas restrictivas de la 0006 lo hacen cumplir).

alter table public.shopping_items add column if not exists owner_id uuid;
alter table public.shopping_items add column if not exists expense_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shopping_items_owner_fk') then
    alter table public.shopping_items add constraint shopping_items_owner_fk
      foreign key (apartment_id, owner_id) references public.apartment_members (apartment_id, user_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'shopping_items_expense_fk') then
    alter table public.shopping_items add constraint shopping_items_expense_fk
      foreign key (apartment_id, expense_id) references public.expenses (apartment_id, id) on delete set null (expense_id);
  end if;
end
$$;

create index if not exists shopping_items_expense_idx on public.shopping_items (expense_id) where expense_id is not null;

-- only the conversion function links a purchase to an expense (no hand-made double counting)
create or replace function public.shopping_expense_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.expense_id is distinct from old.expense_id
     and new.expense_id is not null
     and coalesce(current_setting('rh.shopping_to_expense', true), '') <> 'on' then
    raise exception 'invalid_link' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists shopping_expense_guard on public.shopping_items;
create trigger shopping_expense_guard before update on public.shopping_items
  for each row execute function public.shopping_expense_guard();

-- ---------------------------------------------------------------------------
create table if not exists public.shopping_templates (
  id           uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  items        jsonb not null default '[]'::jsonb
               check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 100),
  created_by   uuid not null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (apartment_id, id),
  foreign key (apartment_id, created_by) references public.apartment_members (apartment_id, user_id)
);
create index if not exists shopping_templates_apartment_idx on public.shopping_templates (apartment_id);

alter table public.shopping_templates enable row level security;
grant select, insert, update, delete on public.shopping_templates to authenticated;
revoke all on public.shopping_templates from anon;

drop policy if exists shopping_templates_select on public.shopping_templates;
create policy shopping_templates_select on public.shopping_templates for select to authenticated
  using (public.is_member(apartment_id));
drop policy if exists shopping_templates_insert on public.shopping_templates;
create policy shopping_templates_insert on public.shopping_templates for insert to authenticated
  with check (public.is_member(apartment_id) and public.module_enabled(apartment_id, 'shopping') and created_by = (select auth.uid()));
drop policy if exists shopping_templates_update on public.shopping_templates;
create policy shopping_templates_update on public.shopping_templates for update to authenticated
  using (public.is_member(apartment_id) and public.module_enabled(apartment_id, 'shopping'))
  with check (public.is_member(apartment_id) and public.module_enabled(apartment_id, 'shopping'));
drop policy if exists shopping_templates_delete on public.shopping_templates;
create policy shopping_templates_delete on public.shopping_templates for delete to authenticated
  using (public.is_member(apartment_id) and public.module_enabled(apartment_id, 'shopping'));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shopping_templates'
     ) then
    alter publication supabase_realtime add table public.shopping_templates;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Purchases → one expense. Invoker: every insert/update goes through the normal policies (member,
-- module on). The items are locked so two phones can't convert the same purchase twice.
create or replace function public.shopping_to_expense(
  p_apartment uuid,
  p_items uuid[],
  p_description text,
  p_amount bigint,
  p_paid_by uuid,
  p_users uuid[],
  p_category uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_found int;
  v_id uuid;
begin
  if p_items is null or cardinality(p_items) = 0 or cardinality(p_items) > 200 then
    raise exception 'invalid_items' using errcode = '22023';
  end if;
  select count(*) into v_found
  from (
    select 1 from public.shopping_items i
    where i.apartment_id = p_apartment and i.id = any (p_items)
      and i.status = 'purchased' and i.expense_id is null
    for update
  ) x;
  if v_found <> (select count(distinct x) from unnest(p_items) x) then
    raise exception 'already_converted' using errcode = '23505';
  end if;

  v_id := public.create_expense_split(
    p_apartment, p_description, p_amount, p_paid_by, (now() at time zone coalesce(
      (select a.timezone from public.apartments a where a.id = p_apartment), 'America/Bogota'))::date,
    'equal', p_users, null, p_category, null, null, null);

  perform set_config('rh.shopping_to_expense', 'on', true);
  update public.shopping_items set expense_id = v_id, updated_at = now()
  where apartment_id = p_apartment and id = any (p_items);
  perform set_config('rh.shopping_to_expense', '', true);
  return v_id;
end;
$$;
revoke execute on function public.shopping_to_expense(uuid, uuid[], text, bigint, uuid, uuid[], uuid) from public, anon;
grant execute on function public.shopping_to_expense(uuid, uuid[], text, bigint, uuid, uuid[], uuid) to authenticated;

-- ===== 20270101000001_favor_forgive.sql =====
-- v0.7.1: Clearer favors — forgive owed turns and attribute a completion to the assignee.
-- Additive and idempotent: safe to apply on top of v0.7.0 without breaking older clients.

alter table public.chore_completions
  add column if not exists forgiven_at timestamptz;

-- Mark one or more completed turns as forgiven so they no longer count as owed favors.
-- Allowed for whoever did the favor (completed_by) or an apartment admin/owner.
create or replace function public.forgive_favors(p_assignment_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row record;
  v_updated int := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_assignment_ids is null or cardinality(p_assignment_ids) = 0 then
    return 0;
  end if;

  for v_row in
    select id, apartment_id, completed_by, forgiven_at
    from public.chore_completions
    where assignment_id = any(p_assignment_ids)
  loop
    if not public.is_member(v_row.apartment_id) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if v_row.completed_by <> v_uid and not public.is_admin(v_row.apartment_id) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if v_row.forgiven_at is null then
      update public.chore_completions set forgiven_at = now() where id = v_row.id;
      v_updated := v_updated + 1;
    end if;
  end loop;

  return v_updated;
end;
$$;

-- Complete a turn attributing it either to the caller (a favor when it was someone else's turn)
-- or to the turn's assignee (recording that they did it themselves, without creating a favor).
create or replace function public.complete_assignment_for(p_assignment uuid, p_completed_by uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_a public.chore_assignments;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_a from public.chore_assignments where id = p_assignment;
  if v_a.id is null or not public.is_member(v_a.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_completed_by is null or (p_completed_by <> v_uid and p_completed_by <> v_a.assignee_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.chore_completions (apartment_id, assignment_id, completed_by, note)
  values (v_a.apartment_id, v_a.id, p_completed_by, p_note);
end;
$$;

revoke execute on function public.forgive_favors(uuid[]) from public, anon;
revoke execute on function public.complete_assignment_for(uuid, uuid, text) from public, anon;
grant execute on function public.forgive_favors(uuid[]) to authenticated;
grant execute on function public.complete_assignment_for(uuid, uuid, text) to authenticated;

-- ===== 20270102000001_swap_requests.sql =====
-- RoomieHub · v0.8 · Swap requests (solicitudes de cambio de turno con confirmación y motivo).
-- Asking for a swap no longer reassigns immediately: one or more roomies are notified and see
-- the request (with reason) on Home. Whoever accepts first gets the swap atomically; all other
-- pending requests for either turn are automatically superseded and disappear.
-- Additive and idempotent: safe to apply on top of v0.7.1 without breaking older clients.

create table if not exists public.chore_swap_requests (
  id                  uuid primary key default gen_random_uuid(),
  apartment_id        uuid not null references public.apartments (id) on delete cascade,
  from_assignment_id  uuid not null references public.chore_assignments (id) on delete cascade,
  to_assignment_id    uuid not null references public.chore_assignments (id) on delete cascade,
  requested_by        uuid not null references public.profiles (id) on delete cascade,
  requested_to        uuid not null references public.profiles (id) on delete cascade,
  reason              text check (reason is null or char_length(reason) <= 240),
  status              text not null default 'pending'
                        check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'superseded')),
  created_at          timestamptz not null default now(),
  responded_at        timestamptz,
  constraint chore_swap_requests_diff_turns check (from_assignment_id <> to_assignment_id),
  constraint chore_swap_requests_diff_users check (requested_by <> requested_to)
);

-- Prevent duplicate pending requests for the exact same pair of turns, while allowing one turn
-- to be offered simultaneously to multiple different roomies/turns.
create unique index if not exists chore_swap_requests_pending_pair_idx
  on public.chore_swap_requests (from_assignment_id, to_assignment_id)
  where status = 'pending';

create index if not exists chore_swap_requests_apt_status_idx
  on public.chore_swap_requests (apartment_id, status, created_at desc);

create index if not exists chore_swap_requests_to_pending_idx
  on public.chore_swap_requests (requested_to)
  where status = 'pending';

alter table public.chore_swap_requests enable row level security;

drop policy if exists chore_swap_requests_select on public.chore_swap_requests;
create policy chore_swap_requests_select on public.chore_swap_requests for select to authenticated
  using (public.is_member(apartment_id));

-- Writes go exclusively through the security-definer RPCs below so state transitions are atomic.
grant select on public.chore_swap_requests to authenticated;
revoke insert, update, delete on public.chore_swap_requests from authenticated;
revoke all on public.chore_swap_requests from anon;
grant all on public.chore_swap_requests to service_role;

do $$
begin
  alter publication supabase_realtime add table public.chore_swap_requests;
exception when duplicate_object then
  null;
end $$;

-- Request a swap of `p_from_assignment` against one or more pending turns `p_to_assignments`
-- (e.g. offering to two roomies at once). Sends a push notification to each invited roomie.
create or replace function public.request_swap(
  p_from_assignment uuid,
  p_to_assignments uuid[],
  p_reason text default null
)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_from public.chore_assignments%rowtype;
  v_to public.chore_assignments%rowtype;
  v_target_id uuid;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_req_id uuid;
  v_created uuid[] := '{}';
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_to_assignments is null or cardinality(p_to_assignments) = 0 then
    raise exception 'targets_required' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 240 then
    v_reason := left(v_reason, 240);
  end if;

  select * into v_from from public.chore_assignments where id = p_from_assignment;
  if not found or not public.is_member(v_from.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_from.status <> 'pending' then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;
  if v_from.assignee_id <> v_uid and not public.is_admin(v_from.apartment_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  foreach v_target_id in array p_to_assignments loop
    if v_target_id = v_from.id then
      continue;
    end if;
    select * into v_to from public.chore_assignments where id = v_target_id;
    if not found or v_to.apartment_id <> v_from.apartment_id or v_to.status <> 'pending' then
      continue;
    end if;
    if v_to.assignee_id = v_from.assignee_id then
      continue;
    end if;

    insert into public.chore_swap_requests (
      apartment_id, from_assignment_id, to_assignment_id, requested_by, requested_to, reason
    )
    values (
      v_from.apartment_id, v_from.id, v_to.id, v_from.assignee_id, v_to.assignee_id, v_reason
    )
    on conflict (from_assignment_id, to_assignment_id) where status = 'pending' do nothing
    returning id into v_req_id;

    if v_req_id is not null then
      v_created := array_append(v_created, v_req_id);
      perform public.call_notify(jsonb_build_object('job', 'swap_request', 'request_id', v_req_id));
    end if;
  end loop;

  return v_created;
end;
$$;

-- Respond to a pending swap request (accept or reject).
-- Locks the request and both turns in deterministic ID order so concurrent accepts are atomic:
-- whoever accepts first gets the swap, and all other pending requests for either turn become
-- 'superseded' immediately.
create or replace function public.respond_swap_request(p_request uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.chore_swap_requests%rowtype;
  v_from public.chore_assignments%rowtype;
  v_to public.chore_assignments%rowtype;
  v_id1 uuid;
  v_id2 uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_req from public.chore_swap_requests where id = p_request for update;
  if not found or not public.is_member(v_req.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_req.requested_to <> v_uid then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_req.status <> 'pending' then
    return 'already_resolved';
  end if;

  if not p_accept then
    update public.chore_swap_requests
      set status = 'rejected', responded_at = now()
      where id = v_req.id;
    return 'rejected';
  end if;

  -- Lock both turns in deterministic UUID order to prevent deadlocks under concurrent accepts.
  if v_req.from_assignment_id < v_req.to_assignment_id then
    v_id1 := v_req.from_assignment_id;
    v_id2 := v_req.to_assignment_id;
  else
    v_id1 := v_req.to_assignment_id;
    v_id2 := v_req.from_assignment_id;
  end if;
  perform 1 from public.chore_assignments where id in (v_id1, v_id2) order by id for update;

  select * into v_from from public.chore_assignments where id = v_req.from_assignment_id;
  select * into v_to from public.chore_assignments where id = v_req.to_assignment_id;

  if v_from.id is null or v_to.id is null
     or v_from.status <> 'pending' or v_to.status <> 'pending'
     or v_from.assignee_id <> v_req.requested_by or v_to.assignee_id <> v_req.requested_to then
    update public.chore_swap_requests
      set status = 'cancelled', responded_at = now()
      where id = v_req.id;
    return 'no_longer_valid';
  end if;

  -- Perform the swap atomically
  update public.chore_assignments
    set assignee_id = v_to.assignee_id, swapped_at = now(), offered_at = null, offered_by = null
    where id = v_from.id;
  update public.chore_assignments
    set assignee_id = v_from.assignee_id, swapped_at = now(), offered_at = null, offered_by = null
    where id = v_to.id;

  update public.chore_swap_requests
    set status = 'accepted', responded_at = now()
    where id = v_req.id;

  -- Supersede every other pending request touching either of these two turns
  update public.chore_swap_requests
    set status = 'superseded', responded_at = now()
    where id <> v_req.id
      and status = 'pending'
      and (
        from_assignment_id in (v_from.id, v_to.id)
        or to_assignment_id in (v_from.id, v_to.id)
      );

  perform public.call_notify(jsonb_build_object('job', 'swap_accepted', 'request_id', v_req.id));
  return 'accepted';
end;
$$;

create or replace function public.cancel_swap_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.chore_swap_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_req from public.chore_swap_requests where id = p_request for update;
  if not found or not public.is_member(v_req.apartment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_req.requested_by <> v_uid and not public.is_admin(v_req.apartment_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_req.status = 'pending' then
    update public.chore_swap_requests
      set status = 'cancelled', responded_at = now()
      where id = v_req.id;
  end if;
end;
$$;

revoke execute on function public.request_swap(uuid, uuid[], text) from public, anon;
revoke execute on function public.respond_swap_request(uuid, boolean) from public, anon;
revoke execute on function public.cancel_swap_request(uuid) from public, anon;
grant execute on function public.request_swap(uuid, uuid[], text) to authenticated;
grant execute on function public.respond_swap_request(uuid, boolean) to authenticated;
grant execute on function public.cancel_swap_request(uuid) to authenticated;
