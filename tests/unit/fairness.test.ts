import { describe, expect, it } from 'vitest';
import { achievements, fairLoad, favorDebts, favorEvents, weeklyStreak, weekSummary } from '@/domain/stats';
import type { ChoreAssignment } from '@/domain/types';

const ANA = 'a';
const BETO = 'b';
const CARO = 'c';

let n = 0;
const turn = (p: Partial<ChoreAssignment>) =>
  ({ id: `t${++n}`, chore_id: 'c1', assignee_id: ANA, status: 'done', due_date: '2026-12-16', week_start: '2026-12-14', ...p }) as ChoreAssignment;

describe('favors', () => {
  it('nets favors between two people and ignores your own turns', () => {
    const a1 = turn({ assignee_id: BETO }); // Ana did Beto's turn
    const a2 = turn({ assignee_id: BETO }); // again
    const a3 = turn({ assignee_id: ANA }); // Beto did Ana's
    const a4 = turn({ assignee_id: CARO }); // Caro did her own
    const debts = favorDebts(
      [a1, a2, a3, a4],
      [
        { assignment_id: a1.id, completed_by: ANA },
        { assignment_id: a2.id, completed_by: ANA },
        { assignment_id: a3.id, completed_by: BETO },
        { assignment_id: a4.id, completed_by: CARO },
      ],
      '2026-12-01',
    );
    expect(debts).toEqual([{ debtor: BETO, creditor: ANA, turns: 1 }]);
  });

  it('only counts done turns inside the window', () => {
    const old = turn({ assignee_id: BETO, due_date: '2026-10-01' });
    const pending = turn({ assignee_id: BETO, status: 'pending' });
    expect(favorDebts([old, pending], [{ assignment_id: old.id, completed_by: ANA }, { assignment_id: pending.id, completed_by: ANA }], '2026-12-01')).toEqual([]);
  });

  it('a turn offered and taken by someone else is a favor to whoever offered it', () => {
    const taken = turn({ assignee_id: ANA, offered_by: BETO }); // Beto offered it, Ana took and did it
    const own = turn({ assignee_id: CARO, offered_by: CARO }); // offered, nobody took it, Caro did it
    expect(
      favorDebts([taken, own], [{ assignment_id: taken.id, completed_by: ANA }, { assignment_id: own.id, completed_by: CARO }], '2026-12-01'),
    ).toEqual([{ debtor: BETO, creditor: ANA, turns: 1 }]);
  });

  it('excludes forgiven favors and home-alone days, and lists detail reasons', () => {
    const a1 = turn({ chore_id: 'kitchen', assignee_id: BETO, due_date: '2026-12-16' });
    const a2 = turn({ chore_id: 'bath', assignee_id: ANA, offered_by: BETO, due_date: '2026-12-17' });
    const a3 = turn({ chore_id: 'trash', assignee_id: BETO, due_date: '2026-12-28' }); // solo day
    const absences = [
      { user_id: BETO, starts_on: '2026-12-28', ends_on: '2026-12-30' },
      { user_id: CARO, starts_on: '2026-12-28', ends_on: '2026-12-30' },
    ];
    const comps = [
      { assignment_id: a1.id, completed_by: ANA, completed_at: '2026-12-16T12:00:00Z', forgiven_at: '2026-12-20T00:00:00Z' },
      { assignment_id: a2.id, completed_by: ANA, completed_at: '2026-12-17T12:00:00Z', forgiven_at: null },
      { assignment_id: a3.id, completed_by: ANA, completed_at: '2026-12-28T12:00:00Z', forgiven_at: null },
    ];
    const events = favorEvents([a1, a2, a3], comps, '2026-12-01', { absences, memberIds: [ANA, BETO, CARO] });
    expect(events).toEqual([
      {
        assignmentId: a2.id,
        choreId: 'bath',
        dueDate: '2026-12-17',
        completedAt: '2026-12-17T12:00:00Z',
        helpedId: BETO,
        helperId: ANA,
        reason: 'offered',
      },
    ]);
    expect(favorDebts([a1, a2, a3], comps, '2026-12-01', { absences, memberIds: [ANA, BETO, CARO] })).toEqual([
      { debtor: BETO, creditor: ANA, turns: 1 },
    ]);
  });
});

describe('fair load', () => {
  const efforts = new Map([['heavy', 3], ['light', 1]]);
  const window = { from: '2026-11-23', to: '2026-12-20', threshold: 0.25, efforts, timeZone: 'America/Bogota' };

  it('weights by effort and flags who carries too much or too little', () => {
    const t1 = turn({ chore_id: 'heavy', assignee_id: ANA });
    const t2 = turn({ chore_id: 'heavy', assignee_id: ANA });
    const t3 = turn({ chore_id: 'light', assignee_id: BETO });
    const t4 = turn({ chore_id: 'light', assignee_id: CARO });
    const t5 = turn({ chore_id: 'heavy', assignee_id: CARO });
    const result = fairLoad({
      ...window,
      memberIds: [ANA, BETO, CARO],
      assignments: [t1, t2, t3, t4, t5],
      completions: [t1, t2, t3, t4, t5].map((t) => ({ assignment_id: t.id, completed_by: t.assignee_id })),
    });
    // total 11, share 3.67: Ana 6 (over), Beto 1 (under), Caro 4 (fair)
    expect(result.map((r) => [r.userId, r.load, r.status])).toEqual([
      [ANA, 6, 'over'],
      [BETO, 1, 'under'],
      [CARO, 4, 'fair'],
    ]);
  });

  it('credits whoever did the turn and counts timed tasks by duration', () => {
    const t1 = turn({ chore_id: 'light', assignee_id: BETO });
    const result = fairLoad({
      ...window,
      memberIds: [ANA, BETO],
      assignments: [t1],
      completions: [{ assignment_id: t1.id, completed_by: ANA }],
      adhoc: [
        { status: 'done', done_by: BETO, done_at: '2026-12-10T15:00:00Z', duration_min: 60 },
        { status: 'done', done_by: BETO, done_at: '2026-12-21T03:00:00Z', duration_min: null }, // still Dec 20 in Bogotá
        { status: 'planned', done_by: null, done_at: null, duration_min: 30 },
      ],
    });
    expect(result.map((r) => r.load)).toEqual([1, 3]);
  });

  it('is fair when nothing was done', () => {
    expect(fairLoad({ ...window, memberIds: [ANA, BETO], assignments: [], completions: [] }).every((r) => r.status === 'fair' && r.score === 1)).toBe(true);
  });
});

describe('streaks and achievements', () => {
  it('counts full weeks in a row; the current week only once complete', () => {
    const turns = [
      turn({ week_start: '2026-11-23' }),
      turn({ week_start: '2026-11-30', status: 'pending' }), // broke it
      turn({ week_start: '2026-12-07' }),
      turn({ week_start: '2026-12-14' }),
      turn({ week_start: '2026-12-21', status: 'pending' }), // this week, in progress
    ];
    expect(weeklyStreak(turns, ANA, '2026-12-22')).toBe(2);
    expect(weeklyStreak(turns, BETO, '2026-12-22')).toBe(0);
  });

  it('gives milestones', () => {
    expect(achievements({ doneTurns: 12, streak: 4, favorsGiven: 1 })).toEqual(['first_turn', 'ten_turns', 'streak_4']);
    expect(achievements({ doneTurns: 0, streak: 0, favorsGiven: 0 })).toEqual([]);
  });
});

describe('weekly summary', () => {
  it('sums my week, the house and who helped', () => {
    const w = '2026-12-14';
    const a = turn({ week_start: w, assignee_id: ANA });
    const b = turn({ week_start: w, assignee_id: ANA, status: 'pending' });
    const c = turn({ week_start: w, assignee_id: BETO });
    const d = turn({ week_start: w, assignee_id: CARO, status: 'skipped' });
    const s = weekSummary([a, b, c, d], [{ assignment_id: a.id, completed_by: ANA }, { assignment_id: c.id, completed_by: CARO }], w, ANA);
    expect(s).toEqual({ myDone: 1, myDue: 2, houseDone: 2, houseDue: 3, helpers: [{ userId: CARO, favors: 1 }] });
  });
});
