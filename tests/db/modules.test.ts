import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

const A = '00000000-0000-4000-8000-0000000000a6'; // owner
const B = '00000000-0000-4000-8000-0000000000b6'; // admin
const C = '00000000-0000-4000-8000-0000000000c6'; // member
const D = '00000000-0000-4000-8000-0000000000d6'; // outsider
const FILE = 'supabase/migrations/20261227000006_modules.sql';

let t: TestDb;
let oldApt: string; // existed before the release
let newApt: string; // created after it

const flags = (id: string) => t.admin<{ f: boolean; s: boolean }>('select finances_enabled as f, shopping_enabled as s from apartments where id = $1', [id]);
const expense = (who: string, apt: string) =>
  t.as(who, `select public.create_expense($1, 'Arriendo', 300000, $2, '2026-12-20', array[$2, $3]::uuid[]) as id`, [apt, who, A]);
const item = (who: string, apt: string) => t.as(who, `insert into shopping_items (apartment_id, name) values ($1, 'Leche') returning id`, [apt]);

beforeAll(async () => {
  t = await createTestDb();
  for (const [id, name] of [[A, 'Ana'], [B, 'Beto'], [C, 'Caro'], [D, 'Dani']] as const) await t.createUser(id, `${name}@x.co`, name);
  oldApt = (await t.as<{ id: string }>(A, `select public.create_apartment('Casa', 'COP') as id`))[0]!.id;
  // simulate production: the apartment existed, then the release adds the switches
  await t.db.exec(`
    do $$ declare p record; begin
      for p in select policyname, tablename from pg_policies where policyname like '%\\_module\\_%' loop
        execute format('drop policy %I on public.%I', p.policyname, p.tablename);
      end loop;
    end $$;
    alter table public.apartments drop column finances_enabled, drop column shopping_enabled;`);
  await t.db.exec(readFileSync(FILE, 'utf8'));
  await t.admin(`insert into apartment_members (apartment_id, user_id) values ($1, $2), ($1, $3)`, [oldApt, B, C]);
  await t.as(A, `select public.set_member_role($1, $2, 'admin')`, [oldApt, B]);
  newApt = (await t.as<{ id: string }>(A, `select public.create_apartment('Nueva', 'COP') as id`))[0]!.id;
  await t.admin(`insert into apartment_members (apartment_id, user_id) values ($1, $2)`, [newApt, C]);
}, 60_000);

describe('modules per apartment (v0.7)', () => {
  it('existing apartments keep both on; new ones start with both off; re-running changes nothing', async () => {
    expect(await flags(oldApt)).toEqual([{ f: true, s: true }]);
    expect(await flags(newApt)).toEqual([{ f: false, s: false }]);
    await t.db.exec(readFileSync(FILE, 'utf8'));
    expect(await flags(newApt)).toEqual([{ f: false, s: false }]);
    expect(await flags(oldApt)).toEqual([{ f: true, s: true }]);
  });

  it('with the module off a tampered client cannot write, but can still read', async () => {
    await expect(expense(C, newApt)).rejects.toThrow(/row-level security/);
    await expect(item(C, newApt)).rejects.toThrow(/row-level security/);
    await expect(t.as(C, `insert into settlements (apartment_id, from_user, to_user, amount) values ($1, $2, $3, 1000)`, [newApt, C, A])).rejects.toThrow(/row-level security/);
    expect(await t.as(C, 'select count(*)::int as n from expenses where apartment_id = $1', [newApt])).toEqual([{ n: 0 }]);
    // on: works as before
    await expense(C, oldApt);
    await item(C, oldApt);
  });

  it('switching off keeps the data (hidden, not deleted) and blocks changes to it', async () => {
    const [row] = await t.as<{ id: string }>(C, `select id from shopping_items where apartment_id = $1`, [oldApt]);
    await t.as(B, 'select public.set_apartment_modules($1, null, false)', [oldApt]);
    expect(await flags(oldApt)).toEqual([{ f: true, s: false }]);
    await t.as(C, `update shopping_items set status = 'purchased' where id = $1`, [row!.id]);
    await t.as(C, `delete from shopping_items where id = $1`, [row!.id]);
    expect(await t.admin('select status from shopping_items where id = $1', [row!.id])).toEqual([{ status: 'pending' }]);
    await t.as(A, 'select public.set_apartment_modules($1, null, true)', [oldApt]);
    expect(await t.as(C, 'select count(*)::int as n from shopping_items where apartment_id = $1', [oldApt])).toEqual([{ n: 1 }]);
  });

  it('only owner and admins switch modules; anon cannot call the functions', async () => {
    await expect(t.as(C, 'select public.set_apartment_modules($1, true, true)', [newApt])).rejects.toThrow(/forbidden/);
    await expect(t.as(D, 'select public.set_apartment_modules($1, true, true)', [newApt])).rejects.toThrow(/forbidden/);
    await t.as(A, 'select public.set_apartment_modules($1, true, null)', [newApt]);
    expect(await flags(newApt)).toEqual([{ f: true, s: false }]);
    expect(
      await t.admin(`select has_function_privilege('anon', 'public.set_apartment_modules(uuid, boolean, boolean)', 'execute') as a,
                            has_function_privilege('anon', 'public.module_enabled(uuid, text)', 'execute') as b`),
    ).toEqual([{ a: false, b: false }]);
    expect(await t.admin(`select count(*)::int as n from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'apartments'`)).toEqual([{ n: 1 }]);
  });
});
