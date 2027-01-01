import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

const A = '00000000-0000-4000-8000-0000000000a5'; // owner
const B = '00000000-0000-4000-8000-0000000000b5'; // member
const C = '00000000-0000-4000-8000-0000000000c5'; // member
const D = '00000000-0000-4000-8000-0000000000d5'; // outsider

let t: TestDb;
let apt: string;

async function expectError(promise: Promise<unknown>, pattern: RegExp) {
  await expect(promise).rejects.toThrow(pattern);
}

beforeAll(async () => {
  t = await createTestDb();
  for (const [id, name] of [[A, 'Ana'], [B, 'Beto'], [C, 'Caro'], [D, 'Dani']] as const) await t.createUser(id, `${name}@x.co`, name);
  apt = (await t.as<{ id: string }>(A, `select public.create_apartment('Casa', 'COP') as id`))[0]!.id;
  await t.admin(`insert into apartment_members (apartment_id, user_id) values ($1, $2), ($1, $3)`, [apt, B, C]);
}, 60_000);

async function makeTurn(assignee: string) {
  const [chore] = await t.as<{ id: string }>(A, `insert into chores (apartment_id, title) values ($1, 'Cocina') returning id`, [apt]);
  const [row] = await t.as<{ id: string }>(
    A,
    `insert into chore_assignments (apartment_id, chore_id, week_start, rotation_index, assignee_id, original_assignee_id, due_date)
     values ($1, $2, '2026-12-28', 0, $3, $3, '2026-12-30') returning id`,
    [apt, chore!.id, assignee],
  );
  return row!.id;
}

describe('favor forgive & attribution (v0.7.1)', () => {
  it('lets a member mark another roomie’s turn as done by the assignee (no favor) or by themselves', async () => {
    const t1 = await makeTurn(B);
    // A records that B did B's own turn
    await t.as(A, 'select public.complete_assignment_for($1, $2, null)', [t1, B]);
    const [c1] = await t.admin<{ completed_by: string }>('select completed_by from chore_completions where assignment_id = $1', [t1]);
    expect(c1!.completed_by).toBe(B);

    // Cannot attribute B's turn to an unrelated third member C
    const t2 = await makeTurn(B);
    await expectError(t.as(A, 'select public.complete_assignment_for($1, $2, null)', [t2, C]), /forbidden/);
    // Outsider cannot touch it
    await expectError(t.as(D, 'select public.complete_assignment_for($1, $2, null)', [t2, B]), /not_found/);
  });

  it('lets the creditor or an admin forgive favors, and blocks debtors and outsiders', async () => {
    const t1 = await makeTurn(B);
    const t2 = await makeTurn(B);
    // C completes B's turns (C is creditor, B is debtor)
    await t.as(C, 'insert into chore_completions (apartment_id, assignment_id) values ($1, $2), ($1, $3)', [apt, t1, t2]);

    // Debtor B cannot forgive their own debt
    await expectError(t.as(B, 'select public.forgive_favors($1::uuid[])', [[t1]]), /forbidden/);
    // Outsider D cannot forgive
    await expectError(t.as(D, 'select public.forgive_favors($1::uuid[])', [[t1]]), /not_found/);

    // Creditor C forgives t1
    expect(await t.as<{ n: number }>(C, 'select public.forgive_favors($1::uuid[]) as n', [[t1]])).toEqual([{ n: 1 }]);
    // Idempotent if called again
    expect(await t.as<{ n: number }>(C, 'select public.forgive_favors($1::uuid[]) as n', [[t1]])).toEqual([{ n: 0 }]);

    // Admin A can forgive t2
    expect(await t.as<{ n: number }>(A, 'select public.forgive_favors($1::uuid[]) as n', [[t2]])).toEqual([{ n: 1 }]);
    const rows = await t.admin<{ forgiven: boolean }>('select forgiven_at is not null as forgiven from chore_completions where assignment_id = any($1::uuid[])', [[t1, t2]]);
    expect(rows).toEqual([{ forgiven: true }, { forgiven: true }]);
  });
});
