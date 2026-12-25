import type { ISODate } from './types';

// All calendar-date math works on "YYYY-MM-DD" strings interpreted as UTC midnight,
// which avoids daylight-saving and time-zone drift (Colombia has no DST, but users travel).

const DAY_MS = 86_400_000;

export function parseISODate(d: ISODate): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, day ?? 1));
}

export function toISODate(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

/** Today's calendar date in the apartment's time zone (America/Bogota by default). */
export function todayISO(now: Date = new Date(), timeZone: string = DEFAULT_TIMEZONE): ISODate {
  return dateInZone(now, timeZone || DEFAULT_TIMEZONE);
}

export function addDays(d: ISODate, days: number): ISODate {
  return toISODate(new Date(parseISODate(d).getTime() + days * DAY_MS));
}

/** ISO weekday, 1 = Monday … 7 = Sunday. */
export function isoWeekday(d: ISODate): number {
  const wd = parseISODate(d).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/** Monday of the week containing `d`. */
export function startOfWeek(d: ISODate): ISODate {
  return addDays(d, 1 - isoWeekday(d));
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((parseISODate(a).getTime() - parseISODate(b).getTime()) / DAY_MS);
}

export function diffWeeks(a: ISODate, b: ISODate): number {
  return Math.floor(diffDays(startOfWeek(a), startOfWeek(b)) / 7);
}

export function monthKey(d: ISODate): string {
  return d.slice(0, 7);
}

export function startOfMonth(d: ISODate): ISODate {
  return `${d.slice(0, 7)}-01`;
}

export function addMonths(d: ISODate, months: number): ISODate {
  const date = parseISODate(d);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return toISODate(target);
}

/** 6×7 grid of dates (Monday-first) covering the month of `d`. */
export function monthGrid(d: ISODate): ISODate[] {
  const first = startOfMonth(d);
  const gridStart = startOfWeek(first);
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}

export function weekDays(weekStart: ISODate): ISODate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/** Calendar date of an ISO timestamp in the apartment's time zone (America/Bogota by default). */
export function dateOfTimestamp(ts: string, timeZone: string = DEFAULT_TIMEZONE): ISODate {
  return dateInZone(ts, timeZone || DEFAULT_TIMEZONE);
}

export function formatDate(d: ISODate, locale: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }): string {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }).format(parseISODate(d));
}

export function formatDateTime(ts: string, locale: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }): string {
  return new Intl.DateTimeFormat(locale, opts).format(new Date(ts));
}

export function formatRelative(ts: string, locale: string, now: Date = new Date()): string {
  const seconds = Math.round((new Date(ts).getTime() - now.getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const abs = Math.abs(seconds);
  if (abs < 60) return rtf.format(seconds, 'second');
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(seconds / 86400), 'day');
  return formatDateTime(ts, locale, { dateStyle: 'medium' });
}

// ---------------------------------------------------------------- time zones (apartment-local)
// Exact times (ad-hoc tasks) are stored as instants and shown in the apartment's time zone
// (apartments.timezone, default America/Bogota), whatever the phone's own zone is.

export const DEFAULT_TIMEZONE = 'America/Bogota';

function zoneParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour') % 24, mi: get('minute'), s: get('second') };
}

/** Calendar date of an instant in a time zone. */
export function dateInZone(at: Date | string, timeZone = DEFAULT_TIMEZONE): ISODate {
  const p = zoneParts(new Date(at), timeZone);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** "HH:mm" (24 h) of an instant in a time zone. */
export function timeInZone(at: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  const p = zoneParts(new Date(at), timeZone);
  return `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}

/** The instant (ISO string) of a wall-clock date + "HH:mm" in a time zone. */
export function zonedTimeToISO(date: ISODate, time: string, timeZone = DEFAULT_TIMEZONE): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [h, mi] = time.split(':').map(Number) as [number, number];
  const wall = Date.UTC(y, m - 1, d, h, mi);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = zoneParts(new Date(guess), timeZone);
    const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - guess;
    guess = wall - offset;
  }
  return new Date(guess).toISOString();
}

export function formatTimeInZone(at: Date | string, locale: string, timeZone = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(at));
}
