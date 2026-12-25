import { addDays, dateInZone, DEFAULT_TIMEZONE, startOfWeek, zonedTimeToISO } from './dates';
import type { AdhocTask, Chore, ChoreAssignment, ISODate, UUID } from './types';

// Tasks marked for an exact time ("Marcar tarea"). Pure functions: the UI, both repositories and
// the tests share them. Times are instants (ISO strings); "today" is the apartment's time zone.

/** After this long without confirmation a planned task gets one soft reminder, then shows as unconfirmed. */
export const REMINDER_AFTER_MIN = 60;
export const SNOOZE_MIN = 30;
export const DEFAULT_DURATION_MIN = 30;
/** "Hoy 6:00 p. m." shortcut. */
export const EVENING_TIME = '18:00';

const MIN = 60_000;

export type AdhocDisplay = 'planned' | 'due' | 'unconfirmed' | 'in_progress' | 'done' | 'cancelled' | 'not_done';

/** What to show for a task right now: a planned task becomes "due" at its time and "unconfirmed" an hour later. */
export function displayStatus(task: Pick<AdhocTask, 'status' | 'scheduled_at'>, now: Date = new Date()): AdhocDisplay {
  if (task.status !== 'planned') return task.status;
  const late = now.getTime() - new Date(task.scheduled_at).getTime();
  if (late < 0) return 'planned';
  return late < REMINDER_AFTER_MIN * MIN ? 'due' : 'unconfirmed';
}

export const isOpen = (t: Pick<AdhocTask, 'status'>) => t.status === 'planned' || t.status === 'in_progress';

/** Start of the current minute, as an ISO string. */
function minuteISO(ms: number): string {
  return new Date(Math.floor(ms / MIN) * MIN).toISOString();
}

export interface QuickTimes {
  now: string;
  in30: string;
  /** Today 18:00 in the apartment, or tomorrow when that is already (nearly) past. */
  evening: string;
  eveningIsTomorrow: boolean;
}

export function quickTimes(now: Date = new Date(), timeZone = DEFAULT_TIMEZONE): QuickTimes {
  const today = dateInZone(now, timeZone);
  let evening = zonedTimeToISO(today, EVENING_TIME, timeZone);
  const eveningIsTomorrow = new Date(evening).getTime() < now.getTime() + 5 * MIN;
  if (eveningIsTomorrow) evening = zonedTimeToISO(addDays(today, 1), EVENING_TIME, timeZone);
  return { now: minuteISO(now.getTime()), in30: minuteISO(now.getTime() + SNOOZE_MIN * MIN), evening, eveningIsTomorrow };
}

const byTime = (a: AdhocTask, b: AdhocTask) => a.scheduled_at.localeCompare(b.scheduled_at);

/** Tasks on a calendar day (apartment time), cancelled ones left out, earliest first. */
export function tasksOn(tasks: readonly AdhocTask[], day: ISODate, timeZone = DEFAULT_TIMEZONE): AdhocTask[] {
  return tasks.filter((t) => t.status !== 'cancelled' && dateInZone(t.scheduled_at, timeZone) === day).sort(byTime);
}

/** "Mis tareas de hoy": mine plus available ones (anyone can take them), still open or done today. */
export function myTasksToday(tasks: readonly AdhocTask[], userId: UUID, now: Date = new Date(), timeZone = DEFAULT_TIMEZONE): AdhocTask[] {
  const today = dateInZone(now, timeZone);
  return tasksOn(tasks, today, timeZone).filter((t) => t.assignee_id === userId || t.assignee_id === null);
}

/** Open tasks of earlier days that were never confirmed (shown so they can be closed). */
export function overdueTasks(tasks: readonly AdhocTask[], userId: UUID, now: Date = new Date(), timeZone = DEFAULT_TIMEZONE): AdhocTask[] {
  const today = dateInZone(now, timeZone);
  return tasks
    .filter((t) => isOpen(t) && (t.assignee_id === userId || t.assignee_id === null) && dateInZone(t.scheduled_at, timeZone) < today)
    .sort(byTime);
}

/** The next thing I have to do: the earliest open task of mine that is not long past. */
export function nextTask(tasks: readonly AdhocTask[], userId: UUID, now: Date = new Date()): AdhocTask | null {
  const from = now.getTime() - REMINDER_AFTER_MIN * MIN;
  return tasks.filter((t) => isOpen(t) && t.assignee_id === userId && new Date(t.scheduled_at).getTime() >= from).sort(byTime)[0] ?? null;
}

/** Open tasks of the same person whose time overlaps (default duration 30 min). */
export function conflictsWith(
  candidate: { id?: UUID; assignee_id: UUID | null; scheduled_at: string; duration_min?: number | null },
  tasks: readonly AdhocTask[],
): AdhocTask[] {
  if (!candidate.assignee_id) return [];
  const start = new Date(candidate.scheduled_at).getTime();
  const end = start + (candidate.duration_min ?? DEFAULT_DURATION_MIN) * MIN;
  return tasks.filter((t) => {
    if (t.id === candidate.id || t.assignee_id !== candidate.assignee_id || !isOpen(t)) return false;
    const s = new Date(t.scheduled_at).getTime();
    const e = s + (t.duration_min ?? DEFAULT_DURATION_MIN) * MIN;
    return s < end && start < e;
  });
}

export const normalizeTitle = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Existing chores that match what is being typed (autocomplete), at most `max`. */
export function choreSuggestions(chores: readonly Chore[], query: string, max = 5): Chore[] {
  const q = normalizeTitle(query);
  if (q.length < 2) return [];
  return chores
    .filter((c) => c.archived_at === null && c.active && normalizeTitle(c.title).includes(q))
    .sort((a, b) => Number(!normalizeTitle(b.title).startsWith(q)) - Number(!normalizeTitle(a.title).startsWith(q)) || a.title.localeCompare(b.title))
    .slice(0, max);
}

/**
 * A pending rotation turn this task could close ("¿Es tu turno de …?"): same chore (or same title),
 * due this week or overdue from it, not already linked to another open task. Prefers the person's
 * own turn, then the earliest.
 */
export function suggestLink(
  input: { chore_id: UUID | null; title: string; assignee_id: UUID | null; scheduled_at: string },
  assignments: readonly ChoreAssignment[],
  chores: readonly Chore[],
  tasks: readonly AdhocTask[],
  timeZone = DEFAULT_TIMEZONE,
): ChoreAssignment | null {
  const title = normalizeTitle(input.title);
  const choreIds = new Set(
    input.chore_id ? [input.chore_id] : chores.filter((c) => c.archived_at === null && title.length > 1 && normalizeTitle(c.title) === title).map((c) => c.id),
  );
  if (choreIds.size === 0) return null;
  const day = dateInZone(input.scheduled_at, timeZone);
  const weekEnd = addDays(startOfWeek(day), 6);
  const taken = new Set(tasks.filter((t) => isOpen(t) && t.linked_assignment_id).map((t) => t.linked_assignment_id));
  const candidates = assignments.filter((a) => a.status === 'pending' && choreIds.has(a.chore_id) && a.due_date <= weekEnd && a.due_date >= startOfWeek(day) && !taken.has(a.id));
  candidates.sort((a, b) => Number(b.assignee_id === input.assignee_id) - Number(a.assignee_id === input.assignee_id) || a.due_date.localeCompare(b.due_date));
  return candidates[0] ?? null;
}

/** Done for someone else's turn: counts as a favor (they owe one). */
export function isFavor(task: Pick<AdhocTask, 'status' | 'done_by' | 'linked_assignment_id'>, assignments: readonly ChoreAssignment[]): boolean {
  if (task.status !== 'done' || !task.linked_assignment_id || !task.done_by) return false;
  const turn = assignments.find((a) => a.id === task.linked_assignment_id);
  return Boolean(turn && turn.assignee_id !== task.done_by);
}

/** New time after "Posponer 30 min": from now if the task is already due, else from its time. */
export function snoozedTime(task: Pick<AdhocTask, 'scheduled_at'>, now: Date = new Date(), minutes = SNOOZE_MIN): string {
  const base = Math.max(now.getTime(), new Date(task.scheduled_at).getTime());
  return minuteISO(base + minutes * MIN);
}

/** Done tasks per person in a date range (apartment time) — for stats. */
export function doneCountByMember(tasks: readonly AdhocTask[], from: ISODate, to: ISODate, timeZone = DEFAULT_TIMEZONE): Map<UUID, number> {
  const result = new Map<UUID, number>();
  for (const t of tasks) {
    if (t.status !== 'done' || !t.done_by || !t.done_at) continue;
    const d = dateInZone(t.done_at, timeZone);
    if (d < from || d > to) continue;
    result.set(t.done_by, (result.get(t.done_by) ?? 0) + 1);
  }
  return result;
}
