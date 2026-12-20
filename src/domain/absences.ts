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
