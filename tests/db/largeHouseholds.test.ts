import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

const A = '00000000-0000-4000-8000-0000000000a2'; // owner
const B = '00000000-0000-4000-8000-0000000000b2'; // becomes admin
const C = '00000000-0000-4000-8000-0000000000c2'; // member
const D = '00000000-0000-4000-8000-0000000000d2'; // outsider

let t: TestDb;
let apt: string;
let otherApt: string;

async function expectError(promise: Promise<unknown>, pattern: RegExp) {
  await expect(promise).rejects.toThrow(pattern);
}

beforeAll(async () => {
  t = await createTestDb();
  for (const [id, name] of [[A, 'Ana'], [B, 'Beto'], [C, 'Caro'], [D, 'Dani']] as const) await t.createUser(id, `${name}@x.co`, name);
  apt = (await t.as<{ id: string }>(A, `select public.create_apartment('Casa', 'COP') as id`))[0]!.id;
  otherApt = (await t.as<{ id: string }>(D, `select public.create_apartment('Otra', 'COP') as id`))[0]!.id;
  await t.admin(`insert into apartment_members (apartment_id, user_id) values ($1, $2), ($1, $3)`, [apt, B, C]);
}, 60_000);

async function turn(assignee: string, steps: string[] = []) {
  const [chore] = await t.as<{ id: string }>(A, `insert into chores (apartment_id, title, checklist) values ($1, 'Baño', $2) returning id`, [apt, steps]);
  const [row] = await t.as<{ id: string }>(
    A,
    `insert into chore_assignments (apartment_id, chore_id, week_start, rotation_index, assignee_id, original_assignee_id, due_date)
     values ($1, $2, '2026-12-21', 0, $3, $3, '2026-12-23') returning id`,
    [apt, chore!.id, assignee],
  );
  return row!.id;
}

describe('admins (v0.7)', () => {
  it('only the owner names admins; admins moderate notes and tasks', async () => {
    await expectError(t.as(C, `select public.set_member_role($1, $2, 'admin')`, [apt, C]), /forbidden/);
    await t.as(A, `select public.set_member_role($1, $2, 'admin')`, [apt, B]);
    await expectError(t.as(B, `select public.set_member_role($1, $2, 'admin')`, [apt, C]), /forbidden/);
    await expectError(t.as(A, `select public.set_member_role($1, $2, 'owner')`, [apt, C]), /invalid_role/);
    expect(await t.as(B, 'select public.is_admin($1) as a', [apt])).toEqual([{ a: true }]);
    expect(await t.as(C, 'select public.is_admin($1) as a', [apt])).toEqual([{ a: false }]);

    const [note] = await t.as<{ id: string }>(C, `insert into house_notes (apartment_id, kind, title) values ($1, 'rule', 'No ruido después de las 10') returning id`, [apt]);
    expect(await t.as(B, `update house_notes set title = 'Silencio 10 p. m.' where id = $1 returning id`, [note!.id])).toHaveLength(1);
    const [task] = await t.as<{ id: string }>(C, `insert into adhoc_tasks (apartment_id, created_by, title, scheduled_at) values ($1, $2, 'x', now()) returning id`, [apt, C]);
    expect(await t.as(B, 'delete from adhoc_tasks where id = $1 returning id', [task!.id])).toHaveLength(1);
    // an admin marks another roomie as away; a plain member cannot
    expect(await t.as(B, `insert into member_absences (apartment_id, user_id, starts_on, ends_on) values ($1, $2, '2026-12-28', '2026-12-29') returning id`, [apt, C])).toHaveLength(1);
    await expectError(t.as(C, `insert into member_absences (apartment_id, user_id, starts_on, ends_on) values ($1, $2, '2026-12-28', '2026-12-29')`, [apt, B]), /row-level security/);
  });

  it('a demoted admin loses moderation', async () => {
    await t.as(A, `select public.set_member_role($1, $2, 'member')`, [apt, B]);
    const [note] = await t.as<{ id: string }>(C, `insert into house_notes (apartment_id, kind, title) values ($1, 'rule', 'Regla') returning id`, [apt]);
    expect(await t.as(B, `update house_notes set title = 'x' where id = $1 returning id`, [note!.id])).toEqual([]);
  });
});

describe('offered turns (v0.7)', () => {
  it('lets the assignee offer a turn and someone else take it', async () => {
    const id = await turn(C);
    await expectError(t.as(B, 'select public.offer_assignment($1, true)', [id]), /forbidden/);
    await expectError(t.as(B, 'select public.take_assignment($1)', [id]), /not_pending/); // not offered yet
    await t.as(C, 'select public.offer_assignment($1, true)', [id]);
    await expectError(t.as(C, 'select public.take_assignment($1)', [id]), /own_turn/);
    await expectError(t.as(D, 'select public.take_assignment($1)', [id]), /not_found/);
    await t.as(B, 'select public.take_assignment($1)', [id]);
    const [row] = await t.admin<{ assignee_id: string; offered_by: string; offered_at: string | null; swapped: boolean }>(
      'select assignee_id, offered_by, offered_at, swapped_at is not null as swapped from chore_assignments where id = $1',
      [id],
    );
    expect(row).toEqual({ assignee_id: B, offered_by: C, offered_at: null, swapped: true });
  });

  it('protects the offer columns from direct updates', async () => {
    const id = await turn(C);
    await expectError(t.as(B, 'update chore_assignments set offered_at = now(), offered_by = $2 where id = $1', [id, C]), /forbidden/);
    await expectError(t.as(C, `update chore_assignments set checklist_done = '{0}' where id = $1`, [id]), /forbidden/);
  });

  it('withdraws the offer when the turn changes hands another way', async () => {
    const id = await turn(C);
    await t.as(C, 'select public.offer_assignment($1, true)', [id]);
    await t.as(A, 'update chore_assignments set assignee_id = $2 where id = $1', [id, A]);
    const [row] = await t.admin<{ offered_at: string | null }>('select offered_at from chore_assignments where id = $1', [id]);
    expect(row!.offered_at).toBeNull();
  });
});

describe('checklist and evidence (v0.7)', () => {
  it('ticks checklist steps per turn, within the chore steps', async () => {
    const id = await turn(C, ['Lavamanos', 'Ducha', 'Piso']);
    expect(await t.as(B, 'select public.set_checklist_item($1, 2::smallint, true) as d', [id])).toEqual([{ d: [2] }]);
    expect(await t.as(C, 'select public.set_checklist_item($1, 0::smallint, true) as d', [id])).toEqual([{ d: [0, 2] }]);
    expect(await t.as(C, 'select public.set_checklist_item($1, 2::smallint, false) as d', [id])).toEqual([{ d: [0] }]);
    await expectError(t.as(C, 'select public.set_checklist_item($1, 3::smallint, true)', [id]), /invalid/);
    await expectError(t.as(D, 'select public.set_checklist_item($1, 0::smallint, true)', [id]), /not_found/);
  });

  it('attaches an evidence photo only by whoever completed it, inside the apartment folder', async () => {
    const id = await turn(C);
    await t.as(C, 'insert into chore_completions (apartment_id, assignment_id) values ($1, $2)', [apt, id]);
    await expectError(t.as(B, 'select public.set_completion_photo($1, $2)', [id, `${apt}/x.jpg`]), /forbidden/);
    await expectError(t.as(C, 'select public.set_completion_photo($1, $2)', [id, `${otherApt}/x.jpg`]), /invalid/);
    await t.as(C, 'select public.set_completion_photo($1, $2)', [id, `${apt}/${id}/x.jpg`]);
    const [row] = await t.admin<{ photo_path: string }>('select photo_path from chore_completions where assignment_id = $1', [id]);
    expect(row!.photo_path).toBe(`${apt}/${id}/x.jpg`);
  });
});

describe('comments and reactions (v0.7)', () => {
  it('members comment on things of their household only; authors and admins delete', async () => {
    const id = await turn(C);
    const [c] = await t.as<{ id: string }>(C, `insert into comments (apartment_id, entity_type, entity_id, author_id, body) values ($1, 'assignment', $2, $3, '¿Quién tiene la escoba?') returning id`, [apt, id, C]);
    await expectError(t.as(B, `insert into comments (apartment_id, entity_type, entity_id, author_id, body) values ($1, 'assignment', $2, $3, 'yo')`, [apt, id, C]), /row-level security/);
    // an entity of another household cannot be targeted
    const [report] = await t.as<{ id: string }>(D, `insert into maintenance_reports (apartment_id, title) values ($1, 'Fuga') returning id`, [otherApt]);
    await expectError(t.as(C, `insert into comments (apartment_id, entity_type, entity_id, author_id, body) values ($1, 'report', $2, $3, 'hola')`, [apt, report!.id, C]), /row-level security/);
    expect(await t.as(D, 'select id from comments')).toEqual([]);
    await expectError(t.as(C, `update comments set body = 'editado' where id = $1`, [c!.id]), /permission denied/);
    expect(await t.as(B, 'delete from comments where id = $1 returning id', [c!.id])).toEqual([]);
    await t.as(A, `select public.set_member_role($1, $2, 'admin')`, [apt, B]);
    expect(await t.as(B, 'delete from comments where id = $1 returning id', [c!.id])).toHaveLength(1);
  });

  it('one reaction of each kind per person, removable only by its author', async () => {
    const id = await turn(C);
    const add = (who: string, emoji: string) => t.as(who, `insert into reactions (apartment_id, entity_type, entity_id, user_id, emoji) values ($1, 'assignment', $2, $3, $4)`, [apt, id, who, emoji]);
    await add(B, '👍');
    await add(C, '👍');
    await expectError(add(B, '👍'), /duplicate key/);
    await expectError(add(B, '💩'), /check constraint/);
    expect(await t.as(C, `delete from reactions where entity_id = $1 and user_id = $2 returning emoji`, [id, B])).toEqual([]);
    expect(await t.as(B, `delete from reactions where entity_id = $1 and user_id = $2 returning emoji`, [id, B])).toEqual([{ emoji: '👍' }]);
  });

  it('has RLS on every new table and nothing for anon', async () => {
    const rows = await t.admin<{ relname: string; rls: boolean }>(`select relname, relrowsecurity as rls from pg_class where relname in ('comments', 'reactions') order by 1`);
    expect(rows).toEqual([
      { relname: 'comments', rls: true },
      { relname: 'reactions', rls: true },
    ]);
    const [p] = await t.admin<{ c: boolean; r: boolean }>(`select has_table_privilege('anon', 'public.comments', 'select') as c, has_table_privilege('anon', 'public.reactions', 'select') as r`);
    expect(p).toEqual({ c: false, r: false });
  });
});

describe('performance indexes (v0.7)', () => {
  it('exist and the migration can run again', async () => {
    const names = ['chore_assignments_due_pending_idx', 'chore_assignments_week_all_idx', 'chore_assignments_chore_idx', 'adhoc_tasks_linked_idx', 'adhoc_tasks_chore_idx', 'reactions_apartment_created_idx', 'shopping_items_apartment_created_idx'];
    const rows = await t.admin<{ indexname: string }>(`select indexname from pg_indexes where schemaname = 'public' and indexname = any($1::text[]) order by 1`, [names]);
    expect(rows.map((r) => r.indexname)).toEqual([...names].sort());
    const sql = readFileSync('supabase/migrations/20261227000004_performance_indexes.sql', 'utf8');
    await t.db.exec(sql);
  });
});
