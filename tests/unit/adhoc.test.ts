import { describe, expect, it } from 'vitest';
import {
  choreSuggestions,
  conflictsWith,
  displayStatus,
  doneCountByMember,
  isFavor,
  myTasksToday,
  nextTask,
  overdueTasks,
  quickTimes,
  snoozedTime,
  suggestLink,
} from '@/domain/adhoc';
import { dateInZone, timeInZone, zonedTimeToISO } from '@/domain/dates';
import type { AdhocTask, Chore, ChoreAssignment } from '@/domain/types';

const TZ = 'America/Bogota';
const ME = 'u-me';
const SOFI = 'u-sofi';

function task(p: Partial<AdhocTask>): AdhocTask {
  return {
    id: p.id ?? Math.random().toString(36).slice(2),
    apartment_id: 'apt',
    chore_id: null,
    title: 'Sacar la ropa',
    assignee_id: ME,
    created_by: ME,
    scheduled_at: '2026-12-21T23:00:00.000Z', // 18:00 Bogotá
    status: 'planned',
    started_at: null,
    done_at: null,
    done_by: null,
    duration_min: null,
    note: null,
    photo_paths: [],
    linked_assignment_id: null,
    created_at: '2026-12-21T12:00:00.000Z',
    updated_at: '2026-12-21T12:00:00.000Z',
    ...p,
  };
}

const chore = (p: Partial<Chore>) => ({ id: 'c1', title: 'Lavar loza', archived_at: null, active: true, ...p }) as Chore;
const turn = (p: Partial<ChoreAssignment>) =>
  ({ id: 'a1', chore_id: 'c1', status: 'pending', assignee_id: ME, original_assignee_id: ME, due_date: '2026-12-23', week_start: '2026-12-21', ...p }) as ChoreAssignment;

describe('time zones', () => {
  it('converts wall-clock times in the apartment zone, whatever the phone zone', () => {
    expect(zonedTimeToISO('2026-12-21', '18:00', TZ)).toBe('2026-12-21T23:00:00.000Z');
    expect(zonedTimeToISO('2026-12-21', '21:30', TZ)).toBe('2026-12-22T02:30:00.000Z');
    expect(zonedTimeToISO('2026-07-01', '09:00', 'Europe/Madrid')).toBe('2026-07-01T07:00:00.000Z'); // summer time
    expect(dateInZone('2026-12-22T02:30:00Z', TZ)).toBe('2026-12-21'); // still Monday in Bogotá
    expect(timeInZone('2026-12-22T02:30:00Z', TZ)).toBe('21:30');
  });
});

describe('quick times', () => {
  it('offers now, in 30 minutes and today 6 p.m.', () => {
    const q = quickTimes(new Date('2026-12-21T15:10:42Z'), TZ); // 10:10 Bogotá
    expect(q.now).toBe('2026-12-21T15:10:00.000Z');
    expect(q.in30).toBe('2026-12-21T15:40:00.000Z');
    expect(q.evening).toBe('2026-12-21T23:00:00.000Z');
    expect(q.eveningIsTomorrow).toBe(false);
  });

  it('moves "6 p.m." to tomorrow once it is past', () => {
    const q = quickTimes(new Date('2026-12-22T00:30:00Z'), TZ); // 19:30 Bogotá
    expect(q.evening).toBe('2026-12-22T23:00:00.000Z');
    expect(q.eveningIsTomorrow).toBe(true);
  });
});

describe('lifecycle display', () => {
  const t = task({ scheduled_at: '2026-12-21T23:00:00Z' });
  it('is planned, then due, then unconfirmed after an hour', () => {
    expect(displayStatus(t, new Date('2026-12-21T22:00:00Z'))).toBe('planned');
    expect(displayStatus(t, new Date('2026-12-21T23:20:00Z'))).toBe('due');
    expect(displayStatus(t, new Date('2026-12-22T00:01:00Z'))).toBe('unconfirmed');
    expect(displayStatus({ ...t, status: 'done' }, new Date('2026-12-22T05:00:00Z'))).toBe('done');
  });

  it('snoozes 30 minutes from now when already due', () => {
    expect(snoozedTime(t, new Date('2026-12-21T23:10:20Z'))).toBe('2026-12-21T23:40:00.000Z');
    expect(snoozedTime(t, new Date('2026-12-21T20:00:00Z'))).toBe('2026-12-21T23:30:00.000Z');
  });
});

describe('lists', () => {
  const now = new Date('2026-12-21T15:00:00Z'); // Monday 10:00 Bogotá
  const tasks = [
    task({ id: 'late-night', scheduled_at: '2026-12-22T03:00:00Z' }), // Monday 22:00 Bogotá
    task({ id: 'morning', scheduled_at: '2026-12-21T14:00:00Z' }),
    task({ id: 'available', assignee_id: null, scheduled_at: '2026-12-21T20:00:00Z' }),
    task({ id: 'sofi', assignee_id: SOFI }),
    task({ id: 'cancelled', status: 'cancelled' }),
    task({ id: 'yesterday', scheduled_at: '2026-12-20T23:00:00Z' }),
  ];

  it('shows my tasks and available ones for today in apartment time, in order', () => {
    expect(myTasksToday(tasks, ME, now, TZ).map((t) => t.id)).toEqual(['morning', 'available', 'late-night']);
  });

  it('keeps unconfirmed tasks of earlier days visible', () => {
    expect(overdueTasks(tasks, ME, now, TZ).map((t) => t.id)).toEqual(['yesterday']);
  });

  it('picks the next task (not one long past)', () => {
    expect(nextTask(tasks, ME, now)?.id).toBe('morning'); // 1 hour ago: still the current one
    expect(nextTask(tasks, ME, new Date('2026-12-21T16:00:01Z'))?.id).toBe('late-night');
  });
});

describe('conflicts', () => {
  const existing = [task({ id: 'x', scheduled_at: '2026-12-21T23:00:00Z', duration_min: 60 }), task({ id: 'y', assignee_id: SOFI })];
  it('warns about overlapping open tasks of the same person', () => {
    expect(conflictsWith({ assignee_id: ME, scheduled_at: '2026-12-21T23:30:00Z' }, existing).map((t) => t.id)).toEqual(['x']);
    expect(conflictsWith({ assignee_id: ME, scheduled_at: '2026-12-22T00:00:00Z' }, existing)).toEqual([]);
    expect(conflictsWith({ assignee_id: null, scheduled_at: '2026-12-21T23:00:00Z' }, existing)).toEqual([]);
    expect(conflictsWith({ id: 'x', assignee_id: ME, scheduled_at: '2026-12-21T23:00:00Z' }, existing)).toEqual([]);
  });
});

describe('autocomplete and turn link', () => {
  const chores = [chore({ id: 'c1', title: 'Lavar loza' }), chore({ id: 'c2', title: 'Lavar baño' }), chore({ id: 'c3', title: 'Sacar basura', archived_at: '2026-01-01' })];

  it('suggests matching chores, accents and case ignored', () => {
    expect(choreSuggestions(chores, 'LAVAR').map((c) => c.id)).toEqual(['c2', 'c1']);
    expect(choreSuggestions(chores, 'bano').map((c) => c.id)).toEqual(['c2']);
    expect(choreSuggestions(chores, 'basura')).toEqual([]);
    expect(choreSuggestions(chores, 'l')).toEqual([]);
  });

  it('links a pending turn of the same chore this week, mine first', () => {
    const turns = [turn({ id: 'sofi-turn', assignee_id: SOFI, due_date: '2026-12-22' }), turn({ id: 'my-turn', due_date: '2026-12-25' }), turn({ id: 'next-week', due_date: '2026-12-29' })];
    const input = { chore_id: null, title: 'lavar  LOZA', assignee_id: ME, scheduled_at: '2026-12-21T23:00:00Z' };
    expect(suggestLink(input, turns, chores, [], TZ)?.id).toBe('my-turn');
    expect(suggestLink({ ...input, assignee_id: 'other' }, turns, chores, [], TZ)?.id).toBe('sofi-turn');
    // already linked to another open task: not offered twice
    expect(suggestLink(input, turns, chores, [task({ linked_assignment_id: 'my-turn' })], TZ)?.id).toBe('sofi-turn');
    expect(suggestLink({ ...input, title: 'Pasear al perro' }, turns, chores, [], TZ)).toBeNull();
  });

  it('counts a favor when the turn belonged to someone else', () => {
    const turns = [turn({ id: 'a1', assignee_id: SOFI })];
    expect(isFavor(task({ status: 'done', done_by: ME, linked_assignment_id: 'a1' }), turns)).toBe(true);
    expect(isFavor(task({ status: 'done', done_by: SOFI, linked_assignment_id: 'a1' }), turns)).toBe(false);
    expect(isFavor(task({ status: 'planned', linked_assignment_id: 'a1' }), turns)).toBe(false);
  });
});

describe('stats', () => {
  it('counts done tasks per person by apartment day', () => {
    const tasks = [
      task({ status: 'done', done_by: ME, done_at: '2026-12-22T03:00:00Z' }), // Monday night in Bogotá
      task({ status: 'done', done_by: ME, done_at: '2026-12-23T15:00:00Z' }),
      task({ status: 'done', done_by: SOFI, done_at: '2026-12-21T15:00:00Z' }),
      task({ status: 'planned' }),
    ];
    const counts = doneCountByMember(tasks, '2026-12-21', '2026-12-21', TZ);
    expect(Object.fromEntries(counts)).toEqual({ [ME]: 1, [SOFI]: 1 });
  });
});
