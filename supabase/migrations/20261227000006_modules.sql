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
