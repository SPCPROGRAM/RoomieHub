// Supabase Edge Function "notify" (Deno). Sends Web Push notifications.
//   POST {"job":"daily"}                 — 07:00 Bogotá, called by pg_cron   (header x-cron-secret)
//   POST {"job":"due"}                   — 20:00 Bogotá, called by pg_cron   (header x-cron-secret)
//   POST {"job":"damage","report_id":…}  — on new damage report, DB trigger (header x-cron-secret)
//   POST {"job":"nudge","nudge_id":…}   — a roomie reminds you of a turn, nudge_assignment() (x-cron-secret)
//   POST {"job":"cover","assignment_ids":[…]} — you cover someone away, notify_cover() (x-cron-secret)
//   POST {"job":"slot"}                  — every 5 min, tasks with an exact time (pg_cron, x-cron-secret)
//   POST {"job":"weekly"}                — Sundays 18:00 Bogotá, "your week" summary (pg_cron, x-cron-secret)
//   POST {"job":"test"}                  — from the app, signed-in user      (Authorization: Bearer <user JWT>)
// Secrets (supabase secrets set): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, CRON_SECRET.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import {
  ADHOC_REMINDER_MIN,
  addDays,
  buildAdhocNotice,
  buildDailyDigest,
  buildCoverNotice,
  buildDamageNotice,
  buildDueReminder,
  buildNudgeNotice,
  buildSwapAcceptedNotice,
  buildSwapRequestNotice,
  buildWeeklySummaries,
  mondayOf,
  dedupeKey,
  localDate,
  planAdhocSlot,
  SLOT_WINDOW_MIN,
  testMessage,
  WEEKLY_FROM,
  weeklyStarted,
  type AdhocSlotTask,
  type Locale,
  type Message,
  type PendingItem,
  type Recipient,
} from './logic.ts';

const env = (name: string) => {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing env ${name}`);
  return v;
};

const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Flag = 'notify_daily' | 'notify_due' | 'notify_damage' | 'notify_nudge' | 'notify_cover' | 'notify_adhoc' | 'notify_weekly';
type ProfileRow = { id: string; locale: Locale; display_name: string } & Partial<Record<Flag, boolean>>;

/** Send one message to every device of a user; drop subscriptions the push service says are gone. */
async function sendToUser(userId: string, message: Message): Promise<number> {
  const { data: subs, error: subsError } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId);
  if (subsError) throw subsError; // never report "0 sent" when the real problem is the database
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(message), {
        TTL: 6 * 3600,
        // a task at an exact time should arrive on time even on a dozing phone
        urgency: message.actions?.length ? 'high' : 'normal',
      });
      sent++;
      await admin.from('push_subscriptions').update({ last_success_at: new Date().toISOString() }).eq('id', s.id);
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await admin.from('push_subscriptions').delete().eq('id', s.id);
      else console.error('push failed', status, (e as Error).message);
    }
  }
  return sent;
}

/** Send each message at most once per (user, key): the delivery log makes cron re-runs harmless. */
async function deliver(messages: Map<string, Message>, keyFor: (userId: string) => string) {
  let users = 0;
  for (const [userId, message] of messages) {
    // no device yet: don't mark it as delivered, so a phone enabled later today still gets it
    const { count, error: countError } = await admin.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if (countError) throw countError;
    if (!count) continue;
    const { data, error } = await admin
      .from('notification_deliveries')
      .upsert({ user_id: userId, dedupe_key: keyFor(userId) }, { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true })
      .select('user_id');
    if (error) throw error;
    if (!data?.length) continue; // already sent
    if ((await sendToUser(userId, message)) > 0) users++;
  }
  return users;
}

/** Pending chore turns between two dates for active chores, with active assignees. */
async function pendingItems(from: string, to: string): Promise<PendingItem[]> {
  const { data, error } = await admin
    .from('chore_assignments')
    .select('assignee_id, due_date, apartment_id, chore:chores!inner(title, archived_at, active)')
    .eq('status', 'pending')
    .gte('due_date', from)
    .lte('due_date', to);
  if (error) throw error;
  type Row = { assignee_id: string; due_date: string; chore: { title: string; archived_at: string | null; active: boolean } };
  return ((data ?? []) as unknown as Row[])
    .filter((r) => r.chore.archived_at === null && r.chore.active)
    .map((r) => ({ assignee_id: r.assignee_id, due_date: r.due_date, chore_title: r.chore.title }));
}

async function recipients(userIds: string[], flag: Flag): Promise<Recipient[]> {
  if (userIds.length === 0) return [];
  const { data, error } = await admin.from('profiles').select('id, locale, ' + flag).in('id', userIds);
  if (error) throw error;
  return ((data ?? []) as unknown as ProfileRow[]).filter((p) => p[flag] !== false).map((p) => ({ user_id: p.id, locale: p.locale === 'en' ? 'en' : 'es' }));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  let body: { job?: string; report_id?: string; nudge_id?: string; request_id?: string; assignment_ids?: string[] };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_json' }, 400);
  }

  try {
    // --- signed-in user asks for a test notification
    if (body.job === 'test') {
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user) return json({ error: 'unauthorized' }, 401);
      const { data: profile } = await admin.from('profiles').select('locale').eq('id', data.user.id).maybeSingle();
      const sent = await sendToUser(data.user.id, testMessage(profile?.locale === 'en' ? 'en' : 'es'));
      return json({ sent });
    }

    // --- everything else is internal (cron / DB trigger)
    if (req.headers.get('x-cron-secret') !== env('CRON_SECRET')) return json({ error: 'unauthorized' }, 401);

    const today = localDate(new Date());

    if (body.job === 'daily' || body.job === 'due') {
      const items = await pendingItems(body.job === 'daily' ? addDays(today, -6) : today, today);
      const people = [...new Set(items.map((i) => i.assignee_id))];
      if (body.job === 'daily') {
        const messages = buildDailyDigest(items, await recipients(people, 'notify_daily'), today);
        return json({ job: 'daily', users: await deliver(messages, () => dedupeKey('daily', today)) });
      }
      const messages = buildDueReminder(items, await recipients(people, 'notify_due'), today);
      return json({ job: 'due', users: await deliver(messages, () => dedupeKey('due', today)) });
    }

    if (body.job === 'damage' && body.report_id) {
      const { data: report } = await admin.from('maintenance_reports').select('id, title, reported_by, priority, apartment_id').eq('id', body.report_id).maybeSingle();
      if (!report) return json({ error: 'not_found' }, 404);
      const { data: members } = await admin.from('apartment_members').select('user_id').eq('apartment_id', report.apartment_id).is('left_at', null);
      const { data: reporter } = await admin.from('profiles').select('display_name').eq('id', report.reported_by).maybeSingle();
      const people = (members ?? []).map((m: { user_id: string }) => m.user_id);
      const messages = buildDamageNotice(report, reporter?.display_name ?? 'RoomieHub', await recipients(people, 'notify_damage'));
      return json({ job: 'damage', users: await deliver(messages, () => dedupeKey('damage', report.id)) });
    }

    if (body.job === 'nudge' && body.nudge_id) {
      const { data: nudge } = await admin
        .from('chore_nudges')
        .select('id, sent_by, sent_to, assignment:chore_assignments!inner(status, due_date, chore:chores!inner(title))')
        .eq('id', body.nudge_id)
        .maybeSingle();
      if (!nudge) return json({ error: 'not_found' }, 404);
      type NudgeRow = { id: string; sent_by: string | null; sent_to: string; assignment: { status: string; due_date: string; chore: { title: string } } };
      const n = nudge as unknown as NudgeRow;
      if (n.assignment.status !== 'pending') return json({ job: 'nudge', users: 0 });
      const [recipient] = await recipients([n.sent_to], 'notify_nudge');
      if (!recipient) return json({ job: 'nudge', users: 0 });
      const { data: sender } = await admin.from('profiles').select('display_name').eq('id', n.sent_by ?? '').maybeSingle();
      const message = buildNudgeNotice({ id: n.id, chore_title: n.assignment.chore.title, due_date: n.assignment.due_date }, sender?.display_name ?? 'RoomieHub', recipient, today);
      return json({ job: 'nudge', users: await deliver(new Map([[n.sent_to, message]]), () => dedupeKey('nudge', n.id)) });
    }

    if ((body.job === 'swap_request' || body.job === 'swap_accepted') && body.request_id) {
      const { data: reqRow } = await admin
        .from('chore_swap_requests')
        .select(
          'id, status, reason, requested_by, requested_to, from_turn:chore_assignments!chore_swap_requests_from_assignment_id_fkey(due_date, chore:chores!inner(title)), to_turn:chore_assignments!chore_swap_requests_to_assignment_id_fkey(due_date, chore:chores!inner(title))',
        )
        .eq('id', body.request_id)
        .maybeSingle();
      if (!reqRow) return json({ error: 'not_found' }, 404);
      type SwapRow = {
        id: string;
        status: string;
        reason: string | null;
        requested_by: string;
        requested_to: string;
        from_turn: { due_date: string; chore: { title: string } };
        to_turn: { due_date: string; chore: { title: string } };
      };
      const s = reqRow as unknown as SwapRow;
      if (body.job === 'swap_request') {
        if (s.status !== 'pending') return json({ job: 'swap_request', users: 0 });
        const [recipient] = await recipients([s.requested_to], 'notify_nudge');
        if (!recipient) return json({ job: 'swap_request', users: 0 });
        const { data: sender } = await admin.from('profiles').select('display_name').eq('id', s.requested_by).maybeSingle();
        const message = buildSwapRequestNotice(
          {
            id: s.id,
            sender_name: sender?.display_name ?? 'RoomieHub',
            from_chore: s.from_turn.chore.title,
            from_date: s.from_turn.due_date,
            to_chore: s.to_turn.chore.title,
            to_date: s.to_turn.due_date,
            reason: s.reason,
          },
          recipient,
        );
        return json({ job: 'swap_request', users: await deliver(new Map([[s.requested_to, message]]), () => dedupeKey('swap-req', s.id)) });
      }
      if (s.status !== 'accepted') return json({ job: 'swap_accepted', users: 0 });
      const [recipient] = await recipients([s.requested_by], 'notify_nudge');
      if (!recipient) return json({ job: 'swap_accepted', users: 0 });
      const { data: acceptor } = await admin.from('profiles').select('display_name').eq('id', s.requested_to).maybeSingle();
      const message = buildSwapAcceptedNotice(
        {
          id: s.id,
          sender_name: acceptor?.display_name ?? 'RoomieHub',
          from_chore: s.from_turn.chore.title,
          from_date: s.from_turn.due_date,
          to_chore: s.to_turn.chore.title,
          to_date: s.to_turn.due_date,
        },
        recipient,
      );
      return json({ job: 'swap_accepted', users: await deliver(new Map([[s.requested_by, message]]), () => dedupeKey('swap-acc', s.id)) });
    }

    if (body.job === 'cover' && Array.isArray(body.assignment_ids) && body.assignment_ids.length) {
      const { data: rows, error } = await admin
        .from('chore_assignments')
        .select('id, assignee_id, original_assignee_id, due_date, status, swapped_at, chore:chores!inner(title, archived_at)')
        .in('id', body.assignment_ids.slice(0, 100));
      if (error) throw error;
      type CoverRow = { id: string; assignee_id: string; original_assignee_id: string; due_date: string; status: string; swapped_at: string | null; chore: { title: string; archived_at: string | null } };
      const covers = ((rows ?? []) as unknown as CoverRow[]).filter(
        (r) => r.status === 'pending' && r.swapped_at === null && r.assignee_id !== r.original_assignee_id && r.chore.archived_at === null && r.due_date >= today,
      );
      const people = [...new Set(covers.map((c) => c.assignee_id))];
      const absentIds = [...new Set(covers.map((c) => c.original_assignee_id))];
      const { data: absentProfiles } = absentIds.length ? await admin.from('profiles').select('id, display_name').in('id', absentIds) : { data: [] };
      const nameOf = new Map(((absentProfiles ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
      let users = 0;
      for (const r of await recipients(people, 'notify_cover')) {
        // no device yet: nothing is marked as sent
        const { count, error: countError } = await admin.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', r.user_id);
        if (countError) throw countError;
        if (!count) continue;
        const mine = covers.filter((c) => c.assignee_id === r.user_id);
        // each covered turn is announced once per person, however often the app asks
        const { data: fresh, error: logError } = await admin
          .from('notification_deliveries')
          .upsert(mine.map((c) => ({ user_id: r.user_id, dedupe_key: dedupeKey('cover', c.id) })), { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true })
          .select('dedupe_key');
        if (logError) throw logError;
        const freshKeys = new Set((fresh ?? []).map((f: { dedupe_key: string }) => f.dedupe_key));
        const message = buildCoverNotice(
          mine.filter((c) => freshKeys.has(dedupeKey('cover', c.id))).map((c) => ({ chore_title: c.chore.title, due_date: c.due_date, absent_name: nameOf.get(c.original_assignee_id) ?? 'RoomieHub' })),
          r,
        );
        if (message && (await sendToUser(r.user_id, message)) > 0) users++;
      }
      return json({ job: 'cover', users });
    }

    if (body.job === 'slot') {
      const now = new Date();
      const from = new Date(now.getTime() - (SLOT_WINDOW_MIN + ADHOC_REMINDER_MIN) * 60_000).toISOString();
      const { data: rows, error } = await admin
        .from('adhoc_tasks')
        .select('id, title, assignee_id, created_by, scheduled_at, created_at, apartment_id, apartment:apartments!inner(timezone)')
        .eq('status', 'planned')
        .gt('scheduled_at', from)
        .lte('scheduled_at', now.toISOString())
        .limit(500);
      if (error) throw error;
      type SlotRow = Omit<AdhocSlotTask, 'member_ids'> & { apartment_id: string; apartment: { timezone: string | null } };
      const list = (rows ?? []) as unknown as SlotRow[];
      const aptIds = [...new Set(list.map((r) => r.apartment_id))];
      const { data: members, error: membersError } = aptIds.length
        ? await admin.from('apartment_members').select('apartment_id, user_id').in('apartment_id', aptIds).is('left_at', null)
        : { data: [], error: null };
      if (membersError) throw membersError;
      const membersOf = (apt: string) => ((members ?? []) as { apartment_id: string; user_id: string }[]).filter((m) => m.apartment_id === apt).map((m) => m.user_id);
      const tzOf = new Map(list.map((r) => [r.id, r.apartment.timezone ?? 'America/Bogota']));
      const tasks: AdhocSlotTask[] = list.map((r) => ({ ...r, member_ids: membersOf(r.apartment_id) }));
      let users = 0;
      for (const send of planAdhocSlot(tasks, now)) {
        for (const r of await recipients(send.user_ids, 'notify_adhoc')) {
          const message = buildAdhocNotice(send, r, tzOf.get(send.task.id));
          users += await deliver(new Map([[r.user_id, message]]), () => send.key);
        }
      }
      return json({ job: 'slot', users });
    }

    if (body.job === 'weekly') {
      if (!weeklyStarted(today)) return json({ job: 'weekly', users: 0, from: WEEKLY_FROM });
      const week = mondayOf(today);
      const { data: rows, error } = await admin
        .from('chore_assignments')
        .select('id, apartment_id, assignee_id, status, chore:chores!inner(archived_at)')
        .eq('week_start', week)
        .in('status', ['pending', 'done'])
        .limit(5000);
      if (error) throw error;
      type WeekRow = { id: string; apartment_id: string; assignee_id: string; status: string; chore: { archived_at: string | null } };
      const list = ((rows ?? []) as unknown as WeekRow[]).filter((r) => r.chore.archived_at === null);
      const ids = list.map((r) => r.id);
      const { data: done, error: doneError } = ids.length
        ? await admin.from('chore_completions').select('assignment_id, completed_by').in('assignment_id', ids)
        : { data: [], error: null };
      if (doneError) throw doneError;
      const doneBy = new Map(((done ?? []) as { assignment_id: string; completed_by: string }[]).map((c) => [c.assignment_id, c.completed_by]));
      const aptIds = [...new Set(list.map((r) => r.apartment_id))];
      const { data: members, error: membersError } = aptIds.length
        ? await admin.from('apartment_members').select('apartment_id, user_id').in('apartment_id', aptIds).is('left_at', null)
        : { data: [], error: null };
      if (membersError) throw membersError;
      const memberRows = (members ?? []) as { apartment_id: string; user_id: string }[];
      const people = [...new Set(memberRows.map((m) => m.user_id))];
      const { data: profiles } = people.length ? await admin.from('profiles').select('id, display_name').in('id', people) : { data: [] };
      const names = new Map(((profiles ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
      const messages = buildWeeklySummaries(
        list.map((r) => ({ apartment_id: r.apartment_id, assignee_id: r.assignee_id, status: r.status, completed_by: doneBy.get(r.id) ?? null })),
        memberRows,
        await recipients(people, 'notify_weekly'),
        names,
      );
      return json({ job: 'weekly', users: await deliver(messages, () => dedupeKey('weekly', week)) });
    }

    return json({ error: 'unknown_job' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'internal' }, 500);
  }
});

