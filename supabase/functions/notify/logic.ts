// Pure logic for the "notify" Edge Function: no Deno/network APIs, so it is unit-tested with Vitest
// (tests/unit/notifyLogic.test.ts) and imported by index.ts at runtime.

export type Locale = 'es' | 'en';

export interface Message {
  title: string;
  body: string;
  url: string;
  tag: string;
  /** Notification buttons; each opens `url` with `&action=<action>` (the app does the rest). */
  actions?: { action: string; title: string }[];
}

export interface PendingItem {
  assignee_id: string;
  chore_title: string;
  due_date: string; // YYYY-MM-DD
}

export interface Recipient {
  user_id: string;
  locale: Locale;
}

/** Calendar date (YYYY-MM-DD) in a time zone, e.g. Colombia. */
export function localDate(now: Date, timeZone = 'America/Bogota'): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function listTitles(titles: string[], locale: Locale, max = 4): string {
  const unique = [...new Set(titles)];
  const shown = unique.slice(0, max);
  const rest = unique.length - shown.length;
  const more = rest > 0 ? (locale === 'en' ? ` and ${rest} more` : ` y ${rest} más`) : '';
  return shown.join(', ') + more;
}

/**
 * 07:00 digest: what each person has due today, plus anything still pending from the last
 * 6 days. People with nothing pending get NO notification (silence is the default).
 */
export function buildDailyDigest(items: PendingItem[], recipients: Recipient[], today: string): Map<string, Message> {
  const result = new Map<string, Message>();
  const from = addDays(today, -6);
  for (const r of recipients) {
    const mine = items.filter((i) => i.assignee_id === r.user_id && i.due_date <= today && i.due_date >= from);
    if (mine.length === 0) continue;
    const dueToday = mine.filter((i) => i.due_date === today).map((i) => i.chore_title);
    const overdue = mine.filter((i) => i.due_date < today).map((i) => i.chore_title);
    const es = r.locale !== 'en';
    const parts: string[] = [];
    if (dueToday.length) parts.push(listTitles(dueToday, r.locale));
    if (overdue.length) parts.push((es ? 'Atrasadas: ' : 'Overdue: ') + listTitles(overdue, r.locale, 3));
    result.set(r.user_id, {
      title: dueToday.length ? (es ? 'Hoy te toca' : 'Today you have') : es ? 'Tienes tareas atrasadas' : 'You have overdue chores',
      body: parts.join(' · '),
      url: '/chores',
      tag: `daily-${today}`,
    });
  }
  return result;
}

/** 20:00 reminder: only chores due TODAY that are still pending (there is still time to do them). */
export function buildDueReminder(items: PendingItem[], recipients: Recipient[], today: string): Map<string, Message> {
  const result = new Map<string, Message>();
  for (const r of recipients) {
    const mine = items.filter((i) => i.assignee_id === r.user_id && i.due_date === today).map((i) => i.chore_title);
    if (mine.length === 0) continue;
    const es = r.locale !== 'en';
    result.set(r.user_id, {
      title: es ? 'Aún pendiente' : 'Still pending',
      body: (es ? 'Antes de terminar el día: ' : 'Before the day ends: ') + listTitles(mine, r.locale),
      url: '/chores',
      tag: `due-${today}`,
    });
  }
  return result;
}

/** New damage report: everyone in the apartment except the person who reported it. */
export function buildDamageNotice(
  report: { id: string; title: string; reported_by: string; priority: string },
  reporterName: string,
  recipients: Recipient[],
): Map<string, Message> {
  const result = new Map<string, Message>();
  for (const r of recipients) {
    if (r.user_id === report.reported_by) continue;
    const es = r.locale !== 'en';
    const urgent = report.priority === 'urgent' || report.priority === 'high';
    result.set(r.user_id, {
      title: urgent ? (es ? 'Daño importante reportado' : 'Important damage reported') : es ? 'Nuevo reporte de daño' : 'New damage report',
      body: `${reporterName}: ${report.title}`,
      url: '/maintenance',
      tag: `damage-${report.id}`,
    });
  }
  return result;
}

/** A roomie reminds you of one of your turns. */
export function buildNudgeNotice(
  nudge: { id: string; chore_title: string; due_date: string },
  senderName: string,
  recipient: Recipient,
  today: string,
): Message {
  const es = recipient.locale !== 'en';
  const when =
    nudge.due_date < today ? (es ? 'atrasada' : 'overdue') : nudge.due_date === today ? (es ? 'vence hoy' : 'due today') : es ? 'vence pronto' : 'due soon';
  return {
    title: es ? `${senderName} te recuerda` : `${senderName} reminds you`,
    body: `${nudge.chore_title} (${when})`,
    url: '/chores',
    tag: `nudge-${nudge.id}`,
  };
}

/** "sáb 19" / "Sat 19" for a calendar date. */
export function shortDay(date: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-CO', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`))
    .replace('.', '')
    .replace(',', '');
}

/** You take over turns of a roomie who is away. One notice per person, listing the turns. */
export function buildCoverNotice(
  turns: { chore_title: string; due_date: string; absent_name: string }[],
  recipient: Recipient,
): Message | null {
  if (turns.length === 0) return null;
  const es = recipient.locale !== 'en';
  const names = [...new Set(turns.map((t) => t.absent_name))];
  const who = names.length === 1 ? names[0]! : es ? 'a otros roomies' : 'other roomies';
  const sorted = [...turns].sort((a, b) => a.due_date.localeCompare(b.due_date));
  return {
    title: es ? `Cubres a ${who}` : `You cover for ${who}`,
    body: listTitles(sorted.map((t) => `${t.chore_title} (${shortDay(t.due_date, recipient.locale)})`), recipient.locale),
    url: '/chores',
    tag: `cover-${sorted.map((t) => t.due_date).join('-').slice(0, 60)}`,
  };
}

export function testMessage(locale: Locale): Message {
  return locale === 'en'
    ? { title: 'Notifications are on', body: 'RoomieHub will notify you on this device.', url: '/settings', tag: 'test' }
    : { title: 'Notificaciones activadas', body: 'RoomieHub te avisará en este dispositivo.', url: '/settings', tag: 'test' };
}

/** Key stored in notification_deliveries so each notice is sent at most once per person. */
export function dedupeKey(job: 'daily' | 'due' | 'damage' | 'nudge' | 'cover' | 'adhoc' | 'adhoc-remind' | 'weekly', ref: string): string {
  return `${job}:${ref}`;
}

// ---------------------------------------------------------------- tasks with an exact time
// The "slot" job runs every 5 minutes. A task is announced when its time falls in the window that
// just ended, and gets one soft reminder 60 minutes later if still unconfirmed. The window is
// 6 minutes (a minute of overlap, so cron jitter never skips one); notification_deliveries
// (key adhoc:<id>:<scheduled_at>) makes the overlap harmless. Postponing changes scheduled_at,
// hence the key, so the task is announced again at its new time.

/**
 * The Sunday summary starts with the 0.7 release (2026-12-31): this function is deployed earlier,
 * and the 0.6 app has no switch to turn the summary off. Dates are YYYY-MM-DD in Bogotá.
 */
export const WEEKLY_FROM = '2026-12-31';
export const weeklyStarted = (today: string) => today >= WEEKLY_FROM;

export const SLOT_WINDOW_MIN = 6;
export const ADHOC_REMINDER_MIN = 60;

export interface AdhocSlotTask {
  id: string;
  title: string;
  assignee_id: string | null;
  created_by: string;
  scheduled_at: string;
  created_at: string;
  /** Active members of the apartment (who an available task goes to). */
  member_ids: string[];
}

export interface AdhocSend {
  kind: 'due' | 'reminder';
  task: AdhocSlotTask;
  user_ids: string[];
  key: string;
}

/** Which notices to send now. Pure: `tasks` are the planned tasks around now. */
export function planAdhocSlot(tasks: AdhocSlotTask[], now: Date, windowMin = SLOT_WINDOW_MIN): AdhocSend[] {
  const end = now.getTime();
  const start = end - windowMin * 60_000;
  const inWindow = (ms: number) => ms > start && ms <= end;
  const result: AdhocSend[] = [];
  for (const t of tasks) {
    const at = new Date(t.scheduled_at).getTime();
    const ref = `${t.id}:${new Date(t.scheduled_at).toISOString()}`;
    // available: everyone but whoever posted it; otherwise just the assignee
    const people = t.assignee_id ? [t.assignee_id] : t.member_ids.filter((id) => id !== t.created_by);
    if (inWindow(at)) {
      // you just marked it for "now" yourself: no need to tell you
      const selfNow = t.assignee_id === t.created_by && new Date(t.created_at).getTime() >= at - 2 * 60_000;
      if (!selfNow && people.length) result.push({ kind: 'due', task: t, user_ids: people, key: dedupeKey('adhoc', ref) });
    }
    if (inWindow(at + ADHOC_REMINDER_MIN * 60_000) && people.length) {
      result.push({ kind: 'reminder', task: t, user_ids: people, key: dedupeKey('adhoc-remind', ref) });
    }
  }
  return result;
}

export function buildAdhocNotice(send: Pick<AdhocSend, 'kind' | 'task'>, recipient: Recipient, timeZone = 'America/Bogota'): Message {
  const es = recipient.locale !== 'en';
  const time = new Intl.DateTimeFormat(es ? 'es-CO' : 'en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(send.task.scheduled_at));
  const available = send.task.assignee_id === null;
  const title =
    send.kind === 'reminder'
      ? es
        ? '¿Ya quedó?'
        : 'Done yet?'
      : available
        ? es
          ? 'Tarea disponible ahora'
          : 'Task available now'
        : es
          ? 'Es la hora'
          : "It's time";
  return {
    title,
    body: `${send.task.title} · ${time}`,
    url: `/?task=${send.task.id}`,
    tag: `adhoc-${send.task.id}`,
    actions: [
      { action: 'done', title: es ? 'Hecho' : 'Done' },
      { action: 'snooze', title: es ? 'Posponer 30 min' : 'Snooze 30 min' },
    ],
  };
}

// ---------------------------------------------------------------- Sunday summary
/** Monday of the week of a calendar date. */
export function mondayOf(date: string): string {
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}

export interface WeekTurn {
  apartment_id: string;
  assignee_id: string;
  status: string; // pending | done (skipped ones are left out by the caller)
  completed_by: string | null;
}

/**
 * Sunday 18:00: "your week" per person — your turns, the household's and who covered yours.
 * Households with no turns this week get nothing (silence is the default).
 */
export function buildWeeklySummaries(
  turns: WeekTurn[],
  members: { apartment_id: string; user_id: string }[],
  recipients: Recipient[],
  names: Map<string, string>,
): Map<string, Message> {
  const result = new Map<string, Message>();
  for (const r of recipients) {
    const apts = new Set(members.filter((m) => m.user_id === r.user_id).map((m) => m.apartment_id));
    const house = turns.filter((t) => apts.has(t.apartment_id));
    if (house.length === 0) continue;
    const mine = house.filter((t) => t.assignee_id === r.user_id);
    const myDone = mine.filter((t) => t.status === 'done').length;
    const houseDone = house.filter((t) => t.status === 'done').length;
    const helpers = new Map<string, number>();
    for (const t of mine) if (t.status === 'done' && t.completed_by && t.completed_by !== r.user_id) helpers.set(t.completed_by, (helpers.get(t.completed_by) ?? 0) + 1);
    const es = r.locale !== 'en';
    const helped = [...helpers].map(([id, n]) => `${(names.get(id) ?? 'RoomieHub').replace(/\s*\(.*\)$/, '')} (${n})`).join(', ');
    const parts = [
      mine.length
        ? es
          ? `Hiciste ${myDone} de ${mine.length} turnos · la casa ${houseDone}/${house.length}.`
          : `You did ${myDone} of ${mine.length} turns · the house ${houseDone}/${house.length}.`
        : es
          ? `La casa hizo ${houseDone} de ${house.length} turnos.`
          : `The house did ${houseDone} of ${house.length} turns.`,
    ];
    if (helped) parts.push(es ? `Te ayudaron: ${helped}.` : `Helped you: ${helped}.`);
    result.set(r.user_id, { title: es ? 'Tu semana en casa' : 'Your week at home', body: parts.join(' '), url: '/stats', tag: 'weekly' });
  }
  return result;
}

// ---------------------------------------------------------------- Swap requests (v0.8)
export interface SwapNoticeInfo {
  id: string;
  sender_name: string;
  from_chore: string;
  from_date: string;
  to_chore: string;
  to_date: string;
  reason?: string | null;
}

export function buildSwapRequestNotice(info: SwapNoticeInfo, recipient: Recipient): Message {
  const es = recipient.locale !== 'en';
  const sender = info.sender_name.replace(/\s*\(.*\)$/, '');
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(es ? 'es-CO' : 'en-US', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  const base = es
    ? `${info.from_chore} (${fmt(info.from_date)}) ↔ ${info.to_chore} (${fmt(info.to_date)})`
    : `${info.from_chore} (${fmt(info.from_date)}) ↔ ${info.to_chore} (${fmt(info.to_date)})`;
  const reasonPart = info.reason?.trim() ? ` · «${info.reason.trim()}»` : '';
  return {
    title: es ? `${sender} te pidió cambiar turno` : `${sender} requested a turn swap`,
    body: `${base}${reasonPart}`,
    url: '/',
    tag: `swap-req-${info.id}`,
  };
}

export function buildSwapAcceptedNotice(info: SwapNoticeInfo, recipient: Recipient): Message {
  const es = recipient.locale !== 'en';
  const acceptor = info.sender_name.replace(/\s*\(.*\)$/, '');
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(es ? 'es-CO' : 'en-US', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  return {
    title: es ? `${acceptor} aceptó el cambio` : `${acceptor} accepted the swap`,
    body: es
      ? `Ahora te toca ${info.to_chore} (${fmt(info.to_date)}).`
      : `You now have ${info.to_chore} (${fmt(info.to_date)}).`,
    url: '/chores',
    tag: `swap-acc-${info.id}`,
  };
}
