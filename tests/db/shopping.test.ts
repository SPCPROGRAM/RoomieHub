import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

const A = '00000000-0000-4000-8000-0000000000a8';
const B = '00000000-0000-4000-8000-0000000000b8';
const X = '00000000-0000-4000-8000-0000000000e8'; // not a member
const FILE = 'supabase/migrations/20261227000008_shopping.sql';

let t: TestDb;
let apt: string;

beforeAll(async () => {
  t = await createTestDb();
  for (const [id, name] of [[A, 'Ana'], [B, 'Beto'], [X, 'Xavi']] as const) await t.createUser(id, `${name}@x.co`, name);
  apt = (await t.as<{ id: string }>(A, `select public.create_apartment('Casa', 'COP') as id`))[0]!.id;
  await t.admin(`insert into apartment_members (apartment_id, user_id) values ($1, $2)`, [apt, B]);
  await t.as(A, 'select public.set_apartment_modules($1, true, true)', [apt]);
}, 60_000);

const bought = async (name: string, owner: string | null = null) =>
  (
    await t.as<{ id: string }>(
      A,
      `insert into shopping_items (apartment_id, name, owner_id, status, purchased_by, purchased_at) values ($1, $2, $3, 'purchased', $4, now()) returning id`,
      [apt, name, owner, A],
    )
  )[0]!.id;

const convert = (who: string, items: string[], amount = 30000) =>
  t.as<{ id: string }>(who, `select public.shopping_to_expense($1, $2::uuid[], 'Mercado', $3, $4, $5::uuid[]) as id`, [apt, items, amount, who, [A, B]]);

describe('Mercado (v0.7)', () => {
  it('turns purchases into one expense, only once', async () => {
    const milk = await bought('Leche', B);
    const rice = await bought('Arroz');
    const [{ id }] = (await convert(A, [milk, rice])) as [{ id: string }];
    expect(await t.admin('select count(*)::int as n from shopping_items where expense_id = $1', [id])).toEqual([{ n: 2 }]);
    const shares = await t.admin<{ amount: string }>('select amount from expense_shares where expense_id = $1', [id]);
    expect(shares.reduce((s, r) => s + Number(r.amount), 0)).toBe(30000);
    // the same purchase can't be counted twice
    await expect(convert(B, [milk])).rejects.toThrow(/already_converted/);
    // and nobody links it by hand
    const eggs = await bought('Huevos');
    await expect(t.as(B, 'update shopping_items set expense_id = $1 where id = $2', [id, eggs])).rejects.toThrow(/invalid_link/);
    // deleting the expense frees the purchases again
    await t.as(A, 'delete from expenses where id = $1', [id]);
    expect(await t.admin('select count(*)::int as n from shopping_items where id = any($1::uuid[]) and expense_id is null', [[milk, rice]])).toEqual([{ n: 2 }]);
  });

  it('pending items and other apartments are refused; Finanzas off blocks the conversion', async () => {
    const [{ id: pending }] = (await t.as<{ id: string }>(A, `insert into shopping_items (apartment_id, name) values ($1, 'Pan') returning id`, [apt])) as [{ id: string }];
    await expect(convert(A, [pending])).rejects.toThrow(/already_converted/);
    const coffee = await bought('Café');
    await expect(convert(X, [coffee])).rejects.toThrow();
    await t.as(A, 'select public.set_apartment_modules($1, false, null)', [apt]);
    await expect(convert(A, [coffee])).rejects.toThrow(/row-level security/);
    await t.as(A, 'select public.set_apartment_modules($1, true, null)', [apt]);
  });

  it('templates: members only, with the module on', async () => {
    const items = JSON.stringify([{ name: 'Arroz', quantity: 2, unit: 'kg' }]);
    await t.as(B, `insert into shopping_templates (apartment_id, name, items) values ($1, 'Despensa mensual', $2::jsonb)`, [apt, items]);
    expect(await t.as(A, 'select name from shopping_templates where apartment_id = $1', [apt])).toEqual([{ name: 'Despensa mensual' }]);
    expect(await t.as(X, 'select name from shopping_templates where apartment_id = $1', [apt])).toEqual([]);
    await expect(t.as(X, `insert into shopping_templates (apartment_id, name) values ($1, 'Mía')`, [apt])).rejects.toThrow(/row-level security|violates/);
    await t.as(A, 'select public.set_apartment_modules($1, null, false)', [apt]);
    await expect(t.as(A, `insert into shopping_templates (apartment_id, name) values ($1, 'Aseo')`, [apt])).rejects.toThrow(/row-level security/);
    await t.as(A, 'select public.set_apartment_modules($1, null, true)', [apt]);
  });

  it('can run again without errors (idempotent)', async () => {
    await t.db.exec(readFileSync(FILE, 'utf8'));
    await t.db.exec(readFileSync(FILE, 'utf8'));
    expect(await t.admin(`select count(*)::int as n from pg_constraint where conname in ('shopping_items_owner_fk', 'shopping_items_expense_fk')`)).toEqual([{ n: 2 }]);
  });
});
