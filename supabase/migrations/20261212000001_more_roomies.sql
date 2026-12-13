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
