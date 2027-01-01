import { addDays, startOfWeek, todayISO } from '@/domain/dates';
import { planAbsenceReassignments, planCompensation, type AbsenceRange } from '@/domain/absences';
import { choreMemberOrder, generateWeekAssignments } from '@/domain/rotation';
import type { Chore, ChoreAssignment, MemberAbsence } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import type { Repository } from '@/services/repository';
import { celebrate, haptic } from '@/lib/haptics';

/** Active members in rotation order (people who left are never assigned). */
export function activeOrder(h: Household) {
  const active = new Set(h.activeMembers.map((m) => m.user_id));
  return h.snap.rotation.member_order.filter((id) => active.has(id));
}

/**
 * After a chore is created or its schedule changes: drop its PENDING turns from this week on and
 * generate this week again with the new rules. Completed turns and past weeks are never touched.
 */
export async function regenerateFromThisWeek(repo: Repository, h: Household, chore: Chore, opts: { dropPending: boolean }) {
  if (chore.frequency === 'once') return scheduleOneOff(repo, h, chore, opts);
  const week = startOfWeek(todayISO(new Date(), h.tz));
  if (opts.dropPending) await repo.deletePendingAssignments(h.snap.apartment.id, week, { choreId: chore.id, onwards: true });
  if (!h.snap.rotation.auto_generate) return;
  const kept = h.snap.assignments.filter((a) => a.chore_id === chore.id && !(a.week_start >= week && a.status === 'pending'));
  const rows = generateWeekAssignments({
    absences: h.snap.absences,
    apartmentId: h.snap.apartment.id,
    weekStart: week,
    chores: [chore],
    rotation: { ...h.snap.rotation, member_order: activeOrder(h) },
    existing: opts.dropPending ? kept : h.snap.assignments,
  });
  await repo.insertAssignments(rows);
}

/** Monday far in the past: "every week" when clearing the pending turn of a one-off task. */
const ANY_WEEK = '2000-01-03';

/**
 * A one-off task has exactly one turn, in the week of its date. It is created right away (also for
 * future weeks and even with automatic generation off) so it shows up in the week, home and calendar.
 */
async function scheduleOneOff(repo: Repository, h: Household, chore: Chore, opts: { dropPending: boolean }) {
  if (!chore.due_on) return;
  if (opts.dropPending) await repo.deletePendingAssignments(h.snap.apartment.id, ANY_WEEK, { choreId: chore.id, onwards: true });
  const kept = h.snap.assignments.filter((a) => a.chore_id === chore.id && !(opts.dropPending && a.status === 'pending'));
  const rows = generateWeekAssignments({
    absences: h.snap.absences,
    apartmentId: h.snap.apartment.id,
    weekStart: startOfWeek(chore.due_on),
    chores: [chore],
    rotation: { ...h.snap.rotation, member_order: activeOrder(h) },
    existing: kept,
  });
  await repo.insertAssignments(rows);
}

/**
 * Turns listed in a week: that week's turns, plus (in the current week) one-off tasks from earlier
 * weeks that are still pending, so an overdue errand never drops out of sight.
 */
export function turnsForWeek(
  assignments: readonly ChoreAssignment[],
  week: string,
  choreById: ReadonlyMap<string, Pick<Chore, 'archived_at' | 'frequency'>>,
  today: string = todayISO(),
): ChoreAssignment[] {
  const current = startOfWeek(today);
  return assignments.filter((a) => {
    if (!isLiveTurn(a, choreById)) return false;
    if (a.week_start === week) return true;
    return week === current && a.week_start < week && a.status === 'pending' && choreById.get(a.chore_id)?.frequency === 'once';
  });
}

/** One-off tasks worth listing: not done yet, or done in the last week. */
export function visibleOneOff(chore: Chore, assignments: readonly ChoreAssignment[], today: string = todayISO()): boolean {
  const turn = assignments.find((a) => a.chore_id === chore.id);
  if (!turn || turn.status !== 'done') return true;
  return (turn.completed_at ?? '').slice(0, 10) >= addDays(today, -7);
}

/**
 * Delete a chore. Never completed (e.g. created by mistake) → removed completely, with all its turns.
 * Has completed turns → archived: it disappears from the week, its pending/skipped turns from this
 * week on are removed, and what was done stays in the history and statistics.
 */
export async function archiveChore(repo: Repository, h: Household, chore: Chore): Promise<'deleted' | 'archived'> {
  const hasHistory = h.snap.assignments.some((a) => a.chore_id === chore.id && a.status === 'done');
  if (!hasHistory) {
    await repo.deleteChore(chore.id);
    return 'deleted';
  }
  await repo.updateChore(chore.id, { archived_at: new Date().toISOString(), active: false });
  await repo.deletePendingAssignments(h.snap.apartment.id, startOfWeek(todayISO(new Date(), h.tz)), { choreId: chore.id, onwards: true, includeSkipped: true });
  return 'archived';
}

/** Turns worth showing in the week, home and calendar: never those of deleted (archived) chores. */
export function isLiveTurn(a: { chore_id: string }, choreById: ReadonlyMap<string, Pick<Chore, 'archived_at'>>): boolean {
  const c = choreById.get(a.chore_id);
  return c !== undefined && c.archived_at === null;
}

/**
 * Mark a turn done (or undo it) with feedback: a short vibration, and confetti plus a special
 * message when it was your last pending chore of the week.
 */
export async function toggleAssignment(h: Household, a: ChoreAssignment, t: (key: string) => string, completedBy?: string) {
  const done = a.status === 'done';
  const week = startOfWeek(todayISO(new Date(), h.tz));
  const lastOfMyWeek =
    !done &&
    a.assignee_id === h.userId &&
    a.week_start === week &&
    !h.snap.assignments.some((x) => x.id !== a.id && x.assignee_id === h.userId && x.week_start === week && x.status === 'pending' && h.snap.chores.some((c) => c.id === x.chore_id && c.archived_at === null));
  if (!done) haptic('success');
  const result = await h.mark(
    done
      ? { kind: 'uncompleteAssignment', assignmentId: a.id }
      : { kind: 'completeAssignment', assignmentId: a.id, ...(completedBy ? { completedBy } : {}) },
    {
      success: done ? undefined : lastOfMyWeek ? t('chores.weekCleared') : t('chores.completed'),
    },
  );
  if (result.ok && lastOfMyWeek) celebrate();
  return result;
}

/** Reassign pending turns (today on) so they match `absences`: cover the absent, give back to who returned. */
export async function applyAbsences(repo: Repository, h: Household, absences: readonly AbsenceRange[]): Promise<number> {
  const order = activeOrder(h);
  const choreById = new Map(h.snap.chores.map((c) => [c.id, c]));
  const changes = planAbsenceReassignments({
    assignments: h.snap.assignments,
    chores: h.snap.chores,
    absences,
    orderFor: (id) => {
      const chore = choreById.get(id);
      return chore ? choreMemberOrder(chore, order) : order;
    },
    today: todayISO(new Date(), h.tz),
  });
  if (changes.length) {
    await repo.reassignAssignments(changes);
    // whoever now covers someone gets a push (the server sends each turn once)
    const byId = new Map(h.snap.assignments.map((a) => [a.id, a]));
    const covers = changes.filter((c) => c.assignee_id !== byId.get(c.id)?.original_assignee_id).map((c) => c.id);
    await repo.notifyCover(covers);
  }
  return changes.length;
}

function orderForChore(h: Household) {
  const order = activeOrder(h);
  const choreById = new Map(h.snap.chores.map((c) => [c.id, c]));
  return (id: string) => {
    const chore = choreById.get(id);
    return chore ? choreMemberOrder(chore, order) : order;
  };
}

/**
 * The absence of mine that is waiting for "give back the covered turns?": it ended in the last
 * 30 days, nobody settled it, the household uses compensation and someone did cover a turn.
 */
export function pendingCompensation(h: Household, today: string = todayISO(new Date(), h.tz)) {
  if (!h.snap.rotation.compensate_absences) return null;
  const absence = (h.snap.absences ?? [])
    .filter((a) => a.user_id === h.userId && !a.settled_at && a.ends_on < today && a.ends_on >= addDays(today, -30))
    .sort((a, b) => b.ends_on.localeCompare(a.ends_on))[0];
  if (!absence) return null;
  const memberIds = h.activeMembers.map((m) => m.user_id);
  const plan = planCompensation({ absence, assignments: h.snap.assignments, chores: h.snap.chores, absences: h.snap.absences, orderFor: orderForChore(h), today, memberIds });
  return plan.coveredBy.length > 0 ? { absence, plan } : null;
}

/** Give back the covered turns (or, with `giveBack` false, just close the question). */
export async function settleCompensation(repo: Repository, h: Household, absence: MemberAbsence, giveBack: boolean): Promise<number> {
  const memberIds = h.activeMembers.map((m) => m.user_id);
  const changes = giveBack
    ? planCompensation({ absence, assignments: h.snap.assignments, chores: h.snap.chores, absences: h.snap.absences, orderFor: orderForChore(h), today: todayISO(new Date(), h.tz), memberIds }).changes
    : [];
  await repo.settleAbsence(absence.id, changes);
  return changes.length;
}

/** Live turns in a date range (optionally for one assignee), split into pending and skipped. */
export function turnsInWindow(
  assignments: readonly ChoreAssignment[],
  chores: readonly Pick<Chore, 'id' | 'archived_at'>[],
  opts: { from: string; to: string; userId?: string },
): { pending: ChoreAssignment[]; skipped: ChoreAssignment[] } {
  const live = new Set(chores.filter((c) => c.archived_at === null).map((c) => c.id));
  const pending: ChoreAssignment[] = [];
  const skipped: ChoreAssignment[] = [];
  for (const a of assignments) {
    if (!live.has(a.chore_id)) continue;
    if (a.due_date < opts.from || a.due_date > opts.to) continue;
    if (opts.userId && a.assignee_id !== opts.userId) continue;
    if (a.status === 'pending') pending.push(a);
    else if (a.status === 'skipped') skipped.push(a);
  }
  return { pending, skipped };
}

/** Mark several turns as skipped (or restore them back to pending). */
export async function setTurnsSkipped(repo: Repository, ids: readonly string[], skipped: boolean): Promise<number> {
  for (const id of ids) await repo.setAssignmentSkipped(id, skipped);
  return ids.length;
}

/** How many pending turns would move if this absence were added (for the form's preview). */
export function previewAbsence(h: Household, absence: AbsenceRange): number {
  const order = activeOrder(h);
  const choreById = new Map(h.snap.chores.map((c) => [c.id, c]));
  return planAbsenceReassignments({
    assignments: h.snap.assignments,
    chores: h.snap.chores,
    absences: [...(h.snap.absences ?? []), absence],
    orderFor: (id) => {
      const chore = choreById.get(id);
      return chore ? choreMemberOrder(chore, order) : order;
    },
    today: todayISO(new Date(), h.tz),
  }).length;
}
