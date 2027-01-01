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
