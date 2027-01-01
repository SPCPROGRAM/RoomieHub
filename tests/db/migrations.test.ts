// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';
const D = '00000000-0000-4000-8000-00000000000d'; // outsider with their own apartment
const E = '00000000-0000-4000-8000-00000000000e'; // a fourth person trying to join

let t: TestDb;
let apt: string;
let otherApt: string;
let code: string;

async function expectError(promise: Promise<unknown>, pattern: RegExp) {
  await expect(promise).rejects.toThrow(pattern);
}

beforeAll(async () => {
  t = await createTestDb();
  await t.createUser(A, 'ana@example.test', 'Ana');
  await t.createUser(B, 'bruno@example.test', 'Bruno');
  await t.createUser(C, 'caro@example.test', 'Caro');
  await t.createUser(D, 'dani@example.test', 'Dani');
  await t.createUser(E, 'eva@example.test', 'Eva');
}, 60000);

describe('schema & onboarding', () => {
  it('creates a profile for each new auth user', async () => {
    const rows = await t.admin<{ display_name: string }>('select display_name from profiles order by display_name');
    expect(rows.map((r) => r.display_name)).toEqual(['Ana', 'Bruno', 'Caro', 'Dani', 'Eva']);
  });

  it('creates an apartment with owner membership, rotation settings and default categories', async () => {
    const [row] = await t.as<{ id: string }>(A, `select public.create_apartment('Apto 301') as id`);
    apt = row!.id;
    // v0.7: new apartments start with Finances / Groceries off; these tests use them
    await t.as(A, 'select public.set_apartment_modules($1, true, true)', [apt]);
    const [other] = await t.as<{ id: string }>(D, `select public.create_apartment('Otro apto') as id`);
    otherApt = other!.id;

    const members = await t.admin('select role from apartment_members where apartment_id = $1', [apt]);
    expect(members).toEqual([{ role: 'owner' }]);
    const [rot] = await t.admin<{ member_order: string[] }>('select member_order from rotation_settings where apartment_id = $1', [apt]);
    expect(rot!.member_order).toEqual([A]);
    const cats = await t.admin('select 1 from categories where apartment_id = $1', [apt]);
    expect(cats.length).toBeGreaterThan(5);
  });

  it('lets members create invitations with a secure 10-char code', async () => {
    const [inv] = await t.as<{ code: string }>(A, `insert into invitations (apartment_id) values ($1) returning code`, [apt]);
    code = inv!.code;
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
  });

  it('does not let an outsider read the apartment or its invitations', async () => {
    expect(await t.as(D, 'select * from apartments where id = $1', [apt])).toEqual([]);
    expect(await t.as(D, 'select * from invitations where apartment_id = $1', [apt])).toEqual([]);
  });

  it('previews an invitation with only the apartment name and capacity', async () => {
    const [p] = await t.as<{ apartment_name: string; member_count: number; valid: boolean }>(
      B,
      'select * from public.invitation_preview($1)',
      [code.toLowerCase()],
    );
    expect(p).toMatchObject({ apartment_name: 'Apto 301', member_count: 1, valid: true });
  });

  it('lets the other two roomies join and appends them to the rotation', async () => {
    await t.as(B, 'select public.accept_invitation($1)', [code]);
    await t.as(C, 'select public.accept_invitation($1)', [code]);
    const [rot] = await t.admin<{ member_order: string[] }>('select member_order from rotation_settings where apartment_id = $1', [apt]);
    expect(rot!.member_order).toEqual([A, B, C]);
    const visible = await t.as(C, 'select user_id from apartment_members where apartment_id = $1', [apt]);
    expect(visible).toHaveLength(3);
  });

  it('is idempotent for existing members even after the code is used up', async () => {
    const [row] = await t.as<{ id: string }>(B, 'select public.accept_invitation($1) as id', [code]);
    expect(row!.id).toBe(apt);
  });

  it('rejects a used-up invitation and a full apartment', async () => {
    await expectError(t.as(E, 'select public.accept_invitation($1)', [code]), /invitation_invalid/);
    const [inv] = await t.as<{ code: string }>(A, `insert into invitations (apartment_id) values ($1) returning code`, [apt]);
    await expectError(t.as(E, 'select public.accept_invitation($1)', [inv!.code]), /apartment_full/);
  });

  it('forbids tampering with invitation use counts', async () => {
    await expectError(t.as(A, 'update invitations set uses = 0 where apartment_id = $1', [apt]), /permission denied/);
    await t.as(A, 'update invitations set revoked_at = now() where apartment_id = $1', [apt]);
  });

  it('shows roommates each other profiles but hides outsiders', async () => {
    const names = await t.as<{ display_name: string }>(B, 'select display_name from profiles order by 1');
    expect(names.map((n) => n.display_name)).toEqual(['Ana', 'Bruno', 'Caro']);
  });
});

describe('tenant isolation', () => {
  it('blocks an outsider from inserting into another apartment', async () => {
    await expectError(
      t.as(D, `insert into shopping_items (apartment_id, name) values ($1, 'Leche')`, [apt]),
      /row-level security/,
    );
  });

  it('blocks referencing a chore of another apartment through composite keys', async () => {
    const [chore] = await t.as<{ id: string }>(D, `insert into chores (apartment_id, title) values ($1, 'Ajena') returning id`, [otherApt]);
    await expectError(
      t.as(
        A,
        `insert into chore_assignments (apartment_id, chore_id, week_start, rotation_index, assignee_id, original_assignee_id, due_date)
         values ($1, $2, '2026-11-23', 0, $3, $3, '2026-11-29')`,
        [apt, chore!.id, A],
      ),
      /foreign key/,
    );
  });

  it('blocks assigning a non-member', async () => {
    const [chore] = await t.as<{ id: string }>(A, `insert into chores (apartment_id, title) values ($1, 'Baño') returning id`, [apt]);
    await expectError(
      t.as(
        A,
        `insert into chore_assignments (apartment_id, chore_id, week_start, rotation_index, assignee_id, original_assignee_id, due_date)
         values ($1, $2, '2026-11-23', 0, $3, $3, '2026-11-29')`,
        [apt, chore!.id, D],
      ),
      /foreign key/,
    );
  });

  it('does not let clients write to the activity log', async () => {
    await expectError(
      t.as(A, `insert into activity_logs (apartment_id, entity_type, action) values ($1, 'x', 'y')`, [apt]),
      /permission denied/,
    );
  });
});

describe('finances', () => {
  let expenseId: string;

  it('splits an expense exactly with residue distribution', async () => {
    const [row] = await t.as<{ id: string }>(
      A,
      `select public.create_expense($1, 'Mercado', 100000, $2, '2026-11-20', array[$2, $3, $4]::uuid[]) as id`,
      [apt, A, B, C],
    );
    expenseId = row!.id;
    const shares = await t.as<{ user_id: string; amount: string }>(
      B,
      'select user_id, amount from expense_shares where expense_id = $1 order by amount desc, user_id',
      [expenseId],
    );
    expect(shares.map((s) => Number(s.amount))).toEqual([33334, 33333, 33333]);
    expect(shares[0]!.user_id).toBe(A);
  });

  it('rejects shares that do not add up to the expense amount', async () => {
    // shares have no UPDATE policy: a direct edit silently matches no rows
    await t.as(B, `update expense_shares set amount = amount + 1 where expense_id = $1 and user_id = $2`, [expenseId, B]);
    const [s] = await t.admin<{ amount: string }>('select amount from expense_shares where expense_id = $1 and user_id = $2', [expenseId, B]);
    expect(Number(s!.amount)).toBe(33333);
    await expectError(
      t.as(
        A,
        `with e as (insert into expenses (apartment_id, description, amount, paid_by) values ($1, 'Roto', 900, $2) returning id)
         insert into expense_shares (expense_id, apartment_id, user_id, amount) select id, $1, $2, 100 from e`,
        [apt, A],
      ),
      /expense_shares_mismatch/,
    );
  });

  it('computes balances and settles them without counting settlements as spending', async () => {
    const balances = async () =>
      Object.fromEntries(
        (await t.as<{ user_id: string; balance: string }>(A, 'select user_id, balance from member_balances where apartment_id = $1', [apt])).map(
          (r) => [r.user_id, Number(r.balance)],
        ),
      );
    expect(await balances()).toEqual({ [A]: 66666, [B]: -33333, [C]: -33333 });

    await t.as(B, `insert into settlements (apartment_id, from_user, to_user, amount) values ($1, $2, $3, 33333)`, [apt, B, A]);
    await t.as(C, `insert into settlements (apartment_id, from_user, to_user, amount) values ($1, $2, $3, 33333)`, [apt, C, A]);
    // v0.7: a payment counts once the receiver confirms it
    expect(await balances()).toEqual({ [A]: 66666, [B]: -33333, [C]: -33333 });
    for (const p of await t.as<{ id: string }>(A, `select id from settlements where apartment_id = $1 and status = 'pending'`, [apt])) {
      await t.as(A, 'select public.respond_settlement($1, true)', [p.id]);
    }
    expect(await balances()).toEqual({ [A]: 0, [B]: 0, [C]: 0 });

    const [spent] = await t.as<{ total: string }>(A, 'select sum(amount) total from expenses where apartment_id = $1', [apt]);
    expect(Number(spent!.total)).toBe(100000);
  });

  it('re-splits when an expense is updated', async () => {
    await t.as(A, `select public.update_expense($1, 'Mercado', 1000, $2, '2026-11-20', array[$2, $3]::uuid[])`, [expenseId, B, C]);
    const shares = await t.as<{ amount: string }>(A, 'select amount from expense_shares where expense_id = $1', [expenseId]);
    expect(shares.map((s) => Number(s.amount)).sort()).toEqual([500, 500]);
  });

  it('forbids rewriting who created an expense', async () => {
    await expectError(t.as(B, `update expenses set created_by = $2 where id = $1`, [expenseId, B]), /permission denied/);
  });
});

describe('chores', () => {
  let a1: string;
  let a2: string;

  it('syncs assignment status with completions and logs activity', async () => {
    const [chore] = await t.as<{ id: string }>(A, `insert into chores (apartment_id, title) values ($1, 'Cocina') returning id`, [apt]);
    const [chore2] = await t.as<{ id: string }>(A, `insert into chores (apartment_id, title) values ($1, 'Basura') returning id`, [apt]);
    const insert = `insert into chore_assignments (apartment_id, chore_id, week_start, rotation_index, assignee_id, original_assignee_id, due_date)
                    values ($1, $2, '2026-11-23', 0, $3, $3, '2026-11-29') returning id`;
    [{ id: a1 }] = (await t.as<{ id: string }>(A, insert, [apt, chore!.id, A])) as [{ id: string }];
    [{ id: a2 }] = (await t.as<{ id: string }>(A, insert, [apt, chore2!.id, B])) as [{ id: string }];

    await expectError(t.as(A, insert, [apt, chore!.id, A]), /duplicate key/);

    await t.as(B, `insert into chore_completions (apartment_id, assignment_id) values ($1, $2)`, [apt, a2]);
    const [done] = await t.admin<{ status: string }>('select status from chore_assignments where id = $1', [a2]);
    expect(done!.status).toBe('done');

    await t.as(B, `delete from chore_completions where assignment_id = $1`, [a2]);
    const [undone] = await t.admin<{ status: string }>('select status from chore_assignments where id = $1', [a2]);
    expect(undone!.status).toBe('pending');

    const log = await t.as<{ action: string }>(A, `select action from activity_logs where entity_type = 'chore_completion' order by id`);
    expect(log.map((l) => l.action)).toEqual(['completed', 'uncompleted']);
  });

  it('only lets you record your own completions', async () => {
    await expectError(
      t.as(A, `insert into chore_completions (apartment_id, assignment_id, completed_by) values ($1, $2, $3)`, [apt, a2, B]),
      /row-level security/,
    );
  });

  it('swaps two pending assignments of the same week and keeps the original assignee', async () => {
    await t.as(A, 'select public.swap_assignments($1, $2)', [a1, a2]);
    const rows = await t.admin<{ id: string; assignee_id: string; original_assignee_id: string }>(
      'select id, assignee_id, original_assignee_id from chore_assignments where id in ($1, $2)',
      [a1, a2],
    );
    const r1 = rows.find((r) => r.id === a1)!;
    expect(r1.assignee_id).toBe(B);
    expect(r1.original_assignee_id).toBe(A);
    const swaps = await t.as(A, `select 1 from activity_logs where action = 'swapped'`);
    expect(swaps).toHaveLength(2);
  });
});

describe('calendar, maintenance and membership', () => {
  it('hides private events from roommates', async () => {
    await t.as(A, `insert into calendar_events (apartment_id, title, starts_at, visibility) values ($1, 'Médico', now(), 'private')`, [apt]);
    await t.as(A, `insert into calendar_events (apartment_id, title, starts_at) values ($1, 'Pago arriendo', now())`, [apt]);
    expect(await t.as(B, 'select title from calendar_events')).toEqual([{ title: 'Pago arriendo' }]);
    expect(await t.as(A, 'select title from calendar_events')).toHaveLength(2);
  });

  it('tracks maintenance status changes with resolved timestamps and history', async () => {
    const [r] = await t.as<{ id: string }>(B, `insert into maintenance_reports (apartment_id, title) values ($1, 'Fuga en el lavaplatos') returning id`, [apt]);
    await t.as(A, `update maintenance_reports set status = 'resolved', responsible_id = $2 where id = $1`, [r!.id, A]);
    const [row] = await t.admin<{ resolved_at: string | null }>('select resolved_at from maintenance_reports where id = $1', [r!.id]);
    expect(row!.resolved_at).not.toBeNull();
    const [hist] = await t.as<{ action: string; changes: Record<string, { from: unknown; to: unknown }> }>(
      C,
      `select action, changes from activity_logs where entity_id = $1 and action = 'status_changed'`,
      [r!.id],
    );
    expect(hist!.changes.status).toEqual({ from: 'open', to: 'resolved' });
  });

  it('prevents the owner from leaving while others remain, and keeps history when a member leaves', async () => {
    await expectError(t.as(A, 'select public.leave_apartment($1)', [apt]), /owner_must_transfer/);
    await t.as(C, 'select public.leave_apartment($1)', [apt]);
    expect(await t.as(C, 'select * from expenses where apartment_id = $1', [apt])).toEqual([]);
    const [rot] = await t.admin<{ member_order: string[] }>('select member_order from rotation_settings where apartment_id = $1', [apt]);
    expect(rot!.member_order).toEqual([A, B]);
    // shares that reference C still exist: nothing historical was lost
    const shares = await t.admin('select 1 from expense_shares where user_id = $1', [C]);
    expect(shares.length).toBeGreaterThan(0);
  });

  it('only the owner can rename the apartment', async () => {
    await t.as(B, `update apartments set name = 'Hackeado' where id = $1`, [apt]);
    const [row] = await t.admin<{ name: string }>('select name from apartments where id = $1', [apt]);
    expect(row!.name).toBe('Apto 301');
  });

  it('lets the owner delete the apartment and everything in it', async () => {
    await t.as(D, 'delete from apartments where id = $1', [otherApt]);
    expect(await t.admin('select 1 from chores where apartment_id = $1', [otherApt])).toEqual([]);
  });
});

describe('push notifications', () => {
  const ENDPOINT = 'https://push.example.test/abc';

  it('registers a device through the RPC and keeps it private', async () => {
    await t.as(A, 'select public.save_push_subscription($1, $2, $3, $4)', [ENDPOINT, 'p256', 'authkey', 'Android']);
    expect(await t.as(A, 'select endpoint from push_subscriptions')).toEqual([{ endpoint: ENDPOINT }]);
    expect(await t.as(B, 'select endpoint from push_subscriptions')).toEqual([]);
  });

  it('moves a device to the new user when the same phone subscribes again', async () => {
    await t.as(B, 'select public.save_push_subscription($1, $2, $3, null)', [ENDPOINT, 'p256', 'authkey']);
    const [row] = await t.admin<{ user_id: string }>('select user_id from push_subscriptions where endpoint = $1', [ENDPOINT]);
    expect(row!.user_id).toBe(B);
  });

  it('does not allow writing subscriptions or the delivery log directly', async () => {
    await expectError(t.as(A, `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://x', 'a', 'b')`, [A]), /permission denied/);
    await expectError(t.as(A, `select * from notification_deliveries`), /permission denied/);
  });

  it('lets each person change their own notification preferences', async () => {
    await t.as(A, 'update profiles set notify_daily = false where id = $1', [A]);
    const [p] = await t.admin<{ notify_daily: boolean; notify_due: boolean }>('select notify_daily, notify_due from profiles where id = $1', [A]);
    expect(p).toEqual({ notify_daily: false, notify_due: true });
  });

  it('never blocks a damage report when the notifier is not configured', async () => {
    const [r] = await t.as<{ id: string }>(B, `insert into maintenance_reports (apartment_id, title) values ($1, 'Grieta') returning id`, [apt]);
    expect(r!.id).toBeTruthy();
  });
});
describe('server role (Edge Functions)', () => {
  it('can read and write what the notifier needs (new projects grant nothing by default)', async () => {
    const [p] = await t.admin<Record<string, boolean>>(`
      select has_table_privilege('service_role', 'public.push_subscriptions', 'select,delete,update') as subs,
             has_table_privilege('service_role', 'public.notification_deliveries', 'select,insert') as deliveries,
             has_table_privilege('service_role', 'public.chore_assignments', 'select') as assignments,
             has_table_privilege('service_role', 'public.profiles', 'select') as profiles`);
    expect(p).toEqual({ subs: true, deliveries: true, assignments: true, profiles: true });
  });
});

describe('flexible chore scheduling', () => {
  it('accepts specific days, per-occurrence rotation and a fixed person who is a member', async () => {
    await t.as(A, `insert into chores (apartment_id, title, frequency, schedule_days, rotation_mode) values ($1, 'Cocinar', 'custom_days', '{1,3,5}', 'per_occurrence')`, [apt]);
    await t.as(A, `insert into chores (apartment_id, title, rotation_mode, fixed_assignee_id) values ($1, 'Plantas', 'fixed', $2)`, [apt, B]);
  });

  it('rejects invalid schedules and people who are not members', async () => {
    await expectError(t.as(A, `insert into chores (apartment_id, title, frequency, schedule_days) values ($1, 'X', 'custom_days', '{}')`, [apt]), /chores_schedule_days_check/);
    await expectError(t.as(A, `insert into chores (apartment_id, title, frequency, schedule_days) values ($1, 'X', 'custom_days', '{8}')`, [apt]), /chores_schedule_days_check/);
    await expectError(t.as(A, `insert into chores (apartment_id, title, rotation_mode) values ($1, 'X', 'fixed')`, [apt]), /chores_fixed_assignee_check/);
    await expectError(t.as(A, `insert into chores (apartment_id, title, rotation_mode, fixed_assignee_id) values ($1, 'X', 'fixed', $2)`, [apt, D]), /foreign key/);
  });
});

describe('more roomies (v0.4.0)', () => {
  it('allows households of up to 20 people and invitations for up to 20', async () => {
    await t.as(A, 'update apartments set max_members = 20 where id = $1', [apt]);
    await expectError(t.as(A, 'update apartments set max_members = 21 where id = $1', [apt]), /apartments_max_members_check/);
    await t.as(A, `insert into invitations (apartment_id, max_uses) values ($1, 15)`, [apt]);
    await expectError(t.as(A, `insert into invitations (apartment_id, max_uses) values ($1, 21)`, [apt]), /invitations_max_uses_check/);
  });

  it('gives each person who joins a colour nobody else in the apartment has', async () => {
    const rows = await t.admin<{ avatar_color: string }>(
      `select p.avatar_color from apartment_members m join profiles p on p.id = m.user_id
       where m.apartment_id = $1 and m.left_at is null`,
      [apt],
    );
    expect(rows.length).toBeGreaterThan(1);
    expect(new Set(rows.map((r) => r.avatar_color)).size).toBe(rows.length);
  });

  it('accepts the new colours', async () => {
    await t.as(A, `update profiles set avatar_color = 'emerald' where id = $1`, [A]);
    await expectError(t.as(A, `update profiles set avatar_color = 'gold' where id = $1`, [A]), /profiles_avatar_color_check/);
  });

  it('stores who takes part in a chore (empty = everyone)', async () => {
    const [row] = await t.as<{ participant_ids: string[] }>(
      A,
      `insert into chores (apartment_id, title, participant_ids) values ($1, 'Baño de arriba', $2) returning participant_ids`,
      [apt, [A, B]],
    );
    expect(row!.participant_ids).toEqual([A, B]);
    const [plain] = await t.as<{ participant_ids: string[] }>(A, `insert into chores (apartment_id, title) values ($1, 'Basura') returning participant_ids`, [apt]);
    expect(plain!.participant_ids).toEqual([]);
  });
});

// C left the apartment earlier in this file: A (admin) and B are the members here
describe('away from home (v0.6)', () => {
  it('lets a roomie mark their own absence and everyone in the household see it', async () => {
    await t.as(B, `insert into member_absences (apartment_id, user_id, starts_on, ends_on, note) values ($1, $2, '2026-12-20', '2026-12-27', 'Viaje')`, [apt, B]);
    const seen = await t.as<{ note: string }>(A, 'select note from member_absences where apartment_id = $1', [apt]);
    expect(seen.map((r) => r.note)).toContain('Viaje');
  });

  it('only the admin may mark someone else as away', async () => {
    await expectError(t.as(B, `insert into member_absences (apartment_id, user_id, starts_on, ends_on) values ($1, $2, '2026-12-20', '2026-12-21')`, [apt, A]), /row-level security/);
    await t.as(A, `insert into member_absences (apartment_id, user_id, starts_on, ends_on) values ($1, $2, '2026-12-28', '2026-12-29')`, [apt, B]);
  });

  it('hides absences from outsiders and rejects backwards dates', async () => {
    expect(await t.as(D, 'select * from member_absences where apartment_id = $1', [apt])).toEqual([]);
    await expectError(t.as(B, `insert into member_absences (apartment_id, user_id, starts_on, ends_on) values ($1, $2, '2026-12-20', '2026-12-10')`, [apt, B]), /member_absences_range/);
  });

  it('lets roomies reassign pending turns to whoever covers', async () => {
    const [chore] = await t.as<{ id: string }>(A, `insert into chores (apartment_id, title) values ($1, 'Cubrir turno') returning id`, [apt]);
    const [turn] = await t.as<{ id: string }>(
      A,
      `insert into chore_assignments (apartment_id, chore_id, week_start, rotation_index, assignee_id, original_assignee_id, due_date)
       values ($1, $2, '2026-12-21', 0, $3, $3, '2026-12-23') returning id`,
      [apt, chore!.id, B],
    );
    await t.as(A, 'update chore_assignments set assignee_id = $2 where id = $1', [turn!.id, A]);
    const [row] = await t.admin<{ assignee_id: string; original_assignee_id: string }>('select assignee_id, original_assignee_id from chore_assignments where id = $1', [turn!.id]);
    expect(row).toEqual({ assignee_id: A, original_assignee_id: B });
  });
});

describe('convivencia (v0.6)', () => {
  async function pendingTurn(assignee: string, title: string) {
    const [chore] = await t.as<{ id: string }>(A, `insert into chores (apartment_id, title) values ($1, $2) returning id`, [apt, title]);
    const [turn] = await t.as<{ id: string }>(
      A,
      `insert into chore_assignments (apartment_id, chore_id, week_start, rotation_index, assignee_id, original_assignee_id, due_date)
       values ($1, $2, '2026-12-21', 0, $3, $3, '2026-12-24') returning id`,
      [apt, chore!.id, assignee],
    );
    return turn!.id;
  }

  it('reminds a roomie once per turn and day, and never yourself', async () => {
    const turn = await pendingTurn(B, 'Sacar basura');
    expect(await t.as(A, 'select public.nudge_assignment($1) as r', [turn])).toEqual([{ r: 'sent' }]);
    expect(await t.as(A, 'select public.nudge_assignment($1) as r', [turn])).toEqual([{ r: 'already' }]);
    await expectError(t.as(B, 'select public.nudge_assignment($1)', [turn]), /own_turn/);
    const rows = await t.as<{ sent_by: string; sent_to: string }>(B, 'select sent_by, sent_to from chore_nudges where assignment_id = $1', [turn]);
    expect(rows).toEqual([{ sent_by: A, sent_to: B }]);
  });

  it('keeps reminders inside the household and write-protected', async () => {
    const turn = await pendingTurn(B, 'Lavar loza');
    await expectError(t.as(D, 'select public.nudge_assignment($1)', [turn]), /not_found/);
    expect(await t.as(D, 'select * from chore_nudges')).toEqual([]);
    await expectError(t.as(A, `insert into chore_nudges (apartment_id, assignment_id, sent_to, sent_on) values ($1, $2, $3, '2026-12-24')`, [apt, turn, B]), /permission denied/);
  });

  it('does not remind turns that are already done', async () => {
    const turn = await pendingTurn(B, 'Regar plantas');
    await t.as(B, 'insert into chore_completions (apartment_id, assignment_id) values ($1, $2)', [apt, turn]);
    await expectError(t.as(A, 'select public.nudge_assignment($1)', [turn]), /not_pending/);
  });

  it('passes on only real covers to the cover notice', async () => {
    const covered = await pendingTurn(B, 'Barrer');
    const normal = await pendingTurn(B, 'Trapear');
    await t.as(A, 'update chore_assignments set assignee_id = $2 where id = $1', [covered, A]);
    // B asks: A covers one turn (counts); B's own turn is not a cover
    expect(await t.as(B, 'select public.notify_cover($1::uuid[]) as n', [[covered, normal]])).toEqual([{ n: 1 }]);
    // outsiders get nothing through
    expect(await t.as(D, 'select public.notify_cover($1::uuid[]) as n', [[covered]])).toEqual([{ n: 0 }]);
  });

  it('stores one-off chores with a due date', async () => {
    await t.as(A, `insert into chores (apartment_id, title, frequency, due_on, rotation_mode, fixed_assignee_id) values ($1, 'Comprar bombillo', 'once', '2026-12-26', 'fixed', $2)`, [apt, B]);
    await expectError(t.as(A, `insert into chores (apartment_id, title, frequency) values ($1, 'Sin fecha', 'once')`, [apt]), /chores_once_due_check/);
  });

  it('house board: members add notes, only the author or the admin change them', async () => {
    const [note] = await t.as<{ id: string; created_by: string }>(B, `insert into house_notes (apartment_id, kind, title, body) values ($1, 'wifi', 'Casa301', 'clave123') returning id, created_by`, [apt]);
    expect(note!.created_by).toBe(B);
    expect(await t.as<{ title: string }>(A, 'select title from house_notes where apartment_id = $1', [apt])).toEqual([{ title: 'Casa301' }]);
    expect(await t.as(D, 'select * from house_notes')).toEqual([]);

    const [aNote] = await t.as<{ id: string }>(A, `insert into house_notes (apartment_id, kind, title) values ($1, 'rule', 'Silencio después de las 10') returning id`, [apt]);
    // B cannot edit A's note (RLS hides it from the update) …
    await t.as(B, `update house_notes set title = 'Fiesta' where id = $1`, [aNote!.id]);
    expect(await t.admin<{ title: string }>('select title from house_notes where id = $1', [aNote!.id])).toEqual([{ title: 'Silencio después de las 10' }]);
    // … the admin can edit B's, but nobody can change the author
    await t.as(A, `update house_notes set body = 'nueva' where id = $1`, [note!.id]);
    await expectError(t.as(B, `update house_notes set created_by = $2 where id = $1`, [note!.id, A]), /permission denied/);
    await expectError(t.as(B, `insert into house_notes (apartment_id, kind, title, created_by) values ($1, 'notice', 'Falso', $2)`, [apt, A]), /row-level security/);
  });

  it('compensation: a household setting and settled absences', async () => {
    await t.as(A, 'update rotation_settings set compensate_absences = true where apartment_id = $1', [apt]);
    const [abs] = await t.as<{ id: string }>(B, `insert into member_absences (apartment_id, user_id, starts_on, ends_on) values ($1, $2, '2026-12-01', '2026-12-05') returning id`, [apt, B]);
    await t.as(B, 'update member_absences set settled_at = now() where id = $1', [abs!.id]);
    const [row] = await t.admin<{ settled: boolean }>('select settled_at is not null as settled from member_absences where id = $1', [abs!.id]);
    expect(row!.settled).toBe(true);
  });

  it('new preferences are on by default', async () => {
    const [p] = await t.admin<{ notify_nudge: boolean; notify_cover: boolean }>('select notify_nudge, notify_cover from profiles where id = $1', [B]);
    expect(p).toEqual({ notify_nudge: true, notify_cover: true });
  });
});
