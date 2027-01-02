import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

const A = '00000000-0000-4000-8000-0000000000a6'; // owner
const B = '00000000-0000-4000-8000-0000000000b6'; // member 1
const C = '00000000-0000-4000-8000-0000000000c6'; // member 2
const D = '00000000-0000-4000-8000-0000000000d6'; // outsider

let t: TestDb;
let apt: string;

beforeAll(async () => {
  t = await createTestDb();
  for (const [id, name] of [[A, 'Ana'], [B, 'Beto'], [C, 'Caro'], [D, 'Dani']] as const) await t.createUser(id, `${name}@x.co`, name);
  apt = (await t.as<{ id: string }>(A, `select public.create_apartment('Casa', 'COP') as id`))[0]!.id;
  await t.admin(`insert into apartment_members (apartment_id, user_id) values ($1, $2), ($1, $3)`, [apt, B, C]);
}, 60_000);

async function makeTurn(title: string, assignee: string, dueDate: string) {
  const [chore] = await t.as<{ id: string }>(A, `insert into chores (apartment_id, title) values ($1, $2) returning id`, [apt, title]);
  const [row] = await t.as<{ id: string }>(
    A,
    `insert into chore_assignments (apartment_id, chore_id, week_start, rotation_index, assignee_id, original_assignee_id, due_date)
     values ($1, $2, '2027-01-04', 0, $3, $3, $4) returning id`,
    [apt, chore!.id, assignee, dueDate],
  );
  return row!.id;
}

describe('turn swap requests with confirmation & first-accept-wins (v0.8)', () => {
  it('proposes a swap to two roomies at once without swapping immediately; first accept wins and supersedes the other', async () => {
    const turnA = await makeTurn('Cocinar', A, '2027-01-05');
    const turnB = await makeTurn('Basura', B, '2027-01-06');
    const turnC = await makeTurn('Baño', C, '2027-01-07');

    // A offers swap to both B and C with a reason
    const [reqRow] = await t.as<{ ids: string[] }>(A, `select public.request_swap($1, $2::uuid[], $3) as ids`, [
      turnA,
      [turnB, turnC],
      'Tengo examen temprano',
    ]);
    const ids = reqRow!.ids;
    expect(ids).toHaveLength(2);

    // Turns are NOT swapped yet!
    const before = await t.admin<{ id: string; assignee_id: string }>('select id, assignee_id from chore_assignments where id = any($1::uuid[])', [[turnA, turnB, turnC]]);
    expect(Object.fromEntries(before.map((r) => [r.id, r.assignee_id]))).toEqual({ [turnA]: A, [turnB]: B, [turnC]: C });

    // Outsider cannot see requests
    expect(await t.as(D, 'select id from chore_swap_requests')).toEqual([]);
    // Requester A cannot accept on B's behalf
    await expect(t.as(A, 'select public.respond_swap_request($1, true)', [ids[0]])).rejects.toThrow(/forbidden/);

    // B accepts first
    const [resB] = await t.as<{ res: string }>(B, 'select public.respond_swap_request($1, true) as res', [ids[0]]);
    expect(resB!.res).toBe('accepted');

    // A and B swapped; C untouched
    const after = await t.admin<{ id: string; assignee_id: string }>('select id, assignee_id from chore_assignments where id = any($1::uuid[])', [[turnA, turnB, turnC]]);
    expect(Object.fromEntries(after.map((r) => [r.id, r.assignee_id]))).toEqual({ [turnA]: B, [turnB]: A, [turnC]: C });

    // C's pending request is automatically superseded
    const statuses = await t.admin<{ id: string; status: string; reason: string }>('select id, status, reason from chore_swap_requests where id = any($1::uuid[])', [ids]);
    const byId = Object.fromEntries(statuses.map((s) => [s.id, s]));
    expect(byId[ids[0]!]!.status).toBe('accepted');
    expect(byId[ids[0]!]!.reason).toBe('Tengo examen temprano');
    expect(byId[ids[1]!]!.status).toBe('superseded');

    // If C tries to accept afterwards, it returns already_resolved cleanly without changing turns
    const [resC] = await t.as<{ res: string }>(C, 'select public.respond_swap_request($1, true) as res', [ids[1]]);
    expect(resC!.res).toBe('already_resolved');
  });

  it('rejecting by one roomie leaves the other roomie’s pending request intact, and requester can cancel', async () => {
    const turnA = await makeTurn('Sala', A, '2027-01-05');
    const turnB = await makeTurn('Pisos', B, '2027-01-06');
    const turnC = await makeTurn('Platos', C, '2027-01-07');

    const [reqRow] = await t.as<{ ids: string[] }>(A, `select public.request_swap($1, $2::uuid[], null) as ids`, [turnA, [turnB, turnC]]);
    const ids = reqRow!.ids;
    expect(await t.as<{ res: string }>(B, 'select public.respond_swap_request($1, false) as res', [ids[0]])).toEqual([{ res: 'rejected' }]);

    // C's request is still pending
    const [cRow] = await t.admin<{ status: string }>('select status from chore_swap_requests where id = $1', [ids[1]]);
    expect(cRow!.status).toBe('pending');

    // A cancels C's request
    await t.as(A, 'select public.cancel_swap_request($1)', [ids[1]]);
    const [cAfter] = await t.admin<{ status: string }>('select status from chore_swap_requests where id = $1', [ids[1]]);
    expect(cAfter!.status).toBe('cancelled');
  });
});
