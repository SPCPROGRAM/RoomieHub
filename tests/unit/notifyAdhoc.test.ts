import { describe, expect, it } from 'vitest';
import { buildAdhocNotice, planAdhocSlot, type AdhocSlotTask } from '../../supabase/functions/notify/logic';

const task = (p: Partial<AdhocSlotTask>): AdhocSlotTask => ({
  id: 't1',
  title: 'Sacar la ropa',
  assignee_id: 'ana',
  created_by: 'beto',
  scheduled_at: '2026-12-21T23:00:00.000Z',
  created_at: '2026-12-21T12:00:00.000Z',
  member_ids: ['ana', 'beto', 'caro'],
  ...p,
});

/** Simulate the cron every 5 minutes over a span and collect each (user, key) once, like notification_deliveries. */
function runCron(tasks: AdhocSlotTask[], fromISO: string, minutes: number) {
  const delivered = new Set<string>();
  const sends: string[] = [];
  for (let m = 0; m <= minutes; m += 5) {
    const now = new Date(new Date(fromISO).getTime() + m * 60_000 + 7_000); // cron jitter: a few seconds late
    for (const s of planAdhocSlot(tasks, now)) {
      for (const u of s.user_ids) {
        const k = `${u}|${s.key}`;
        if (!delivered.has(k)) {
          delivered.add(k);
          sends.push(`${s.kind}:${u}`);
        }
      }
    }
  }
  return sends;
}

describe('adhoc slot job', () => {
  it('announces at the exact time once, and reminds once an hour later', () => {
    expect(runCron([task({})], '2026-12-21T22:30:00Z', 150)).toEqual(['due:ana', 'reminder:ana']);
  });

  it('sends nothing outside the window', () => {
    expect(planAdhocSlot([task({})], new Date('2026-12-21T22:59:00Z'))).toEqual([]);
    expect(planAdhocSlot([task({})], new Date('2026-12-21T23:07:00Z'))).toEqual([]);
  });

  it('uses the scheduled time in the dedupe key, so a postponed task is announced again', () => {
    const [first] = planAdhocSlot([task({})], new Date('2026-12-21T23:02:00Z'));
    const [later] = planAdhocSlot([task({ scheduled_at: '2026-12-21T23:30:00.000Z' })], new Date('2026-12-21T23:32:00Z'));
    expect(first!.key).toBe('adhoc:t1:2026-12-21T23:00:00.000Z');
    expect(later!.key).toBe('adhoc:t1:2026-12-21T23:30:00.000Z');
  });

  it('sends an available task to everyone but its author', () => {
    const [s] = planAdhocSlot([task({ assignee_id: null })], new Date('2026-12-21T23:01:00Z'));
    expect(s!.user_ids).toEqual(['ana', 'caro']);
  });

  it('does not announce a task you just marked for "now" yourself (the reminder still comes)', () => {
    const mine = task({ assignee_id: 'beto', created_at: '2026-12-21T22:59:30Z' });
    expect(runCron([mine], '2026-12-21T22:55:00Z', 75)).toEqual(['reminder:beto']);
  });

  it('builds the notice with done / snooze buttons in the apartment time', () => {
    const m = buildAdhocNotice({ kind: 'due', task: task({}) }, { user_id: 'ana', locale: 'es' });
    expect(m.title).toBe('Es la hora');
    expect(m.body).toMatch(/^Sacar la ropa · 6:00/);
    expect(m.url).toBe('/?task=t1');
    expect(m.actions?.map((a) => a.action)).toEqual(['done', 'snooze']);
    expect(buildAdhocNotice({ kind: 'reminder', task: task({}) }, { user_id: 'ana', locale: 'en' }).title).toBe('Done yet?');
  });
});

describe('weekly summary push', () => {
  it('sums my turns, the house and who covered mine; silent for empty households', async () => {
    const { buildWeeklySummaries, mondayOf } = await import('../../supabase/functions/notify/logic');
    expect(mondayOf('2026-12-27')).toBe('2026-12-21'); // Sunday
    expect(mondayOf('2026-12-21')).toBe('2026-12-21');
    const turns = [
      { apartment_id: 'h1', assignee_id: 'ana', status: 'done', completed_by: 'ana' },
      { apartment_id: 'h1', assignee_id: 'ana', status: 'done', completed_by: 'beto' },
      { apartment_id: 'h1', assignee_id: 'ana', status: 'pending', completed_by: null },
      { apartment_id: 'h1', assignee_id: 'beto', status: 'done', completed_by: 'beto' },
    ];
    const members = [
      { apartment_id: 'h1', user_id: 'ana' },
      { apartment_id: 'h1', user_id: 'beto' },
      { apartment_id: 'h2', user_id: 'dani' },
    ];
    const m = buildWeeklySummaries(turns, members, [{ user_id: 'ana', locale: 'es' }, { user_id: 'dani', locale: 'es' }], new Map([['beto', 'Beto (demo)']]));
    expect(m.get('ana')).toEqual({ title: 'Tu semana en casa', body: 'Hiciste 2 de 3 turnos · la casa 3/4. Te ayudaron: Beto (1).', url: '/stats', tag: 'weekly' });
    expect(m.has('dani')).toBe(false);
  });
});
