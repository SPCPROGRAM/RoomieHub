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
