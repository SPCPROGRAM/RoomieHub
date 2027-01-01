import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

const OLD = '00000000-0000-4000-8000-0000000000a5'; // already used RoomieHub before the guide
const NEW = '00000000-0000-4000-8000-0000000000b5'; // signs up after it
const FILE = 'supabase/migrations/20261227000005_onboarding.sql';

let t: TestDb;

beforeAll(async () => {
  t = await createTestDb();
  await t.createUser(OLD, 'old@x.co', 'Old');
  // simulate the release: the column appears now, with OLD already registered
  await t.db.exec('alter table public.profiles drop constraint if exists profiles_onboarding_version_check; alter table public.profiles drop column onboarding_version;');
  await t.db.exec(readFileSync(FILE, 'utf8'));
  await t.createUser(NEW, 'new@x.co', 'New');
}, 60_000);

const state = (id: string) => t.admin<{ v: number | null; at: string | null }>('select onboarding_version as v, onboarding_completed_at as at from profiles where id = $1', [id]);

describe('onboarding (v0.7)', () => {
  it('existing people get the offer (0), new ones the full guide (null); re-running changes nothing', async () => {
    expect(await state(OLD)).toEqual([{ v: 0, at: null }]);
    expect(await state(NEW)).toEqual([{ v: null, at: null }]);
    await t.db.exec(readFileSync(FILE, 'utf8'));
    expect(await state(NEW)).toEqual([{ v: null, at: null }]);
  });

  it('each person marks only their own guide as seen', async () => {
    await t.as(NEW, `update profiles set onboarding_completed_at = now(), onboarding_version = 1 where id = $1`, [NEW]);
    expect((await state(NEW))[0]!.v).toBe(1);
    await t.as(NEW, `update profiles set onboarding_version = 1 where id = $1`, [OLD]);
    expect((await state(OLD))[0]!.v).toBe(0);
    await expect(t.as(NEW, `update profiles set onboarding_version = -1 where id = $1`, [NEW])).rejects.toThrow(/onboarding_version_check/);
  });
});
