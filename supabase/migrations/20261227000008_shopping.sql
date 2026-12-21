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
