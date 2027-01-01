import { addDays } from './dates';
import type { Chore, ChoreAssignment, ISODate, MemberAbsence, UUID } from './types';

/**
 * Fuera de casa
 * -------------
 * While a roomie is away, each of their turns goes to the next person in that chore's rotation
 * order who is at home that day. The turn keeps original_assignee_id = the absent roomie, so the
 * app can say "covers for …", and if the absence is shortened or deleted the pending turn goes
 * back to them. Swapped turns (swapped_at set) are a deliberate choice and are never given back.
 */

export type AbsenceRange = Pick<MemberAbsence, 'user_id' | 'starts_on' | 'ends_on'>;

export function isAway(absences: readonly AbsenceRange[] | undefined, userId: UUID, date: ISODate): boolean {
  return (absences ?? []).some((a) => a.user_id === userId && a.starts_on <= date && date <= a.ends_on);
}

/** Active members who are NOT away on `date`. */
export function presentMembersOn(memberIds: readonly UUID[], absences: readonly AbsenceRange[] | undefined, date: ISODate): UUID[] {
  return memberIds.filter((id) => !isAway(absences, id, date));
}

/** True when a multi-person apartment has only 1 active member at home on `date`. */
export function isSoloOn(memberIds: readonly UUID[], absences: readonly AbsenceRange[] | undefined, date: ISODate): boolean {
  return memberIds.length > 1 && presentMembersOn(memberIds, absences, date).length === 1;
}

/** True when every active member of the apartment is away on `date`. */
export function isEmptyHouseOn(memberIds: readonly UUID[], absences: readonly AbsenceRange[] | undefined, date: ISODate): boolean {
  return memberIds.length > 0 && presentMembersOn(memberIds, absences, date).length === 0;
}

export type HouseOccupancy =
  | { kind: 'normal' }
  | { kind: 'solo'; userId: UUID; endsOn: ISODate }
  | { kind: 'empty'; endsOn: ISODate };

/**
 * Current occupancy state of the house starting at `today`, plus the last consecutive day it holds.
 * Walks day-by-day so back-to-back or overlapping absences are handled seamlessly.
 */
export function houseOccupancyFrom(
  memberIds: readonly UUID[],
  absences: readonly AbsenceRange[] | undefined,
  today: ISODate,
  maxDays = 365,
): HouseOccupancy {
  if (memberIds.length === 0) return { kind: 'normal' };
  const present = presentMembersOn(memberIds, absences, today);
  if (present.length === 0) {
    let endsOn = today;
    for (let i = 1; i <= maxDays; i++) {
      const next = addDays(today, i);
      if (presentMembersOn(memberIds, absences, next).length !== 0) break;
      endsOn = next;
    }
    return { kind: 'empty', endsOn };
  }
  if (memberIds.length > 1 && present.length === 1) {
    const sole = present[0]!;
    let endsOn = today;
    for (let i = 1; i <= maxDays; i++) {
      const next = addDays(today, i);
      const nextPresent = presentMembersOn(memberIds, absences, next);
      if (nextPresent.length !== 1 || nextPresent[0] !== sole) break;
      endsOn = next;
    }
    return { kind: 'solo', userId: sole, endsOn };
  }
  return { kind: 'normal' };
}

/**
 * Whether `userId` should be flagged as away when viewing `weekStart`:
 * - in the current week (containing `today`): away today;
 * - in any other week: away all 7 days of that week.
 */
export function isAwayInWeek(
  absences: readonly AbsenceRange[] | undefined,
  userId: UUID,
  weekStart: ISODate,
  today: ISODate,
): boolean {
  const weekEnd = addDays(weekStart, 6);
  if (today >= weekStart && today <= weekEnd) return isAway(absences, userId, today);
  for (let i = 0; i < 7; i++) {
    if (!isAway(absences, userId, addDays(weekStart, i))) return false;
  }
  return true;
}

/** The absence covering `date` for that person, if any (the one ending last). */
export function absenceOn(absences: readonly MemberAbsence[] | undefined, userId: UUID, date: ISODate): MemberAbsence | undefined {
  return (absences ?? [])
    .filter((a) => a.user_id === userId && a.starts_on <= date && date <= a.ends_on)
    .sort((a, b) => b.ends_on.localeCompare(a.ends_on))[0];
}

/**
 * Who does `absentId`'s turn on `date`: the next person after them in `order` who is not away.
 * Returns null when everyone is away (the turn then stays with its owner).
 */
export function coverFor(order: readonly UUID[], absentId: UUID, date: ISODate, absences: readonly AbsenceRange[] | undefined): UUID | null {
  if (order.length === 0) return null;
  const start = order.indexOf(absentId);
  for (let step = 1; step <= order.length; step++) {
    const candidate = order[((start === -1 ? -1 : start) + step) % order.length]!;
    if (candidate !== absentId && !isAway(absences, candidate, date)) return candidate;
  }
  return null;
}

/**
 * Turns of `absentId` that someone else actually did while they were away (covers, not swaps).
 * When `absences` and `memberIds` are provided, turns done on days when the helper was home alone
 * are excluded (solo days are not coverage debt).
 */
export function coveredTurns(
  assignments: readonly ChoreAssignment[],
  absence: AbsenceRange,
  opts?: { absences?: readonly AbsenceRange[]; memberIds?: readonly UUID[] },
): ChoreAssignment[] {
  return assignments.filter(
    (a) =>
      a.original_assignee_id === absence.user_id &&
      a.assignee_id !== absence.user_id &&
      a.swapped_at === null &&
      a.status === 'done' &&
      a.due_date >= absence.starts_on &&
      a.due_date <= absence.ends_on &&
      !(opts?.memberIds && opts.absences && isSoloOn(opts.memberIds, opts.absences, a.due_date)),
  );
}

export interface CompensationPlan {
  /** Who covered, and how many turns each. */
  coveredBy: { userId: UUID; count: number }[];
  /** Pending turns that go to the roomie who came back (one per covered turn, when available). */
  changes: { id: UUID; assignee_id: UUID }[];
}

/**
 * Compensar al volver: for every turn someone covered, the roomie who was away takes one of that
 * person's next pending turns (earliest first, only chores they take part in, never on days they are
 * away again, never swapped turns). When there are fewer upcoming turns than covered ones, the plan
 * hands over what there is.
 */
export function planCompensation(params: {
  absence: AbsenceRange;
  assignments: readonly ChoreAssignment[];
  chores: readonly Pick<Chore, 'id' | 'archived_at'>[];
  absences: readonly AbsenceRange[] | undefined;
  orderFor: (choreId: UUID) => readonly UUID[];
  today: ISODate;
  memberIds?: readonly UUID[];
}): CompensationPlan {
  const { absence, assignments, chores, absences, orderFor, today, memberIds } = params;
  const back = absence.user_id;
  const live = new Set(chores.filter((c) => c.archived_at === null).map((c) => c.id));
  const counts = new Map<UUID, number>();
  for (const a of coveredTurns(assignments, absence, { absences, memberIds })) counts.set(a.assignee_id, (counts.get(a.assignee_id) ?? 0) + 1);

  const changes: { id: UUID; assignee_id: UUID }[] = [];
  for (const [helper, count] of counts) {
    const candidates = assignments
      .filter(
        (a) =>
          a.assignee_id === helper &&
          a.original_assignee_id === helper &&
          a.status === 'pending' &&
          a.swapped_at === null &&
          a.due_date >= today &&
          live.has(a.chore_id) &&
          orderFor(a.chore_id).includes(back) &&
          !isAway(absences, back, a.due_date),
      )
      .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id.localeCompare(b.id));
    for (const a of candidates.slice(0, count)) changes.push({ id: a.id, assignee_id: back });
  }
  return {
    coveredBy: [...counts.entries()].map(([userId, count]) => ({ userId, count })).sort((a, b) => b.count - a.count),
    changes,
  };
}

/** Current and upcoming absences, soonest first. */
export function activeAbsences(absences: readonly MemberAbsence[] | undefined, today: ISODate): MemberAbsence[] {
  return (absences ?? []).filter((a) => a.ends_on >= today).sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.ends_on.localeCompare(b.ends_on));
}

/**
 * Pending turns (today onwards) whose assignee must change because of the absences:
 *  - the assignee is away that day → the next person at home covers it;
 *  - a turn that was covering for someone who is back (or whose absence was removed) → returns to them.
 * `orderFor` gives the rotation order of a chore (participants already applied).
 */
export function planAbsenceReassignments(params: {
  assignments: readonly ChoreAssignment[];
  chores: readonly Pick<Chore, 'id' | 'archived_at'>[];
  absences: readonly AbsenceRange[] | undefined;
  orderFor: (choreId: UUID) => readonly UUID[];
  today: ISODate;
}): { id: UUID; assignee_id: UUID }[] {
  const { assignments, chores, absences, orderFor, today } = params;
  const live = new Set(chores.filter((c) => c.archived_at === null).map((c) => c.id));
  const changes: { id: UUID; assignee_id: UUID }[] = [];
  for (const a of assignments) {
    if (a.status !== 'pending' || a.due_date < today || !live.has(a.chore_id)) continue;
    const owner = a.original_assignee_id;
    let target = a.assignee_id;
    if (isAway(absences, a.assignee_id, a.due_date)) {
      // cover in the chore's order, starting after the person the turn belongs to
      target = coverFor(orderFor(a.chore_id), owner, a.due_date, absences) ?? a.assignee_id;
    } else if (a.assignee_id !== owner && a.swapped_at === null && !isAway(absences, owner, a.due_date)) {
      target = owner; // they are back: the turn is theirs again
    }
    if (target !== a.assignee_id) changes.push({ id: a.id, assignee_id: target });
  }
  return changes;
}
