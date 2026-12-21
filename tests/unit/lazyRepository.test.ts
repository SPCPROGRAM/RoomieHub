import { describe, expect, it, vi } from 'vitest';
import { createLazyRepository } from '@/services/lazyRepository';
import type { Repository } from '@/services/repository';

/** A fake implementation that records calls and uses `this` like a real class. */
class Fake {
  readonly mode = 'demo' as const;
  calls: string[] = [];
  listeners = new Set<() => void>();
  user = 'nobody';
  signInAs(id: string) {
    this.calls.push(`signIn:${id}`);
    this.user = id;
  }
  async getSession() {
    this.calls.push('getSession');
    return { id: this.user, email: null };
  }
  onAuthChange(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

function deferredFake() {
  const fake = new Fake();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const load = vi.fn(async () => {
    await gate;
    return fake as unknown as Repository;
  });
  return { fake, load, release };
}

describe('lazy repository', () => {
  it('loads once, keeps the call order and the implementation as `this`', async () => {
    const { fake, load, release } = deferredFake();
    const repo = createLazyRepository('demo', load);
    expect(repo.mode).toBe('demo');
    const signIn = (repo as unknown as Fake).signInAs('ana');
    const session = repo.getSession();
    release();
    await signIn;
    expect(await session).toEqual({ id: 'ana', email: null });
    expect(fake.calls).toEqual(['signIn:ana', 'getSession']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('registers listeners once loaded, and an early unsubscribe wins', async () => {
    const { fake, load, release } = deferredFake();
    const repo = createLazyRepository('demo', load);
    const kept = vi.fn();
    const dropped = vi.fn();
    repo.onAuthChange(kept);
    const off = repo.onAuthChange(dropped);
    off();
    release();
    await repo.ready();
    await Promise.resolve();
    expect([...fake.listeners]).toEqual([kept]);
  });

  it('is not mistaken for a promise and surfaces a failed download on each call', async () => {
    const repo = createLazyRepository('supabase', () => Promise.reject(new Error('offline')));
    expect(await Promise.resolve(repo)).toBe(repo);
    await expect(repo.getSession()).rejects.toThrow('offline');
  });
});
