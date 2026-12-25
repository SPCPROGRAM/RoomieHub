import type { Snapshot, UUID } from '@/domain/types';

/**
 * Read-only offline copy of the last snapshot the server confirmed, so the app can open with the
 * household's data at once and work without a connection. It never fakes a successful write
 * (see ApartmentProvider and the offline queue). Cleared on sign-out. Invitation codes are not cached.
 *
 * Stored in IndexedDB (room for large households); browsers without it use localStorage.
 */
const PREFIX = 'rh.snapshot.';
const DB_NAME = 'roomiehub';
const STORE = 'snapshots';

/** Minimal async key-value store: IndexedDB in browsers, localStorage as a fallback. */
export interface KeyValueStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  /** Delete every key that starts with `prefix`. */
  clear(prefix: string): Promise<void>;
}

const localStore: KeyValueStore = {
  get: async (k) => localStorage.getItem(k) ?? undefined,
  set: async (k, v) => localStorage.setItem(k, v),
  clear: async (prefix) => {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) localStorage.removeItem(key);
    }
  },
};

/** IndexedDB-backed store (exported for tests). */
export function idbStore(): KeyValueStore {
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const tx = async <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
    const d = await open();
    return new Promise<T | undefined>((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const req = work(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    get: async (k) => (await tx<string>('readonly', (s) => s.get(k))) ?? undefined,
    set: async (k, v) => void (await tx('readwrite', (s) => s.put(v, k))),
    clear: async (prefix) =>
      void (await tx('readwrite', (s) => {
        // keys sort as strings: everything from `prefix` up to `prefix` + the highest code unit
        s.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
      })),
  };
}

const keyOf = (userId: UUID, apartmentId: UUID) => `${PREFIX}${userId}.${apartmentId}`;

export function createSnapshotCache(store: KeyValueStore, legacy: KeyValueStore | null = null) {
  return {
    async save(userId: UUID, snapshot: Snapshot) {
      try {
        const { invitations: _omit, ...rest } = snapshot;
        await store.set(keyOf(userId, snapshot.apartment.id), JSON.stringify(rest));
      } catch {
        // storage full or unavailable: the offline view simply won't be available
      }
    },
    async load(userId: UUID, apartmentId: UUID): Promise<Snapshot | null> {
      try {
        let raw = await store.get(keyOf(userId, apartmentId));
        // copies saved by v0.6 and older (localStorage): read once, then move them out
        if (raw === undefined && legacy) {
          raw = await legacy.get(keyOf(userId, apartmentId));
          if (raw !== undefined) {
            await store.set(keyOf(userId, apartmentId), raw).catch(() => undefined);
            await legacy.clear(keyOf(userId, apartmentId));
          }
        }
        if (raw === undefined) return null;
        return { invitations: [], ...(JSON.parse(raw) as Omit<Snapshot, 'invitations'>) };
      } catch {
        return null;
      }
    },
    async clear() {
      await store.clear(PREFIX).catch(() => undefined);
      if (legacy) await legacy.clear(PREFIX).catch(() => undefined);
    },
  };
}

const hasIdb = typeof indexedDB !== 'undefined';
/** This device's store (IndexedDB, or localStorage where it is missing). Also used by the offline queue. */
export const deviceStore: KeyValueStore = hasIdb ? idbStore() : localStore;
const cache = createSnapshotCache(deviceStore, hasIdb ? localStore : null);

export const saveSnapshot = cache.save;
export const loadSnapshot = cache.load;

/** Offline copies and unsent form drafts both belong to the signed-in person. */
export function clearSnapshots() {
  void cache.clear();
  void localStore.clear('rh.draft.');
  // actions saved offline belong to whoever was signed in on this phone
  void deviceStore.clear('rh.queue.').catch(() => undefined);
}
