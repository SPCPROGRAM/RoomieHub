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
