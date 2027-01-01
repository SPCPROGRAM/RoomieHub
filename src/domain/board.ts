import type { HouseNote, HouseNoteKind, ISODate } from './types';

/**
 * Tablero del hogar
 * -----------------
 * Notes the whole household needs at hand: WiFi, house rules, useful contacts and notices.
 * Notices can have an end date and disappear after it; pinned notes go first.
 */

export const NOTE_KINDS: readonly HouseNoteKind[] = ['wifi', 'notice', 'rule', 'contact'];

/** Notes still worth showing on `today` (expired notices are hidden), pinned first, newest first. */
export function visibleNotes(notes: readonly HouseNote[] | undefined, today: ISODate): HouseNote[] {
  return (notes ?? [])
    .filter((n) => !n.expires_on || n.expires_on >= today)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at));
}

/** Notices for the home screen: current ones, pinned or ending soonest first. */
export function homeNotices(notes: readonly HouseNote[] | undefined, today: ISODate, max = 3): HouseNote[] {
  return visibleNotes(notes, today)
    .filter((n) => n.kind === 'notice')
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.expires_on ?? '9999').localeCompare(b.expires_on ?? '9999'))
    .slice(0, max);
}

/**
 * A phone number inside free text ("Plomero Juan 300 123 4567") as a tel: link target, or null.
 * Needs at least 7 digits so prices and dates are not mistaken for phones.
 */
export function phoneOf(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = text.match(/\+?\d[\d\s().-]{5,}\d/);
  if (!match) return null;
  const digits = match[0].replace(/[^\d+]/g, '');
  return digits.replace(/\+/g, '').length >= 7 ? digits : null;
}
