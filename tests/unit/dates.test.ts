import { describe, expect, it } from 'vitest';
import { dateInZone, dateOfTimestamp, DEFAULT_TIMEZONE, timeInZone, todayISO, zonedTimeToISO } from '@/domain/dates';

describe('apartment-timezone dates', () => {
  it('todayISO uses America/Bogota by default regardless of the host UTC date', () => {
    // 2026-12-28 02:00 UTC is still Sunday 2026-12-27 21:00 in Bogotá (UTC-5)
    const instant = new Date('2026-12-28T02:00:00Z');
    expect(todayISO(instant)).toBe('2026-12-27');
    expect(todayISO(instant, DEFAULT_TIMEZONE)).toBe('2026-12-27');
    expect(todayISO(instant, 'Europe/Madrid')).toBe('2026-12-28');
  });

  it('dateOfTimestamp resolves the calendar date in the apartment time zone', () => {
    const ts = '2026-12-28T03:30:00Z';
    expect(dateOfTimestamp(ts)).toBe('2026-12-27');
    expect(dateOfTimestamp(ts, 'Europe/Madrid')).toBe('2026-12-28');
  });

  it('zonedTimeToISO round-trips with dateInZone and timeInZone', () => {
    const iso = zonedTimeToISO('2026-12-31', '18:30', 'America/Bogota');
    expect(dateInZone(iso, 'America/Bogota')).toBe('2026-12-31');
    expect(timeInZone(iso, 'America/Bogota')).toBe('18:30');
  });
});
