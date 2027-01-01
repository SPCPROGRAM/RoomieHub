import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

const A = '00000000-0000-4000-8000-0000000000a7';
const B = '00000000-0000-4000-8000-0000000000b7';
const C = '00000000-0000-4000-8000-0000000000c7';
const FILE = 'supabase/migrations/20261227000007_finances.sql';
/** «Today» where the apartment is: due dates follow its time zone, not the server clock. */
const BOGOTA = `(now() at time zone 'America/Bogota')::date`;

let t: TestDb;
let apt: string;

beforeAll(async () => {
  t = await createTestDb();
  for (const [id, name] of [[A, 'Ana'], [B, 'Beto'], [C, 'Caro']] as const) await t.createUser(id, `${name}@x.co`, name);
  apt = (await t.as<{ id: string }>(A, `select public.create_apartment('Casa', 'COP') as id`))[0]!.id;
  await t.admin(`insert into apartment_members (apartment_id, user_id) values ($1, $2), ($1, $3)`, [apt, B, C]);
  await t.as(A, 'select public.set_apartment_modules($1, true, true)', [apt]);
}, 60_000);

const split = (amount: number, mode: string, users: string[], weights: number[] | null) =>
  t.as<{ user_id: string; amount: string }>(A, 'select user_id, amount from public.split_weighted($1, $2, $3::uuid[], $4::bigint[])', [amount, mode, users, weights]);

describe('finances (v0.7)', () => {
  it('splits by exact amounts, percentages and parts, always adding up to the total', async () => {
    expect((await split(100, 'exact', [A, B], [70, 30])).map((r) => Number(r.amount))).toEqual([70, 30]);
    await expect(split(100, 'exact', [A, B], [70, 20])).rejects.toThrow(/split_sum_mismatch/);
    // 33.33 % each of 100: one peso left over goes to the largest remainder, ties by order
    expect((await split(100, 'percent', [A, B, C], [3334, 3333, 3333])).map((r) => Number(r.amount))).toEqual([34, 33, 33]);
    await expect(split(100, 'percent', [A, B], [5000, 4000])).rejects.toThrow(/split_sum_mismatch/);
    // 2 parts for the big room
    expect((await split(100001, 'shares', [A, B, C], [2, 1, 1])).map((r) => Number(r.amount))).toEqual([50001, 25000, 25000]);
    await expect(split(100, 'shares', [A, B], [0, 1])).rejects.toThrow(/invalid_split/);
    await expect(split(100, 'equal', [A, A], null)).rejects.toThrow(/participants_duplicated/);
  });

  it('creates and edits an expense with a flexible split (shares remember what was entered)', async () => {
    const [{ id }] = (await t.as<{ id: string }>(A, `select public.create_expense_split($1, 'Arriendo', 1000000, $2, '2026-12-01', 'shares', $3::uuid[], $4::bigint[]) as id`, [apt, A, [A, B, C], [2, 1, 1]])) as [{ id: string }];
    const shares = await t.admin<{ amount: string; weight: string }>('select amount, weight from expense_shares where expense_id = $1 order by amount desc', [id]);
    expect(shares.map((s) => [Number(s.amount), Number(s.weight)])).toEqual([[500000, 2], [250000, 1], [250000, 1]]);
    await t.as(B, `select public.update_expense_split($1, 'Arriendo', 1000000, $2, '2026-12-01', 'exact', $3::uuid[], $4::bigint[])`, [id, A, [A, B], [600000, 400000]]);
    expect(await t.admin('select split_mode from expenses where id = $1', [id])).toEqual([{ split_mode: 'exact' }]);
  });

  it('recurring expenses: created once per due date, in order, and pausable', async () => {
    const [{ id }] = (await t.as<{ id: string }>(
      A,
      `insert into recurring_expenses (apartment_id, description, amount, paid_by, participants, frequency, anchor_on, next_on)
       values ($1, 'Internet', 90000, $2, $3::uuid[], 'weekly', ${BOGOTA} - 14, ${BOGOTA}) returning id`,
      [apt, A, [A, B, C]],
    )) as [{ id: string }];
    expect(await t.as(B, 'select public.generate_recurring_expenses($1) as n', [apt])).toEqual([{ n: 3 }]); // -14, -7, today
    expect(await t.as(C, 'select public.generate_recurring_expenses($1) as n', [apt])).toEqual([{ n: 0 }]);
    const rows = await t.admin<{ n: number }>('select count(*)::int as n from expenses where recurring_id = $1', [id]);
    expect(rows).toEqual([{ n: 3 }]);
    // a member cannot fake the schedule; pausing stops it
    await t.as(B, 'update recurring_expenses set next_on = current_date - 100, cycles = 0, paused = true where id = $1', [id]);
    expect(await t.admin(`select cycles, paused, next_on = ${BOGOTA} + 7 as on_track from recurring_expenses where id = $1`, [id])).toEqual([{ cycles: 3, paused: true, on_track: true }]);
    await expect(
      t.as(A, `insert into recurring_expenses (apartment_id, description, amount, paid_by, participants, weights, split_mode, frequency, anchor_on, next_on)
               values ($1, 'Mal', 100, $2, $3::uuid[], $4::bigint[], 'percent', 'monthly', current_date, current_date)`, [apt, A, [A, B], [5000, 4000]]),
    ).rejects.toThrow(/split_sum_mismatch/);
  });

  it('payments wait for the receiver; only confirmed ones move balances', async () => {
    const before = await t.as<{ balance: string }>(B, 'select balance from member_balances where apartment_id = $1 and user_id = $2', [apt, B]);
    const [{ id }] = (await t.as<{ id: string; status: string }>(B, `insert into settlements (apartment_id, from_user, to_user, amount, status) values ($1, $2, $3, 5000, 'confirmed') returning id, status`, [apt, B, A])) as unknown as [{ id: string }];
    expect(await t.admin('select status from settlements where id = $1', [id])).toEqual([{ status: 'pending' }]);
    expect(await t.as(B, 'select balance from member_balances where apartment_id = $1 and user_id = $2', [apt, B])).toEqual(before);
    await expect(t.as(B, 'select public.respond_settlement($1, true)', [id])).rejects.toThrow(/forbidden/);
    await t.as(A, 'select public.respond_settlement($1, true)', [id]);
    const after = await t.as<{ balance: string }>(B, 'select balance from member_balances where apartment_id = $1 and user_id = $2', [apt, B]);
    expect(Number(after[0]!.balance) - Number(before[0]!.balance)).toBe(5000);
    await expect(t.as(A, 'select public.respond_settlement($1, false)', [id])).rejects.toThrow(/not_pending/);
    // the receiver noting a payment is confirmed at once
    const [own] = await t.as<{ status: string }>(A, `insert into settlements (apartment_id, from_user, to_user, amount) values ($1, $2, $3, 100) returning status`, [apt, C, A]);
    expect(own!.status).toBe('confirmed');
  });

  it('budgets per category; anon gets nothing; re-running the migration is harmless', async () => {
    await t.as(A, `update categories set monthly_budget = 300000 where apartment_id = $1 and scope = 'expense'`, [apt]);
    await t.db.exec(readFileSync(FILE, 'utf8'));
    expect(await t.admin(`select count(*)::int as n from categories where apartment_id = $1 and monthly_budget = 300000`, [apt])).not.toEqual([{ n: 0 }]);
    expect(
      await t.admin(`select has_table_privilege('anon', 'public.recurring_expenses', 'select') as t,
                            has_function_privilege('anon', 'public.respond_settlement(uuid, boolean)', 'execute') as r,
                            has_function_privilege('anon', 'public.generate_recurring_expenses(uuid)', 'execute') as g`),
    ).toEqual([{ t: false, r: false, g: false }]);
  });
});
