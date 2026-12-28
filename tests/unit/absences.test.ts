import { describe, expect, it } from 'vitest';
import {
  activeAbsences,
  coverFor,
  coveredTurns,
  houseOccupancyFrom,
  isAway,
  isAwayInWeek,
  isEmptyHouseOn,
  isSoloOn,
  planAbsenceReassignments,
  planCompensation,
} from '@/domain/absences';
import { detectRepetitions, generateWeekAssignments } from '@/domain/rotation';
import type { Chore, ChoreAssignment, MemberAbsence } from '@/domain/types';

const order = ['ana', 'bruno', 'caro'];
const monday = '2026-12-14';

function chore(id: string, extra: Partial<Chore> = {}): Chore {
  return {
    id,
    apartment_id: 'apt',
    title: id,
    description: null,
    category_id: null,
    frequency: 'daily',
    due_weekday: 7,
    rotation_offset: 0,
    schedule_days: [],
    rotation_mode: 'per_occurrence',
    fixed_assignee_id: null,
    participant_ids: [],
    effort: 2,
    active: true,
    archived_at: null,
    created_by: null,
    created_at: '2026-12-14T08:00:00Z',
    updated_at: '2026-12-14T08:00:00Z',
    ...extra,
  };
}

function absence(user_id: string, starts_on: string, ends_on: string, id = `${user_id}-${starts_on}`): MemberAbsence {
  return { id, apartment_id: 'apt', user_id, starts_on, ends_on, note: null, created_by: user_id, created_at: '2026-12-13T08:00:00Z' };
}

function turn(id: string, assignee: string, due: string, extra: Partial<ChoreAssignment> = {}): ChoreAssignment {
  return {
    id,
    apartment_id: 'apt',
    chore_id: 'cook',
    week_start: monday,
    occurrence: 0,
    rotation_index: 0,
    assignee_id: assignee,
    original_assignee_id: assignee,
    due_date: due,
    status: 'pending',
    completed_at: null,
    swapped_at: null,
    created_at: '2026-12-14T08:00:00Z',
    ...extra,
  };
}

describe('away from home', () => {
  it('knows who is away on a day (both ends included)', () => {
    const list = [absence('bruno', '2026-12-16', '2026-12-18')];
    expect(isAway(list, 'bruno', '2026-12-15')).toBe(false);
    expect(isAway(list, 'bruno', '2026-12-16')).toBe(true);
    expect(isAway(list, 'bruno', '2026-12-18')).toBe(true);
    expect(isAway(list, 'bruno', '2026-12-19')).toBe(false);
    expect(isAway(list, 'ana', '2026-12-17')).toBe(false);
    expect(isAway(undefined, 'bruno', '2026-12-17')).toBe(false);
  });

  it('gives the turn to the next person at home, skipping others who are away too', () => {
    expect(coverFor(order, 'bruno', '2026-12-17', [absence('bruno', '2026-12-16', '2026-12-18')])).toBe('caro');
    expect(coverFor(order, 'bruno', '2026-12-17', [absence('bruno', '2026-12-16', '2026-12-18'), absence('caro', '2026-12-17', '2026-12-17')])).toBe('ana');
    expect(coverFor(order, 'caro', '2026-12-17', [absence('caro', '2026-12-17', '2026-12-17')])).toBe('ana');
    // everybody away: nobody can cover
    expect(coverFor(order, 'ana', '2026-12-17', order.map((u) => absence(u, '2026-12-17', '2026-12-17')))).toBeNull();
  });

  it('generates a week where an absent roomie never gets a turn, and remembers whose turn it was', () => {
    const rows = generateWeekAssignments({
      apartmentId: 'apt',
      weekStart: monday,
      chores: [chore('cook')],
      rotation: { member_order: order, anchor_week: monday },
      existing: [],
      absences: [absence('bruno', '2026-12-14', '2026-12-20')],
    });
    expect(rows).toHaveLength(7);
    expect(rows.some((r) => r.assignee_id === 'bruno')).toBe(false);
    const covered = rows.filter((r) => r.original_assignee_id === 'bruno');
    expect(covered.length).toBeGreaterThan(0);
    expect(covered.every((r) => r.assignee_id === 'caro')).toBe(true);
    // without the absence the same days would have been Bruno's
    const normal = generateWeekAssignments({ apartmentId: 'apt', weekStart: monday, chores: [chore('cook')], rotation: { member_order: order, anchor_week: monday }, existing: [] });
    expect(normal.filter((r) => r.assignee_id === 'bruno').map((r) => r.due_date)).toEqual(covered.map((r) => r.due_date));
  });

  it('reorganizes pending turns when someone goes away, and gives them back when they return', () => {
    const chores = [chore('cook')];
    const base = [
      turn('t1', 'bruno', '2026-12-16'),
      turn('t2', 'bruno', '2026-12-17', { status: 'done', completed_at: '2026-12-17T10:00:00Z' }),
      turn('t3', 'bruno', '2026-12-12'), // in the past: left alone
      turn('t4', 'ana', '2026-12-16'),
    ];
    const away = [absence('bruno', '2026-12-15', '2026-12-20')];
    const plan = planAbsenceReassignments({ assignments: base, chores, absences: away, orderFor: () => order, today: '2026-12-15' });
    expect(plan).toEqual([{ id: 't1', assignee_id: 'caro' }]);

    // Caro now covers t1; Bruno comes back (absence removed) → the pending turn is his again
    const covering = base.map((a) => (a.id === 't1' ? { ...a, assignee_id: 'caro' } : a));
    expect(planAbsenceReassignments({ assignments: covering, chores, absences: [], orderFor: () => order, today: '2026-12-15' })).toEqual([{ id: 't1', assignee_id: 'bruno' }]);
  });

  it('never undoes a swap the roomies agreed on', () => {
    const swapped = [turn('t1', 'caro', '2026-12-16', { original_assignee_id: 'bruno', swapped_at: '2026-12-14T09:00:00Z' })];
    expect(planAbsenceReassignments({ assignments: swapped, chores: [chore('cook')], absences: [], orderFor: () => order, today: '2026-12-15' })).toEqual([]);
  });

  it('lists current and upcoming absences, soonest first', () => {
    const list = [absence('caro', '2026-12-28', '2026-12-30'), absence('ana', '2026-12-01', '2026-12-05'), absence('bruno', '2026-12-14', '2026-12-20')];
    expect(activeAbsences(list, '2026-12-15').map((a) => a.user_id)).toEqual(['bruno', 'caro']);
  });

  it('detects solo-at-home and empty-house periods across overlapping and chained absences', () => {
    const away = [
      absence('bruno', '2026-12-28', '2027-01-07'),
      absence('caro', '2026-12-28', '2027-01-03'),
      absence('caro', '2027-01-04', '2027-01-07', 'caro-2'),
    ];
    expect(isSoloOn(order, away, '2026-12-28')).toBe(true);
    expect(isEmptyHouseOn(order, away, '2026-12-28')).toBe(false);
    expect(houseOccupancyFrom(order, away, '2026-12-28')).toEqual({ kind: 'solo', userId: 'ana', endsOn: '2027-01-07' });

    // a 1-member apartment is never considered "solo due to absences"
    expect(isSoloOn(['ana'], [], '2026-12-28')).toBe(false);
    expect(houseOccupancyFrom(['ana'], [], '2026-12-28')).toEqual({ kind: 'normal' });

    // if Ana also leaves on Jan 2–4, solo ends on Jan 1 and Jan 2–4 is empty house
    const allAway = [...away, absence('ana', '2027-01-02', '2027-01-04')];
    expect(houseOccupancyFrom(order, allAway, '2026-12-28')).toEqual({ kind: 'solo', userId: 'ana', endsOn: '2027-01-01' });
    expect(isEmptyHouseOn(order, allAway, '2027-01-02')).toBe(true);
    expect(houseOccupancyFrom(order, allAway, '2027-01-02')).toEqual({ kind: 'empty', endsOn: '2027-01-04' });
  });

  it('excludes solo-at-home turns from coveredTurns and compensation', () => {
    const awayBruno = absence('bruno', '2026-12-14', '2026-12-20');
    const awayCaro = absence('caro', '2026-12-17', '2026-12-20'); // Dec 17..20 Ana is alone!
    const allAbsences = [awayBruno, awayCaro];
    const history = [
      // Dec 15: Caro is home (not solo) -> counts as coverage
      turn('c1', 'ana', '2026-12-15', { original_assignee_id: 'bruno', status: 'done', completed_at: '2026-12-15T12:00:00Z' }),
      // Dec 18: Caro is also away (Ana is alone) -> does NOT count as coverage
      turn('c2', 'ana', '2026-12-18', { original_assignee_id: 'bruno', status: 'done', completed_at: '2026-12-18T12:00:00Z' }),
    ];
    expect(coveredTurns(history, awayBruno, { absences: allAbsences, memberIds: order }).map((a) => a.id)).toEqual(['c1']);

    const upcoming = [
      turn('u1', 'ana', '2026-12-22', { week_start: '2026-12-21' }),
      turn('u2', 'ana', '2026-12-23', { week_start: '2026-12-21' }),
    ];
    const plan = planCompensation({
      absence: awayBruno,
      assignments: [...history, ...upcoming],
      chores: [chore('cook')],
      absences: allAbsences,
      orderFor: () => order,
      today: '2026-12-21',
      memberIds: order,
    });
    expect(plan.coveredBy).toEqual([{ userId: 'ana', count: 1 }]);
    expect(plan.changes).toEqual([{ id: 'u1', assignee_id: 'bruno' }]);
  });

  it('ignores absence covers and solo days when detecting repetitions', () => {
    const away = [absence('bruno', '2026-12-14', '2027-01-03'), absence('caro', '2026-12-14', '2027-01-03')];
    const turns = [
      turn('w1', 'ana', '2026-12-14', { week_start: '2026-12-14', original_assignee_id: 'ana' }),
      turn('w2', 'ana', '2026-12-21', { week_start: '2026-12-21', original_assignee_id: 'bruno' }),
      turn('w3', 'ana', '2026-12-28', { week_start: '2026-12-28', original_assignee_id: 'caro' }),
    ];
    expect(detectRepetitions(turns, 3, { absences: away, memberIds: order })).toEqual([]);
  });

  it('checks whether a member is away in a viewed week', () => {
    const away = [absence('bruno', '2026-12-28', '2027-01-07')];
    // current week (2026-12-28..2027-01-03): checks today
    expect(isAwayInWeek(away, 'bruno', '2026-12-28', '2026-12-28')).toBe(true);
    expect(isAwayInWeek(away, 'ana', '2026-12-28', '2026-12-28')).toBe(false);
    // future week (2027-01-04..2027-01-10): away only part of the week -> false
    expect(isAwayInWeek(away, 'bruno', '2027-01-04', '2026-12-28')).toBe(false);
    // full future week away -> true
    const fullWeek = [absence('bruno', '2027-01-04', '2027-01-10')];
    expect(isAwayInWeek(fullWeek, 'bruno', '2027-01-04', '2026-12-28')).toBe(true);
  });
});
