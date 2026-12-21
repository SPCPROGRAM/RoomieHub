import { addDays, addMonths } from './dates';
import type { Expense, ExpenseShare, ISODate, RecurringExpense, Settlement, SplitMode, UUID } from './types';

/** Upper bound accepted for one amount (mirrors the database CHECK). */
export const MAX_AMOUNT = 1_000_000_000_000;

export interface Share {
  userId: UUID;
  amount: number;
}

/**
 * Split an integer amount equally among participants. The remainder (amount mod n) is
 * handed out one unit at a time to the first participants in the given order, so the
 * shares always add up to exactly `amount`. Mirrors public.split_equally() in SQL.
 */
export function splitEqually(amount: number, participants: readonly UUID[]): Share[] {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new RangeError('amount must be a positive integer');
  }
  if (participants.length === 0) throw new RangeError('at least one participant is required');
  if (new Set(participants).size !== participants.length) throw new RangeError('participants must be unique');

  const n = participants.length;
  const base = Math.floor(amount / n);
  const remainder = amount % n;
  return participants.map((userId, i) => ({ userId, amount: base + (i < remainder ? 1 : 0) }));
}

/**
 * Net balance per member. Positive: the household owes them. Negative: they owe.
 * Expenses add to the payer and subtract each participant's share; settlements move
 * money from the payer of the settlement towards the receiver. Settlements are not
 * spending, so they never appear in expense totals.
 */
export function computeBalances(
  memberIds: readonly UUID[],
  expenses: readonly Pick<Expense, 'id' | 'paid_by' | 'amount'>[],
  shares: readonly Pick<ExpenseShare, 'expense_id' | 'user_id' | 'amount'>[],
  settlements: readonly Pick<Settlement, 'from_user' | 'to_user' | 'amount' | 'status'>[],
): Map<UUID, number> {
  const balances = new Map<UUID, number>(memberIds.map((id) => [id, 0]));
  const add = (id: UUID, delta: number) => balances.set(id, (balances.get(id) ?? 0) + delta);

  for (const e of expenses) add(e.paid_by, e.amount);
  for (const s of shares) add(s.user_id, -s.amount);
  for (const s of settlements) {
    if (!countsForBalance(s)) continue;
    add(s.from_user, s.amount);
    add(s.to_user, -s.amount);
  }
  return balances;
}

export interface Transfer {
  from: UUID;
  to: UUID;
  amount: number;
}

/**
 * Suggest a minimal-ish set of transfers that brings every balance to zero
 * (greedy: largest debtor pays largest creditor). Deterministic for equal amounts.
 */
export function suggestSettlements(balances: Map<UUID, number>): Transfer[] {
  const debtors = [...balances].filter(([, b]) => b < 0).map(([id, b]) => ({ id, amount: -b }));
  const creditors = [...balances].filter(([, b]) => b > 0).map(([id, b]) => ({ id, amount: b }));
  const order = (a: { id: string; amount: number }, b: { id: string; amount: number }) =>
    b.amount - a.amount || a.id.localeCompare(b.id);
  debtors.sort(order);
  creditors.sort(order);

  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i]!;
    const c = creditors[j]!;
    const amount = Math.min(d.amount, c.amount);
    if (amount > 0) transfers.push({ from: d.id, to: c.id, amount });
    d.amount -= amount;
    c.amount -= amount;
    if (d.amount === 0) i++;
    if (c.amount === 0) j++;
  }
  return transfers;
}

/**
 * Parse what a person types as money into whole units. Accepts "120000", "120.000",
 * "120,000", "$ 120.000". Decimals are rejected (COP is handled in whole pesos).
 * Returns null when the input is not a valid positive amount.
 */
export function parseMoneyInput(raw: string): number | null {
  const cleaned = raw.replace(/[\s$]|COP/gi, '');
  if (cleaned === '') return null;
  // thousands separators: "." or "," followed by exactly 3 digits
  if (!/^\d{1,3}([.,]\d{3})*$|^\d+$/.test(cleaned)) return null;
  const value = Number(cleaned.replace(/[.,]/g, ''));
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_AMOUNT) return null;
  return value;
}

const formatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(amount: number, currency = 'COP', locale = 'es-CO'): string {
  const key = `${locale}|${currency}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0, minimumFractionDigits: 0 });
    formatters.set(key, f);
  }
  return f.format(amount);
}

/** Thousands-grouped number without currency symbol, for inputs. */
export function formatAmountPlain(amount: number, locale = 'es-CO'): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(amount);
}

// ---------------------------------------------------------------------------------------------
// v0.7 · flexible splits, recurring expenses, budgets, export. Mirrors the SQL in
// supabase/migrations/20261227000007_finances.sql (same rounding, same errors).
// ---------------------------------------------------------------------------------------------

/** 100 % in basis points: percentages are kept as integers (33,33 % = 3333). */
export const PERCENT_SCALE = 10_000;
export const MAX_PARTS = 1000;

export interface SplitEntry {
  userId: UUID;
  /** Exact amount, basis points or parts, depending on the mode (ignored for 'equal'). */
  weight: number;
}

export type SplitError = 'participants_required' | 'participants_duplicated' | 'invalid_split' | 'split_sum_mismatch';

/** Why this split cannot be saved, or null when it is fine (for live form feedback). */
export function splitProblem(amount: number, mode: SplitMode, entries: readonly SplitEntry[]): SplitError | null {
  if (entries.length === 0) return 'participants_required';
  if (new Set(entries.map((e) => e.userId)).size !== entries.length) return 'participants_duplicated';
  if (!Number.isSafeInteger(amount) || amount <= 0) return 'invalid_split';
  if (mode === 'equal') return null;
  if (entries.some((e) => !Number.isSafeInteger(e.weight) || e.weight <= 0)) return 'invalid_split';
  const total = entries.reduce((s, e) => s + e.weight, 0);
  if (mode === 'exact' && total !== amount) return 'split_sum_mismatch';
  if (mode === 'percent' && total !== PERCENT_SCALE) return 'split_sum_mismatch';
  if (mode === 'shares' && entries.some((e) => e.weight > MAX_PARTS)) return 'invalid_split';
  return null;
}

/**
 * Split an integer amount by mode. Percentages and parts round down and hand the leftover pesos,
 * one each, to the largest remainders (ties: the order given), so the total is always exact.
 */
export function splitWeighted(amount: number, mode: SplitMode, entries: readonly SplitEntry[]): (Share & { weight: number | null })[] {
  const problem = splitProblem(amount, mode, entries);
  if (problem) throw new RangeError(problem);
  if (mode === 'equal') return splitEqually(amount, entries.map((e) => e.userId)).map((s) => ({ ...s, weight: null }));
  if (mode === 'exact') return entries.map((e) => ({ userId: e.userId, amount: e.weight, weight: e.weight }));

  const total = BigInt(entries.reduce((s, e) => s + e.weight, 0));
  const big = BigInt(amount);
  const base = entries.map((e, i) => ({ i, part: (big * BigInt(e.weight)) / total, rest: (big * BigInt(e.weight)) % total }));
  let leftover = Number(big - base.reduce((s, b) => s + b.part, 0n));
  const bonus = new Set<number>();
  for (const b of [...base].sort((x, y) => (y.rest > x.rest ? 1 : y.rest < x.rest ? -1 : x.i - y.i))) {
    if (leftover-- <= 0) break;
    bonus.add(b.i);
  }
  return entries.map((e, i) => ({ userId: e.userId, amount: Number(base[i]!.part) + (bonus.has(i) ? 1 : 0), weight: e.weight }));
}

/** "33,33" or "33.3" or "50" (percent) → basis points, or null. */
export function parsePercentInput(raw: string): number | null {
  const cleaned = raw.replace(/[\s%]/g, '').replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(cleaned)) return null;
  const bp = Math.round(Number(cleaned) * 100);
  return bp > 0 && bp <= PERCENT_SCALE ? bp : null;
}

/** Payments count once the receiver confirms them (older ones have no status: confirmed). */
export const countsForBalance = (s: Pick<Settlement, 'status'>) => s.status === undefined || s.status === 'confirmed';

/** The n-th date of a recurring expense: anchor + n months (end of month clamps, like Postgres) or weeks. */
export function occurrenceOn(anchor: ISODate, frequency: RecurringExpense['frequency'], n: number): ISODate {
  return frequency === 'monthly' ? addMonths(anchor, n) : addDays(anchor, 7 * n);
}

/** The next dates it will be created on (preview); none while paused. */
export function upcomingOccurrences(r: Pick<RecurringExpense, 'anchor_on' | 'frequency' | 'cycles' | 'paused'>, count = 3): ISODate[] {
  if (r.paused) return [];
  return Array.from({ length: count }, (_, i) => occurrenceOn(r.anchor_on, r.frequency, r.cycles + i));
}

export type BudgetLevel = 'ok' | 'near' | 'over';

/** Monthly budget use: "near" from 80 % (a soft warning), "over" past 100 %. */
export function budgetStatus(spent: number, budget: number): { ratio: number; level: BudgetLevel } {
  const ratio = budget > 0 ? spent / budget : 0;
  return { ratio, level: ratio > 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok' };
}

/** What this person owes in total, or is owed, from their balance. */
export function balanceSummary(balance: number): { owe: number; owed: number } {
  return { owe: balance < 0 ? -balance : 0, owed: balance > 0 ? balance : 0 };
}

/**
 * CSV that Excel and Sheets open correctly: UTF-8 BOM and quotes doubled. Spanish Excel expects
 * ";" between columns (the decimal mark is the comma), so the separator is a parameter.
 */
export function toCsv(rows: readonly (readonly (string | number)[])[], sep: ',' | ';' = ','): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${rows.map((r) => r.map(cell).join(sep)).join('\r\n')}\r\n`;
}

/** Spent per category in the given expenses (for the monthly budget bars). */
export function spentByCategory(expenses: readonly Pick<Expense, 'category_id' | 'amount'>[]): Map<UUID, number> {
  const out = new Map<UUID, number>();
  for (const e of expenses) if (e.category_id) out.set(e.category_id, (out.get(e.category_id) ?? 0) + e.amount);
  return out;
}

export interface ExportLabels {
  header: readonly string[];
  nameOf: (id: UUID) => string;
  categoryOf: (id: UUID | null) => string;
}

/**
 * The month as rows for CSV/PDF: one line per person who owes part of each expense, so it always
 * says who paid, who owes and how much. Oldest first; amounts as plain integers.
 */
export function expenseExportRows(
  expenses: readonly Pick<Expense, 'id' | 'spent_on' | 'description' | 'category_id' | 'paid_by' | 'amount'>[],
  shares: readonly Pick<ExpenseShare, 'expense_id' | 'user_id' | 'amount'>[],
  labels: ExportLabels,
): (string | number)[][] {
  const byExpense = new Map<UUID, Pick<ExpenseShare, 'user_id' | 'amount'>[]>();
  for (const s of shares) byExpense.set(s.expense_id, [...(byExpense.get(s.expense_id) ?? []), s]);
  const rows: (string | number)[][] = [[...labels.header]];
  const sorted = [...expenses].sort((a, b) => a.spent_on.localeCompare(b.spent_on) || a.description.localeCompare(b.description));
  for (const e of sorted) {
    for (const s of byExpense.get(e.id) ?? []) {
      rows.push([e.spent_on, e.description, labels.categoryOf(e.category_id), labels.nameOf(e.paid_by), e.amount, labels.nameOf(s.user_id), s.amount]);
    }
  }
  return rows;
}
