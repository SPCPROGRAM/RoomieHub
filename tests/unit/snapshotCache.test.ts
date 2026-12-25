import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@/domain/types';
import { createSnapshotCache, type KeyValueStore } from '@/services/snapshotCache';

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k),
    set: async (k, v) => void data.set(k, v),
    clear: async (prefix) => {
      for (const k of [...data.keys()]) if (k.startsWith(prefix)) data.delete(k);
    },
  };
}

const snap = (aptId: string) =>
  ({ apartment: { id: aptId, name: 'Apto' }, invitations: [{ id: 'secret-code' }], chores: [], fetchedAt: '2026-12-20T10:00:00Z' }) as unknown as Snapshot;

describe('snapshot cache', () => {
  it('keeps one copy per person and apartment, without invitation codes', async () => {
    const store = memoryStore();
    const cache = createSnapshotCache(store);
    await cache.save('u1', snap('a1'));
    await cache.save('u2', snap('a1'));
    const back = await cache.load('u1', 'a1');
    expect(back?.apartment.id).toBe('a1');
    expect(back?.invitations).toEqual([]);
    expect([...store.data.values()].some((v) => v.includes('secret-code'))).toBe(false);
    expect(await cache.load('u1', 'other')).toBeNull();
    expect(store.data.size).toBe(2);
  });

  it('moves copies saved by older versions (localStorage) into the new store once', async () => {
    const store = memoryStore();
    const legacy = memoryStore();
    legacy.data.set('rh.snapshot.u1.a1', JSON.stringify({ apartment: { id: 'a1' }, chores: [] }));
    const cache = createSnapshotCache(store, legacy);
    expect((await cache.load('u1', 'a1'))?.apartment.id).toBe('a1');
    expect(legacy.data.size).toBe(0);
    expect(store.data.has('rh.snapshot.u1.a1')).toBe(true);
  });

  it('clears everything on sign-out and survives broken data or a failing store', async () => {
    const store = memoryStore();
    const legacy = memoryStore();
    const cache = createSnapshotCache(store, legacy);
    await cache.save('u1', snap('a1'));
    legacy.data.set('rh.snapshot.u1.a2', '{}');
    await cache.clear();
    expect(store.data.size + legacy.data.size).toBe(0);

    store.data.set('rh.snapshot.u1.a1', '{not json');
    expect(await cache.load('u1', 'a1')).toBeNull();
    const failing: KeyValueStore = { get: () => Promise.reject(new Error('x')), set: () => Promise.reject(new Error('full')), clear: () => Promise.reject(new Error('x')) };
    const broken = createSnapshotCache(failing);
    await expect(broken.save('u1', snap('a1'))).resolves.toBeUndefined();
    await expect(broken.load('u1', 'a1')).resolves.toBeNull();
    await expect(broken.clear()).resolves.toBeUndefined();
  });
});

describe('IndexedDB store', () => {
  it('reads, writes and clears by prefix', async () => {
    const fake = await import('fake-indexeddb');
    Object.assign(globalThis, { indexedDB: fake.indexedDB, IDBKeyRange: fake.IDBKeyRange });
    const { idbStore } = await import('@/services/snapshotCache');
    const store = idbStore();
    await store.set('rh.snapshot.u1.a1', 'one');
    await store.set('rh.snapshot.u1.a2', 'two');
    await store.set('rh.other', 'keep');
    expect(await store.get('rh.snapshot.u1.a1')).toBe('one');
    expect(await store.get('missing')).toBeUndefined();
    await store.clear('rh.snapshot.');
    expect(await store.get('rh.snapshot.u1.a2')).toBeUndefined();
    expect(await store.get('rh.other')).toBe('keep');
  });
});
