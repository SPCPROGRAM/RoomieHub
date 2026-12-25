import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

const A = '00000000-0000-4000-8000-0000000000a1'; // owner
const B = '00000000-0000-4000-8000-0000000000b1';
const C = '00000000-0000-4000-8000-0000000000c1';
const D = '00000000-0000-4000-8000-0000000000d1'; // outsider

let t: TestDb;
let apt: string;

async function expectError(promise: Promise<unknown>, pattern: RegExp) {
  await expect(promise).rejects.toThrow(pattern);
}

beforeAll(async () => {
  t = await createTestDb();
  for (const [id, name] of [[A, 'Ana'], [B, 'Beto'], [C, 'Caro'], [D, 'Dani']] as const) await t.createUser(id, `${name}@x.co`, name);
  const [row] = await t.as<{ id: string }>(A, `select public.create_apartment('Casa', 'COP') as id`);
  apt = row!.id;
  await t.as(D, `select public.create_apartment('Otra', 'COP')`);
  await t.admin(`insert into apartment_members (apartment_id, user_id) values ($1, $2), ($1, $3)`, [apt, B, C]);
}, 60_000);

async function task(by: string, fields: Record<string, unknown> = {}) {
  const row = { title: 'Sacar la ropa', scheduled_at: '2026-12-21T23:00:00Z', assignee_id: by, ...fields };
  const keys = Object.keys(row);
  const [r] = await t.as<{ id: string }>(
    by,
    `insert into adhoc_tasks (apartment_id, created_by, ${keys.join(', ')}) values ($1, $2, ${keys.map((_, i) => `$${i + 3}`).join(', ')}) returning id`,
    [apt, by, ...Object.values(row)],
  );
  return r!.id;
}

async function pendingTurn(assignee: string) {
  const [chore] = await t.as<{ id: string }>(A, `insert into chores (apartment_id, title) values ($1, 'Lavar loza') returning id`, [apt]);
  const [turn] = await t.as<{ id: string }>(
    A,
    `insert into chore_assignments (apartment_id, chore_id, week_start, rotation_index, assignee_id, original_assignee_id, due_date)
     values ($1, $2, '2026-12-21', 0, $3, $3, '2026-12-23') returning id`,
    [apt, chore!.id, assignee],
  );
  return { chore: chore!.id, turn: turn!.id };
}

describe('adhoc tasks (v0.7)', () => {
  it('has RLS on and keeps tasks inside the household', async () => {
    const [row] = await t.admin<{ rls: boolean }>(`select relrowsecurity as rls from pg_class where relname = 'adhoc_tasks'`);
    expect(row!.rls).toBe(true);
    const id = await task(B);
    expect(await t.as(D, 'select id from adhoc_tasks where id = $1', [id])).toEqual([]);
    await expectError(t.as(D, `insert into adhoc_tasks (apartment_id, created_by, title, scheduled_at) values ($1, $2, 'x', now())`, [apt, D]), /row-level security|foreign key/);
    await expectError(t.as(D, 'select public.complete_adhoc_task($1)', [id]), /not_found/);
  });

  it('never lets anyone pose as the creator or change it later', async () => {
    await expectError(t.as(B, `insert into adhoc_tasks (apartment_id, created_by, title, scheduled_at) values ($1, $2, 'x', now())`, [apt, A]), /row-level security/);
    const id = await task(B);
    await expectError(t.as(B, 'update adhoc_tasks set created_by = $2 where id = $1', [id, A]), /permission denied/);
  });

  it('is only completed through the RPC, which records who and when', async () => {
    const id = await task(B);
    await expectError(t.as(B, `update adhoc_tasks set status = 'done' where id = $1`, [id]), /row-level security/);
    await expectError(t.as(B, 'update adhoc_tasks set done_by = $2 where id = $1', [id, B]), /permission denied/);
    await expectError(t.as(B, `select public.complete_adhoc_task($1, now() - interval '40 days')`, [id]), /invalid_time/);
    await t.as(B, 'select public.complete_adhoc_task($1)', [id]);
    const [row] = await t.admin<{ status: string; done_by: string }>('select status, done_by from adhoc_tasks where id = $1', [id]);
    expect(row).toEqual({ status: 'done', done_by: B });
    await t.as(B, 'select public.complete_adhoc_task($1)', [id]); // idempotent
  });

  it('accepts "ya la hice" earlier today but refuses a time in the future', async () => {
    const id = await task(B);
    await expectError(t.as(B, `select public.complete_adhoc_task($1, now() + interval '1 hour')`, [id]), /invalid_time/);
    await t.as(B, `select public.complete_adhoc_task($1, now() - interval '2 hours')`, [id]);
    const [row] = await t.admin<{ early: boolean }>(`select done_at < now() - interval '1 hour' as early from adhoc_tasks where id = $1`, [id]);
    expect(row!.early).toBe(true);
  });

  it('closes the linked pending turn, credited to whoever did it (a favor)', async () => {
    const { chore, turn } = await pendingTurn(B);
    const id = await task(C, { chore_id: chore, linked_assignment_id: turn, assignee_id: C });
    await t.as(C, 'select public.complete_adhoc_task($1)', [id]);
    const [a] = await t.admin<{ status: string; assignee_id: string }>('select status, assignee_id from chore_assignments where id = $1', [turn]);
    expect(a).toEqual({ status: 'done', assignee_id: B });
    const [c] = await t.admin<{ completed_by: string }>('select completed_by from chore_completions where assignment_id = $1', [turn]);
    expect(c!.completed_by).toBe(C);
  });

  it('makes whoever takes an available task its assignee', async () => {
    const id = await task(A, { assignee_id: null });
    await t.as(C, 'select public.complete_adhoc_task($1)', [id]);
    const [row] = await t.admin<{ assignee_id: string }>('select assignee_id from adhoc_tasks where id = $1', [id]);
    expect(row!.assignee_id).toBe(C);
  });

  it('reopening clears who did it; cancelled tasks cannot be completed', async () => {
    const id = await task(B);
    await t.as(B, 'select public.complete_adhoc_task($1)', [id]);
    await t.as(B, `update adhoc_tasks set status = 'planned' where id = $1`, [id]);
    const [row] = await t.admin<{ done_at: string | null; done_by: string | null }>('select done_at, done_by from adhoc_tasks where id = $1', [id]);
    expect(row).toEqual({ done_at: null, done_by: null });
    await t.as(B, `update adhoc_tasks set status = 'cancelled' where id = $1`, [id]);
    await expectError(t.as(B, 'select public.complete_adhoc_task($1)', [id]), /not_pending/);
  });

  it('only the creator or the owner removes a task', async () => {
    const id = await task(B);
    expect(await t.as(C, 'delete from adhoc_tasks where id = $1 returning id', [id])).toEqual([]);
    expect(await t.as(A, 'delete from adhoc_tasks where id = $1 returning id', [id])).toHaveLength(1);
  });

  it('writes the household activity feed', async () => {
    const id = await task(B, { title: 'Bajar reciclaje' });
    await t.as(B, 'select public.complete_adhoc_task($1)', [id]);
    const logs = await t.admin<{ action: string; actor_id: string }>(`select action, actor_id from activity_logs where entity_type = 'adhoc_task' and entity_id = $1 order by id`, [id]);
    expect(logs).toEqual([
      { action: 'created', actor_id: B },
      { action: 'completed', actor_id: B },
    ]);
  });

  it('anon gets nothing; internal functions are not callable', async () => {
    const [p] = await t.admin<{ sel: boolean; rpc: boolean; log: boolean }>(
      `select has_table_privilege('anon', 'public.adhoc_tasks', 'select') as sel,
              has_function_privilege('anon', 'public.complete_adhoc_task(uuid, timestamptz)', 'execute') as rpc,
              has_function_privilege('authenticated', 'public.log_adhoc_task()', 'execute') as log`,
    );
    expect(p).toEqual({ sel: false, rpc: false, log: false });
  });

  it('adds the notification preference, on by default', async () => {
    const [p] = await t.admin<{ notify_adhoc: boolean }>('select notify_adhoc from profiles where id = $1', [B]);
    expect(p!.notify_adhoc).toBe(true);
  });
});

describe('fairness settings (v0.7)', () => {
  it('adds the settings with safe defaults and bounds', async () => {
    const [r] = await t.admin<{ fairness_weeks: number; fairness_threshold: string; streaks_enabled: boolean }>('select fairness_weeks, fairness_threshold, streaks_enabled from rotation_settings where apartment_id = $1', [apt]);
    expect(r).toEqual({ fairness_weeks: 4, fairness_threshold: '0.25', streaks_enabled: false });
    await t.as(A, 'update rotation_settings set fairness_weeks = 8, fairness_threshold = 0.5, streaks_enabled = true where apartment_id = $1', [apt]);
    await expectError(t.as(A, 'update rotation_settings set fairness_weeks = 3 where apartment_id = $1', [apt]), /check constraint/);
    await expectError(t.as(A, 'update rotation_settings set fairness_threshold = 2 where apartment_id = $1', [apt]), /check constraint|numeric field overflow/);
    expect(await t.as(D, 'update rotation_settings set streaks_enabled = false where apartment_id = $1 returning 1', [apt])).toEqual([]);
    const [p] = await t.admin<{ notify_weekly: boolean }>('select notify_weekly from profiles where id = $1', [B]);
    expect(p!.notify_weekly).toBe(true);
  });
});
