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
