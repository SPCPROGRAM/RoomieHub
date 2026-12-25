import { describe, expect, it } from 'vitest';
import { buildDailyDigest, buildDamageNotice, buildDueReminder, dedupeKey, localDate } from '../../supabase/functions/notify/logic';

const today = '2026-11-26';
const items = [
  { assignee_id: 'ana', chore_title: 'Limpiar baño', due_date: today },
  { assignee_id: 'ana', chore_title: 'Sacar basura', due_date: '2026-11-25' },
  { assignee_id: 'bruno', chore_title: 'Cocina', due_date: '2026-11-28' }, // not due yet
  { assignee_id: 'caro', chore_title: 'Muy vieja', due_date: '2026-11-10' }, // older than 6 days
];
const people = [
  { user_id: 'ana', locale: 'es' as const },
  { user_id: 'bruno', locale: 'es' as const },
  { user_id: 'caro', locale: 'en' as const },
];

describe('notification messages', () => {
  it('uses the Colombian calendar date', () => {
    // 03:00 UTC on the 27th is still the 26th in Bogotá (UTC-5)
    expect(localDate(new Date('2026-11-27T03:00:00Z'))).toBe('2026-11-26');
  });

  it('daily digest: only people with something due today or recently overdue', () => {
    const m = buildDailyDigest(items, people, today);
    expect([...m.keys()]).toEqual(['ana']);
    expect(m.get('ana')).toMatchObject({ title: 'Hoy te toca', body: 'Limpiar baño · Atrasadas: Sacar basura', url: '/chores' });
  });

  it('evening reminder: only chores due today', () => {
    const m = buildDueReminder(items, people, today);
    expect(m.get('ana')?.body).toBe('Antes de terminar el día: Limpiar baño');
    expect(m.has('bruno')).toBe(false);
  });

  it('damage notice goes to everyone except the reporter, in their language', () => {
    const m = buildDamageNotice({ id: 'r1', title: 'Fuga', reported_by: 'ana', priority: 'urgent' }, 'Ana', people);
    expect([...m.keys()]).toEqual(['bruno', 'caro']);
    expect(m.get('bruno')).toMatchObject({ title: 'Daño importante reportado', body: 'Ana: Fuga', url: '/maintenance' });
    expect(m.get('caro')?.title).toBe('Important damage reported');
  });

  it('summarises long lists', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ assignee_id: 'ana', chore_title: `T${i}`, due_date: today }));
    expect(buildDueReminder(many, people, today).get('ana')?.body).toBe('Antes de terminar el día: T0, T1, T2, T3 y 2 más');
  });

  it('builds stable dedupe keys', () => {
    expect(dedupeKey('daily', today)).toBe('daily:2026-11-26');
  });
});

describe('convivencia notices (v0.6)', () => {
  it('a reminder names who sent it and how urgent the turn is', async () => {
    const { buildNudgeNotice } = await import('../../supabase/functions/notify/logic');
    const m = buildNudgeNotice({ id: 'n1', chore_title: 'Limpiar baño', due_date: '2026-12-24' }, 'Valentina', { user_id: 'b', locale: 'es' }, '2026-12-24');
    expect(m).toMatchObject({ title: 'Valentina te recuerda', body: 'Limpiar baño (vence hoy)', url: '/chores' });
    const late = buildNudgeNotice({ id: 'n2', chore_title: 'Dishes', due_date: '2026-12-20' }, 'Ana', { user_id: 'b', locale: 'en' }, '2026-12-24');
    expect(late.body).toBe('Dishes (overdue)');
  });

  it('a cover notice lists the turns in date order, once per person', async () => {
    const { buildCoverNotice } = await import('../../supabase/functions/notify/logic');
    const m = buildCoverNotice(
      [
        { chore_title: 'Sacar basura', due_date: '2026-12-27', absent_name: 'Mateo' },
        { chore_title: 'Limpiar baño', due_date: '2026-12-26', absent_name: 'Mateo' },
      ],
      { user_id: 'b', locale: 'es' },
    );
    expect(m?.title).toBe('Cubres a Mateo');
    expect(m?.body).toBe('Limpiar baño (sáb 26), Sacar basura (dom 27)');
    expect(buildCoverNotice([], { user_id: 'b', locale: 'es' })).toBeNull();
  });
});

describe('weekly summary start (0.7 release)', () => {
  it('stays silent until 2026-12-31 and runs from then on', async () => {
    const { weeklyStarted, WEEKLY_FROM } = await import('../../supabase/functions/notify/logic');
    expect(WEEKLY_FROM).toBe('2026-12-31');
    expect(weeklyStarted('2026-12-27')).toBe(false);
    expect(weeklyStarted('2026-12-31')).toBe(true);
    expect(weeklyStarted('2027-01-03')).toBe(true);
  });
});
