import { describe, expect, it } from 'vitest';
import { coveredTurns, planAbsenceReassignments, planCompensation } from '@/domain/absences';
import { homeNotices, phoneOf, visibleNotes } from '@/domain/board';
import { cycleIndex, generateWeekAssignments, occurrenceWeekdays } from '@/domain/rotation';
import type { Chore, ChoreAssignment, HouseNote, MemberAbsence } from '@/domain/types';
import { turnsForWeek, visibleOneOff } from '@/features/chores/choreActions';

const order = ['ana', 'bruno', 'caro'];
const monday = '2026-12-21';

function chore(id: string, extra: Partial<Chore> = {}): Chore {
  return {
    id,
    apartment_id: 'apt',
    title: id,
    description: null,
    category_id: null,
    frequency: 'weekly',
    due_weekday: 7,
    rotation_offset: 0,
    schedule_days: [],
    rotation_mode: 'weekly',
    fixed_assignee_id: null,
    participant_ids: [],
    effort: 2,
    active: true,
    archived_at: null,
    created_by: null,
    created_at: '2026-11-30T08:00:00Z',
    updated_at: '2026-11-30T08:00:00Z',
    ...extra,
  };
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
    created_at: '2026-12-21T00:00:00Z',
    ...extra,
  };
}

const absence = (user_id: string, starts_on: string, ends_on: string): MemberAbsence => ({
  id: `${user_id}-${starts_on}`,
  apartment_id: 'apt',
  user_id,
  starts_on,
  ends_on,
  note: null,
  created_by: user_id,
  created_at: '2026-12-01T08:00:00Z',
});

describe('one-off tasks', () => {
  const errand = chore('bulb', { frequency: 'once', due_on: '2026-12-24', rotation_mode: 'fixed', fixed_assignee_id: 'bruno' });

  it('happens only in the week of its date, on that day, for the chosen person', () => {
    expect(cycleIndex(errand, monday, '2026-11-30')).toBe(0);
    expect(cycleIndex(errand, '2026-12-28', '2026-11-30')).toBeNull();
    expect(cycleIndex(errand, '2026-12-14', '2026-11-30')).toBeNull();
    expect(occurrenceWeekdays(errand)).toEqual([4]);
    const rows = generateWeekAssignments({ apartmentId: 'apt', weekStart: monday, chores: [errand], rotation: { member_order: order, anchor_week: '2026-11-30' }, existing: [] });
    expect(rows).toEqual([expect.objectContaining({ assignee_id: 'bruno', due_date: '2026-12-24', occurrence: 0 })]);
  });

  it('is generated even when created after its own week started (no dependency on created_at)', () => {
    const late = { ...errand, created_at: '2026-12-24T20:00:00Z' };
    expect(generateWeekAssignments({ apartmentId: 'apt', weekStart: monday, chores: [late], rotation: { member_order: order, anchor_week: '2026-11-30' }, existing: [] })).toHaveLength(1);
  });

  it('stays visible in the current week while overdue, and leaves the catalog a week after being done', () => {
    const chores = new Map([
      ['bulb', errand],
      ['cook', chore('cook')],
    ]);
    const lateErrand = turn('e1', 'bruno', '2026-12-17', { chore_id: 'bulb', week_start: '2026-12-14' });
    const oldWeekly = turn('w1', 'ana', '2026-12-20', { week_start: '2026-12-14' });
    const rows = turnsForWeek([lateErrand, oldWeekly], monday, chores, '2026-12-22');
    expect(rows.map((r) => r.id)).toEqual(['e1']);
    // a past week is shown as it was
    expect(turnsForWeek([lateErrand], '2026-12-14', chores, '2026-12-22').map((r) => r.id)).toEqual(['e1']);

    const doneLongAgo = turn('e2', 'bruno', '2026-12-01', { chore_id: 'bulb', status: 'done', completed_at: '2026-12-01T10:00:00Z' });
    expect(visibleOneOff(errand, [doneLongAgo], '2026-12-22')).toBe(false);
    expect(visibleOneOff(errand, [{ ...doneLongAgo, completed_at: '2026-12-20T10:00:00Z' }], '2026-12-22')).toBe(true);
    expect(visibleOneOff(errand, [], '2026-12-22')).toBe(true);
  });
});

describe('compensation after an absence', () => {
  const away = absence('ana', '2026-12-14', '2026-12-20');
  const chores = [chore('cook'), chore('bath')];
  const everyone = () => order;

  const history = [
    // covered by bruno (done) and by caro (done) while ana was away
    turn('c1', 'bruno', '2026-12-15', { original_assignee_id: 'ana', week_start: '2026-12-14', status: 'done' }),
    turn('c2', 'bruno', '2026-12-17', { original_assignee_id: 'ana', week_start: '2026-12-14', status: 'done' }),
    turn('c3', 'caro', '2026-12-18', { original_assignee_id: 'ana', week_start: '2026-12-14', status: 'done' }),
    // a swap is a deal, not a cover; a cover never done does not count
    turn('s1', 'caro', '2026-12-16', { original_assignee_id: 'ana', week_start: '2026-12-14', status: 'done', swapped_at: '2026-12-10T00:00:00Z' }),
    turn('p1', 'bruno', '2026-12-19', { original_assignee_id: 'ana', week_start: '2026-12-14', status: 'skipped' }),
  ];

  it('counts only covers that were actually done', () => {
    expect(coveredTurns(history, away).map((a) => a.id)).toEqual(['c1', 'c2', 'c3']);
  });

  it('gives back one upcoming turn per covered turn, earliest first', () => {
    const upcoming = [
      turn('b2', 'bruno', '2026-12-26'),
      turn('b1', 'bruno', '2026-12-23'),
      turn('b3', 'bruno', '2026-12-27'),
      turn('k1', 'caro', '2026-12-24'),
      turn('k0', 'caro', '2026-12-21'), // before today: not touched
      turn('kd', 'caro', '2026-12-25', { status: 'done' }),
    ];
    const plan = planCompensation({ absence: away, assignments: [...history, ...upcoming], chores, absences: [away], orderFor: everyone, today: '2026-12-22' });
    expect(plan.coveredBy).toEqual([
      { userId: 'bruno', count: 2 },
      { userId: 'caro', count: 1 },
    ]);
    expect(plan.changes).toEqual([
      { id: 'b1', assignee_id: 'ana' },
      { id: 'b2', assignee_id: 'ana' },
      { id: 'k1', assignee_id: 'ana' },
    ]);
  });

  it('skips chores ana is not part of and days she is away again', () => {
    const upcoming = [turn('x1', 'bruno', '2026-12-23', { chore_id: 'bath' }), turn('x2', 'bruno', '2026-12-28')];
    const again = absence('ana', '2026-12-28', '2026-12-29');
    const plan = planCompensation({
      absence: away,
      assignments: [...history, ...upcoming],
      chores,
      absences: [away, again],
      orderFor: (id) => (id === 'bath' ? ['bruno', 'caro'] : order),
      today: '2026-12-22',
    });
    expect(plan.changes).toEqual([]);
  });

  it('given-back turns are swaps: the absence logic never takes them back', () => {
    const given = turn('g1', 'ana', '2026-12-23', { original_assignee_id: 'bruno', swapped_at: '2026-12-22T10:00:00Z' });
    expect(planAbsenceReassignments({ assignments: [given], chores, absences: [], orderFor: everyone, today: '2026-12-22' })).toEqual([]);
  });
});

describe('house board', () => {
  const note = (id: string, extra: Partial<HouseNote> = {}): HouseNote => ({
    id,
    apartment_id: 'apt',
    kind: 'notice',
    title: id,
    body: null,
    pinned: false,
    expires_on: null,
    created_by: 'ana',
    created_at: `2026-12-1${id.length}T00:00:00Z`,
    updated_at: '2026-12-10T00:00:00Z',
    ...extra,
  });

  it('hides expired notices and puts pinned notes first', () => {
    const notes = [note('a'), note('bb', { pinned: true }), note('ccc', { expires_on: '2026-12-19' }), note('dddd', { expires_on: '2026-12-20' })];
    expect(visibleNotes(notes, '2026-12-20').map((n) => n.id)).toEqual(['bb', 'dddd', 'a']);
  });

  it('the home screen shows only current notices, pinned or ending soonest first', () => {
    const notes = [note('a', { expires_on: '2026-12-30' }), note('bb', { kind: 'rule', pinned: true }), note('ccc', { expires_on: '2026-12-22' }), note('dddd', { pinned: true })];
    expect(homeNotices(notes, '2026-12-20').map((n) => n.id)).toEqual(['dddd', 'ccc', 'a']);
  });

  it('finds a phone number to call in free text', () => {
    expect(phoneOf('Doña Marta · 601 555 0123')).toBe('6015550123');
    expect(phoneOf('+57 300-123-4567 (WhatsApp)')).toBe('+573001234567');
    expect(phoneOf('Arriendo 1.200')).toBeNull();
    expect(phoneOf(null)).toBeNull();
  });
});
