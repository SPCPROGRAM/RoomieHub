import { isSoloOn, type AbsenceRange } from './absences';
import { addMonths, dateInZone, dateOfTimestamp, DEFAULT_TIMEZONE, monthKey, startOfMonth, startOfWeek } from './dates';
import type { AdhocTask, ChoreAssignment, ChoreCompletion, Expense, ExpenseShare, ISODate, ISODateTime, UUID } from './types';

export interface MonthTotal {
  month: string; // YYYY-MM
  total: number;
}

/** Spending per month for the last `months` months ending at `today` (settlements excluded). */
export function spendingByMonth(expenses: readonly Pick<Expense, 'amount' | 'spent_on'>[], today: ISODate, months = 6): MonthTotal[] {
  const keys = Array.from({ length: months }, (_, i) => monthKey(addMonths(startOfMonth(today), i - months + 1)));
  const totals = new Map(keys.map((k) => [k, 0]));
  for (const e of expenses) {
    const k = monthKey(e.spent_on);
    if (totals.has(k)) totals.set(k, totals.get(k)! + e.amount);
  }
  return keys.map((month) => ({ month, total: totals.get(month)! }));
}

export interface CategoryTotal {
  categoryId: UUID | null;
  total: number;
}

export function spendingByCategory(expenses: readonly Pick<Expense, 'amount' | 'category_id'>[]): CategoryTotal[] {
  const totals = new Map<UUID | null, number>();
  for (const e of expenses) totals.set(e.category_id, (totals.get(e.category_id) ?? 0) + e.amount);
  return [...totals].map(([categoryId, total]) => ({ categoryId, total })).sort((a, b) => b.total - a.total);
}

export function expensesInMonth<T extends Pick<Expense, 'spent_on'>>(expenses: readonly T[], month: string): T[] {
  return expenses.filter((e) => monthKey(e.spent_on) === month);
}

/** What each member paid and what their share was, for the given expenses. */
export function participationByMember(
  memberIds: readonly UUID[],
  expenses: readonly Pick<Expense, 'id' | 'amount' | 'paid_by'>[],
  shares: readonly Pick<ExpenseShare, 'expense_id' | 'user_id' | 'amount'>[],
): Map<UUID, { paid: number; share: number }> {
  const ids = new Set(expenses.map((e) => e.id));
  const result = new Map(memberIds.map((id) => [id, { paid: 0, share: 0 }]));
  for (const e of expenses) {
    const row = result.get(e.paid_by);
    if (row) row.paid += e.amount;
  }
  for (const s of shares) {
    if (!ids.has(s.expense_id)) continue;
    const row = result.get(s.user_id);
    if (row) row.share += s.amount;
  }
  return result;
}

export interface Compliance {
  due: number;
  done: number;
  onTime: number;
  rate: number; // 0..1, done / due
}

/** Compliance over assignments whose due date has passed (or that are already done). */
export function choreCompliance(assignments: readonly ChoreAssignment[], today: ISODate): Compliance {
  const relevant = assignments.filter((a) => a.status !== 'skipped' && (a.due_date < today || a.status === 'done'));
  const done = relevant.filter((a) => a.status === 'done');
  const onTime = done.filter((a) => a.completed_at !== null && dateOfTimestamp(a.completed_at) <= a.due_date);
  return {
    due: relevant.length,
    done: done.length,
    onTime: onTime.length,
    rate: relevant.length === 0 ? 0 : done.length / relevant.length,
  };
}

// ---------------------------------------------------------------- fairness (v0.7)
// Everything below is derived from data that already exists: turns, who completed them, and
// tasks with an exact time. Nothing is stored, so it is always consistent with the history.

export interface FavorDebt {
  /** Who owes… */
  debtor: UUID;
  /** …to whom… */
  creditor: UUID;
  /** …how many turns (net: favors in both directions cancel out). */
  turns: number;
}

export interface FavorEvent {
  assignmentId: UUID;
  choreId: UUID;
  dueDate: ISODate;
  completedAt: ISODateTime;
  /** Who was helped (the turn's assignee, or whoever offered it). */
  helpedId: UUID;
  /** Who actually did it (creditor of this favor). */
  helperId: UUID;
  /** Why it counts: someone took an offered turn, or completed someone else's turn. */
  reason: 'offered' | 'completed_for';
}

type FavorTurn = Pick<ChoreAssignment, 'id' | 'assignee_id' | 'status' | 'due_date'> & Partial<Pick<ChoreAssignment, 'offered_by' | 'chore_id'>>;
type FavorCompletion = Pick<ChoreCompletion, 'assignment_id' | 'completed_by'> & Partial<Pick<ChoreCompletion, 'completed_at' | 'forgiven_at'>>;

export interface FavorOptions {
  absences?: readonly AbsenceRange[];
  memberIds?: readonly UUID[];
}

/**
 * Individual non-forgiven favors since `from`, newest first.
 * Turns on home-alone days are excluded when `absences` + `memberIds` are provided.
 */
export function favorEvents(
  assignments: readonly FavorTurn[],
  completions: readonly FavorCompletion[],
  from: ISODate,
  opts?: FavorOptions,
): FavorEvent[] {
  const byId = new Map(assignments.map((a) => [a.id, a]));
  const events: FavorEvent[] = [];
  for (const c of completions) {
    if (c.forgiven_at) continue;
    const a = byId.get(c.assignment_id);
    if (!a || a.status !== 'done' || a.due_date < from) continue;
    if (opts?.absences && opts.memberIds && isSoloOn(opts.memberIds, opts.absences, a.due_date)) continue;
    // a turn someone offered and another took: whoever offered it was helped
    const helped = a.offered_by ?? a.assignee_id;
    if (c.completed_by === helped) continue;
    events.push({
      assignmentId: a.id,
      choreId: a.chore_id ?? '',
      dueDate: a.due_date,
      completedAt: c.completed_at ?? '',
      helpedId: helped,
      helperId: c.completed_by,
      reason: a.offered_by ? 'offered' : 'completed_for',
    });
  }
  return events.sort((a, b) => b.dueDate.localeCompare(a.dueDate) || b.completedAt.localeCompare(a.completedAt));
}

/**
 * A favor is a turn completed by someone other than its assignee (covers for someone away are
 * not favors: the turn was reassigned first). Net debts per pair, since `from` (due date).
 */
export function favorDebts(
  assignments: readonly FavorTurn[],
  completions: readonly FavorCompletion[],
  from: ISODate,
  opts?: FavorOptions,
): FavorDebt[] {
  const net = new Map<string, number>(); // "a|b" with a < b: positive = b owes a
  for (const e of favorEvents(assignments, completions, from, opts)) {
    const [x, y] = e.helperId < e.helpedId ? [e.helperId, e.helpedId] : [e.helpedId, e.helperId];
    const sign = x === e.helperId ? 1 : -1;
    net.set(`${x}|${y}`, (net.get(`${x}|${y}`) ?? 0) + sign);
  }
  const result: FavorDebt[] = [];
  for (const [key, n] of net) {
    if (n === 0) continue;
    const [x, y] = key.split('|') as [UUID, UUID];
    result.push(n > 0 ? { debtor: y, creditor: x, turns: n } : { debtor: x, creditor: y, turns: -n });
  }
  return result.sort((a, b) => b.turns - a.turns || a.debtor.localeCompare(b.debtor));
}

export type LoadStatus = 'over' | 'fair' | 'under';

export interface MemberLoad {
  userId: UUID;
  /** Effort points done in the window (turn effort; a timed task counts 1 per 30 min, min 1). */
  load: number;
  /** load / fair share (1 = exactly fair). */
  score: number;
  status: LoadStatus;
}

interface LoadInput {
  memberIds: readonly UUID[];
  assignments: readonly Pick<ChoreAssignment, 'id' | 'chore_id' | 'status' | 'due_date'>[];
  completions: readonly Pick<ChoreCompletion, 'assignment_id' | 'completed_by'>[];
  efforts: ReadonlyMap<UUID, number>;
  adhoc?: readonly Pick<AdhocTask, 'status' | 'done_by' | 'done_at' | 'duration_min'>[];
  from: ISODate;
  to: ISODate;
  /** Allowed deviation from the fair share before flagging (0.25 = ±25 %). */
  threshold: number;
  /** Apartment time zone ("which day" a timed task was done). */
  timeZone?: string;
}

/** Who carried how much of the house in a window, compared with an equal share. */
export function fairLoad({ memberIds, assignments, completions, efforts, adhoc = [], from, to, threshold, timeZone = DEFAULT_TIMEZONE }: LoadInput): MemberLoad[] {
  const load = new Map(memberIds.map((id) => [id, 0]));
  const byId = new Map(assignments.map((a) => [a.id, a]));
  for (const c of completions) {
    const a = byId.get(c.assignment_id);
    if (!a || a.status !== 'done' || a.due_date < from || a.due_date > to || !load.has(c.completed_by)) continue;
    load.set(c.completed_by, load.get(c.completed_by)! + (efforts.get(a.chore_id) ?? 1));
  }
  for (const t of adhoc) {
    if (t.status !== 'done' || !t.done_by || !t.done_at || !load.has(t.done_by)) continue;
    const day = dateInZone(t.done_at, timeZone);
    if (day < from || day > to) continue;
    load.set(t.done_by, load.get(t.done_by)! + Math.max(1, Math.round((t.duration_min ?? 30) / 30)));
  }
  const total = [...load.values()].reduce((s, x) => s + x, 0);
  const share = memberIds.length ? total / memberIds.length : 0;
  return memberIds.map((userId) => {
    const l = load.get(userId)!;
    const score = share === 0 ? 1 : l / share;
    const status: LoadStatus = share === 0 ? 'fair' : score > 1 + threshold ? 'over' : score < 1 - threshold ? 'under' : 'fair';
    return { userId, load: l, score, status };
  });
}

/**
 * Weeks in a row (most recent first, the current week included only once it is fully done) in
 * which the member completed every turn they had. Weeks without turns do not break the streak.
 */
export function weeklyStreak(assignments: readonly Pick<ChoreAssignment, 'assignee_id' | 'status' | 'week_start' | 'due_date'>[], userId: UUID, today: ISODate): number {
  const weeks = new Map<ISODate, { due: number; done: number }>();
  for (const a of assignments) {
    if (a.assignee_id !== userId || a.status === 'skipped') continue;
    const w = weeks.get(a.week_start) ?? { due: 0, done: 0 };
    w.due++;
    if (a.status === 'done') w.done++;
    weeks.set(a.week_start, w);
  }
  const thisWeek = startOfWeek(today);
  let streak = 0;
  for (const week of [...weeks.keys()].sort().reverse()) {
    if (week > thisWeek) continue;
    const w = weeks.get(week)!;
    if (w.done === w.due) streak++;
    else if (week === thisWeek) continue; // still in progress: neither counts nor breaks
    else break;
  }
  return streak;
}

export type Achievement = 'first_turn' | 'ten_turns' | 'fifty_turns' | 'streak_4' | 'good_neighbor';

/** Small, friendly milestones (only shown when the household turns streaks on). */
export function achievements(input: { doneTurns: number; streak: number; favorsGiven: number }): Achievement[] {
  const result: Achievement[] = [];
  if (input.doneTurns >= 1) result.push('first_turn');
  if (input.doneTurns >= 10) result.push('ten_turns');
  if (input.doneTurns >= 50) result.push('fifty_turns');
  if (input.streak >= 4) result.push('streak_4');
  if (input.favorsGiven >= 3) result.push('good_neighbor');
  return result;
}

export interface WeekSummary {
  myDone: number;
  myDue: number;
  houseDone: number;
  houseDue: number;
  /** Turns each person did for others this week (favors), most first. */
  helpers: { userId: UUID; favors: number }[];
}

/** "Tu semana": turns of the week (skipped ones left out), mine and the household's. */
export function weekSummary(
  assignments: readonly Pick<ChoreAssignment, 'id' | 'assignee_id' | 'status' | 'week_start'>[],
  completions: readonly (Pick<ChoreCompletion, 'assignment_id' | 'completed_by'> & Partial<Pick<ChoreCompletion, 'forgiven_at'>>)[],
  weekStart: ISODate,
  userId: UUID,
): WeekSummary {
  const week = assignments.filter((a) => a.week_start === weekStart && a.status !== 'skipped');
  const ids = new Map(week.map((a) => [a.id, a]));
  const favors = new Map<UUID, number>();
  for (const c of completions) {
    if (c.forgiven_at) continue;
    const a = ids.get(c.assignment_id);
    if (a && a.status === 'done' && c.completed_by !== a.assignee_id) favors.set(c.completed_by, (favors.get(c.completed_by) ?? 0) + 1);
  }
  const mine = week.filter((a) => a.assignee_id === userId);
  return {
    myDone: mine.filter((a) => a.status === 'done').length,
    myDue: mine.length,
    houseDone: week.filter((a) => a.status === 'done').length,
    houseDue: week.length,
    helpers: [...favors].map(([id, n]) => ({ userId: id, favors: n })).sort((a, b) => b.favors - a.favors),
  };
}
