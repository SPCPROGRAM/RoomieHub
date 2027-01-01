import { normalizeTitle } from './adhoc';
import { dateInZone, timeInZone } from './dates';
import type { Chore, ChoreAssignment, ChoreCompletion, ISODate, UUID } from './types';

/** One completed turn of the household history (v0.7: search and export). */
export interface HistoryEntry {
  id: UUID;
  /** Day it was done, in the apartment's time zone. */
  date: ISODate;
  /** HH:mm in the apartment's time zone. */
  time: string;
  choreTitle: string;
  doneBy: UUID;
  /** Done after the day it was due. */
  late: boolean;
  note: string | null;
}

/** True when every word of the query appears in one of the texts (no accents, any case). */
export function matchesQuery(query: string, texts: readonly (string | null | undefined)[]): boolean {
  const words = normalizeTitle(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeTitle(texts.filter(Boolean).join(' '));
  return words.every((w) => haystack.includes(w));
}

/**
 * The completed turns between `from` and `to` (both included, apartment time zone), newest first,
 * filtered by a free-text query over the task, who did it and the note.
 */
export function choreHistory(
  completions: readonly ChoreCompletion[],
  assignments: readonly Pick<ChoreAssignment, 'id' | 'chore_id' | 'due_date'>[],
  chores: readonly Pick<Chore, 'id' | 'title'>[],
  opts: { from?: ISODate; to?: ISODate; query?: string; timeZone: string; nameOf: (id: UUID) => string },
): HistoryEntry[] {
  const assignmentById = new Map(assignments.map((a) => [a.id, a]));
  const choreById = new Map(chores.map((c) => [c.id, c]));
  const out: HistoryEntry[] = [];
  for (const c of completions) {
    const date = dateInZone(c.completed_at, opts.timeZone);
    if (opts.from && date < opts.from) continue;
    if (opts.to && date > opts.to) continue;
    const a = assignmentById.get(c.assignment_id);
    const choreTitle = (a && choreById.get(a.chore_id)?.title) ?? '—';
    if (opts.query && !matchesQuery(opts.query, [choreTitle, opts.nameOf(c.completed_by), c.note])) continue;
    out.push({ id: c.id, date, time: timeInZone(c.completed_at, opts.timeZone), choreTitle, doneBy: c.completed_by, late: a ? date > a.due_date : false, note: c.note });
  }
  return out.sort((x, y) => y.date.localeCompare(x.date) || y.time.localeCompare(x.time));
}

/** Rows for the CSV / printable export: a header row, then one row per completed turn, oldest first. */
export function historyExportRows(
  entries: readonly HistoryEntry[],
  labels: { header: readonly string[]; nameOf: (id: UUID) => string; late: string; onTime: string },
): string[][] {
  const rows: string[][] = [[...labels.header]];
  for (const e of [...entries].reverse()) rows.push([e.date, e.time, e.choreTitle, labels.nameOf(e.doneBy), e.late ? labels.late : labels.onTime, e.note ?? '']);
  return rows;
}
