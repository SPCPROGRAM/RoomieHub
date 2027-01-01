import { addDays, startOfWeek, todayISO } from '@/domain/dates';
import { achievements, fairLoad, favorDebts, favorEvents, weeklyStreak, type FavorDebt } from '@/domain/stats';
import type { Household } from '@/hooks/useHousehold';

/** The household's fairness settings, with defaults for data saved before v0.7. */
export function fairnessSettings(h: Household) {
  const r = h.snap.rotation;
  return { weeks: r.fairness_weeks === 8 ? 8 : 4, threshold: Number(r.fairness_threshold ?? 0.25), streaks: r.streaks_enabled === true };
}

/** Load, favors and (optionally) streaks over the household's window, for the active members. */
export function householdFairness(h: Household, today = todayISO(new Date(), h.tz)) {
  const { weeks, threshold, streaks } = fairnessSettings(h);
  const from = addDays(startOfWeek(today), -7 * (weeks - 1));
  const memberIds = h.activeMembers.map((m) => m.user_id);
  const efforts = new Map(h.snap.chores.map((c) => [c.id, c.effort || 1]));
  const loads = fairLoad({
    memberIds,
    assignments: h.snap.assignments,
    completions: h.snap.completions,
    efforts,
    adhoc: h.snap.adhoc ?? [],
    from,
    to: today,
    threshold,
    timeZone: h.snap.apartment.timezone || undefined,
  });
  const favorOpts = { absences: h.snap.absences, memberIds };
  const events = favorEvents(h.snap.assignments, h.snap.completions, from, favorOpts).filter(
    (e) => memberIds.includes(e.helpedId) && memberIds.includes(e.helperId),
  );
  const debts = favorDebts(h.snap.assignments, h.snap.completions, from, favorOpts).filter(
    (d) => memberIds.includes(d.debtor) && memberIds.includes(d.creditor),
  );
  const doneBy = (id: string) => h.snap.completions.filter((c) => c.completed_by === id).length;
  const favorsGiven = (id: string) => debts.filter((d) => d.creditor === id).reduce((s, d) => s + d.turns, 0);
  const people = streaks
    ? memberIds.map((id) => {
        const streak = weeklyStreak(h.snap.assignments, id, today);
        return { userId: id, streak, badges: achievements({ doneTurns: doneBy(id), streak, favorsGiven: favorsGiven(id) }) };
      })
    : [];
  return { weeks, threshold, streaks, from, loads, debts, events, people };
}

/** Debts that involve me: who owes me, and whom I owe. */
export function myDebts(debts: FavorDebt[], me: string) {
  return { owedToMe: debts.filter((d) => d.creditor === me), iOwe: debts.filter((d) => d.debtor === me) };
}
