import { describe, expect, it } from 'vitest';
import { choreHistory, historyExportRows, matchesQuery } from '@/domain/history';
import { compareVersions, shouldShowWhatsNew } from '@/domain/whatsNew';
import { STARTER_CHORES, starterChoreInputs } from '@/domain/choreTemplates';
import type { ChoreCompletion } from '@/domain/types';

const TZ = 'America/Bogota';
const chores = [
  { id: 'c1', title: 'Lavar baño' },
  { id: 'c2', title: 'Cocina' },
];
const assignments = [
  { id: 'a1', chore_id: 'c1', due_date: '2026-12-06' },
  { id: 'a2', chore_id: 'c2', due_date: '2026-12-13' },
  { id: 'a3', chore_id: 'c2', due_date: '2026-12-20' },
];
const done = (id: string, assignment_id: string, completed_at: string, completed_by = 'u1', note: string | null = null): ChoreCompletion => ({ id, apartment_id: 'apt', assignment_id, completed_by, completed_at, note });
const completions = [
  done('k1', 'a1', '2026-12-06T15:00:00Z'),
  // 9:30 p. m. of the 13th in Bogotá is already the 14th in UTC: still on time
  done('k2', 'a2', '2026-12-14T02:30:00Z', 'u2', 'Con jabón nuevo'),
  done('k3', 'a3', '2026-12-21T14:00:00Z', 'u1'),
];
const names: Record<string, string> = { u1: 'Valentina', u2: 'Mateo Ríos' };
const nameOf = (id: string) => names[id] ?? '?';

describe('chore history (v0.7)', () => {
  it('matches every word, without accents or case', () => {
    expect(matchesQuery('bano lavar', ['Lavar baño'])).toBe(true);
    expect(matchesQuery('  ', ['x'])).toBe(true);
    expect(matchesQuery('cocina', ['Lavar baño', null])).toBe(false);
    expect(matchesQuery('rios', ['Cocina', 'Mateo Ríos'])).toBe(true);
  });

  it('keeps the date range in the apartment time zone, newest first, and marks late turns', () => {
    const all = choreHistory(completions, assignments, chores, { timeZone: TZ, nameOf });
    expect(all.map((e) => e.id)).toEqual(['k3', 'k2', 'k1']);
    expect(all.find((e) => e.id === 'k2')).toMatchObject({ date: '2026-12-13', time: '21:30', late: false, note: 'Con jabón nuevo' });
    expect(all.find((e) => e.id === 'k3')).toMatchObject({ date: '2026-12-21', late: true });
    const range = choreHistory(completions, assignments, chores, { from: '2026-12-07', to: '2026-12-13', timeZone: TZ, nameOf });
    expect(range.map((e) => e.id)).toEqual(['k2']);
  });

  it('searches the task, the person and the note', () => {
    const q = (query: string) => choreHistory(completions, assignments, chores, { query, timeZone: TZ, nameOf }).map((e) => e.id);
    expect(q('baño')).toEqual(['k1']);
    expect(q('mateo')).toEqual(['k2']);
    expect(q('jabon')).toEqual(['k2']);
    expect(q('nada')).toEqual([]);
  });

  it('exports a header and one row per turn, oldest first', () => {
    const entries = choreHistory(completions, assignments, chores, { timeZone: TZ, nameOf });
    const rows = historyExportRows(entries, { header: ['Fecha', 'Hora', 'Tarea', 'Hecha por', 'Estado', 'Nota'], nameOf, late: 'Tarde', onTime: 'A tiempo' });
    expect(rows[0]).toEqual(['Fecha', 'Hora', 'Tarea', 'Hecha por', 'Estado', 'Nota']);
    expect(rows.slice(1).map((r) => r[0])).toEqual(['2026-12-06', '2026-12-13', '2026-12-21']);
    expect(rows[2]).toEqual(['2026-12-13', '21:30', 'Cocina', 'Mateo Ríos', 'A tiempo', 'Con jabón nuevo']);
    expect(rows[3]![4]).toBe('Tarde');
  });
});

describe('what is new notice (v0.7)', () => {
  it('compares versions by number, ignoring -beta', () => {
    expect(compareVersions('0.6.0', '0.7.0')).toBeLessThan(0);
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('0.7.0-beta', '0.7.0')).toBe(0);
  });

  it('shows once after an update, never to someone brand new or after going back', () => {
    expect(shouldShowWhatsNew('0.6.0', '0.7.0', null)).toBe(true);
    expect(shouldShowWhatsNew('0.7.0', '0.7.0', null)).toBe(false);
    expect(shouldShowWhatsNew('0.8.0', '0.7.0', null)).toBe(false);
    // came from 0.6 (no version stored yet): sees it, also next to the guide card
    expect(shouldShowWhatsNew(null, '0.7.0', 'card')).toBe(true);
    expect(shouldShowWhatsNew(null, '0.7.0', null)).toBe(true);
    // first time ever: the quick guide, not the notice
    expect(shouldShowWhatsNew(null, '0.7.0', 'tour')).toBe(false);
  });
});

describe('starter chores for a new apartment (v0.7)', () => {
  const text = (k: string) => ({ title: k.toUpperCase(), description: `${k}…` });

  it('creates the chosen ones in a fixed order with growing rotation offsets', () => {
    const inputs = starterChoreInputs(['trash', 'kitchen'], text);
    expect(inputs.map((i) => i.title)).toEqual(['KITCHEN', 'TRASH']);
    expect(inputs.map((i) => i.rotation_offset)).toEqual([0, 1]);
    expect(inputs[1]).toMatchObject({ frequency: 'twice_weekly', effort: 1, rotation_mode: 'weekly', category_id: null });
  });

  it('offers kitchen, bathrooms and trash; none chosen creates nothing', () => {
    expect(STARTER_CHORES).toEqual(['kitchen', 'bathrooms', 'trash']);
    expect(starterChoreInputs([], text)).toEqual([]);
    expect(starterChoreInputs(STARTER_CHORES, text)).toHaveLength(3);
  });
});
