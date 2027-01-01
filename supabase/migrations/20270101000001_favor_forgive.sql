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
