import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dateInZone, DEFAULT_TIMEZONE, startOfWeek } from '@/domain/dates';
import { generateWeekAssignments } from '@/domain/rotation';
import { modulesOf } from '@/domain/modules';
import { features } from '@/config/features';
import { applyQueued, enqueueOp, isTransientError, type OfflineOp, type QueuedOp } from '@/domain/offline';
import { useTranslation } from 'react-i18next';
import type { Apartment, Snapshot, UUID } from '@/domain/types';
import { useOnline } from '@/hooks/useOnline';
import { OfflineError, toErrorCode } from '@/services/errors';
import { flushQueue, queueStore, sendOp } from '@/services/offlineQueue';
import { partsForTables, type Repository } from '@/services/repository';
import { loadSnapshot as loadCached, saveSnapshot } from '@/services/snapshotCache';
import { useAuth } from './AuthProvider';
import { useToast } from './ToastProvider';

export type RunResult<T> = { ok: true; value: T } | { ok: false };

type Status = 'idle' | 'loading' | 'ready' | 'error';

interface ApartmentState {
  apartments: Apartment[];
  apartmentsLoaded: boolean;
  apartmentId: UUID | null;
  selectApartment: (id: UUID) => void;
  reloadApartments: () => Promise<Apartment[]>;
  snapshot: Snapshot | null;
  status: Status;
  /** The snapshot shown comes from the offline cache, not from the server. */
  fromCache: boolean;
  /** Showing the saved copy at start-up while the fresh one downloads (online: no offline banner). */
  revalidating: boolean;
  online: boolean;
  refresh: () => Promise<void>;
  /**
   * Run a write against the backend. Refuses when offline (nothing is queued or shown as
   * saved), reports errors as toasts, and reloads the snapshot after the server confirms.
   * Resolves to { ok: true, value } once the server confirmed, or { ok: false }.
   */
  /** `success`: toast after it worked (a function gets the result, e.g. to word it). */
  run: <T>(fn: (repo: Repository) => Promise<T>, opts?: { success?: string | ((value: T) => string); silent?: boolean }) => Promise<RunResult<T>>;
  /**
   * Mark a turn or timed task done, or tick the shopping list. Without a connection it is saved on the
   * phone, shown at once and sent when the connection returns (v0.7). Money never goes this way.
   */
  mark: (op: OfflineOp, opts?: { success?: string }) => Promise<RunResult<void>>;
  /** Actions saved on this phone that are waiting for the connection. */
  pending: number;
}

const ApartmentContext = createContext<ApartmentState | null>(null);

const selectedKey = (userId: UUID) => `rh.apt.${userId}`;

export function ApartmentProvider({ children }: { children: ReactNode }) {
  const { repo, user } = useAuth();
  const toast = useToast();
  const online = useOnline();
  const [apartments, setApartments] = useState<Apartment[]>([]);
  const [apartmentsLoaded, setApartmentsLoaded] = useState(false);
  const [apartmentId, setApartmentId] = useState<UUID | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  // the snapshot on screen, readable at once (realtime merges build on it)
  const snapRef = useRef<Snapshot | null>(null);
  const showSnapshot = useCallback((next: Snapshot | null) => {
    snapRef.current = next;
    setSnapshot(next);
  }, []);
  const partsChain = useRef<Promise<void>>(Promise.resolve());
  const [status, setStatus] = useState<Status>('idle');
  const [fromCache, setFromCache] = useState(false);
  const [revalidating, setRevalidating] = useState(false);
  const shownApartment = useRef<UUID | null>(null);
  const generatedFor = useRef(new Set<string>());
  const loadSeq = useRef(0);
  const { t } = useTranslation();
  // actions saved offline, waiting to be sent (ref = the latest, for back-to-back taps)
  const [queue, setQueueState] = useState<QueuedOp[]>([]);
  const queueRef = useRef<QueuedOp[]>([]);
  const flushing = useRef(false);
  const setQueue = useCallback(
    (next: QueuedOp[]) => {
      queueRef.current = next;
      setQueueState(next);
      if (user && apartmentId) void queueStore.save(user.id, apartmentId, next);
    },
    [user, apartmentId],
  );

  // ------------------------------------------------------------ apartments of the user
  const reloadApartments = useCallback(async () => {
    if (!user) return [];
    try {
      const list = await repo.listMyApartments(user.id);
      setApartments(list);
      setApartmentsLoaded(true);
      setApartmentId((current) => {
        if (current && list.some((a) => a.id === current)) return current;
        const saved = localStorage.getItem(selectedKey(user.id));
        return list.find((a) => a.id === saved)?.id ?? list[0]?.id ?? null;
      });
      return list;
    } catch {
      // offline: fall back to the last apartment we know about
      const saved = localStorage.getItem(selectedKey(user.id));
      const cached = saved ? await loadCached(user.id, saved) : null;
      if (cached) {
        setApartments([cached.apartment]);
        setApartmentId(cached.apartment.id);
      }
      setApartmentsLoaded(true);
      return cached ? [cached.apartment] : [];
    }
  }, [repo, user]);

  useEffect(() => {
    setApartments([]);
    setApartmentsLoaded(false);
    setApartmentId(null);
    showSnapshot(null);
    shownApartment.current = null;
    setStatus('idle');
    generatedFor.current.clear();
    if (user) void reloadApartments();
  }, [user, repo, reloadApartments, showSnapshot]);

  const selectApartment = useCallback(
    (id: UUID) => {
      if (user) localStorage.setItem(selectedKey(user.id), id);
      showSnapshot(null);
      shownApartment.current = null;
      setApartmentId(id);
    },
    [user, showSnapshot],
  );

  // ------------------------------------------------------------ snapshot
  const ensureCurrentWeek = useCallback(
    async (snap: Snapshot): Promise<boolean> => {
      if (!snap.rotation.auto_generate) return false;
      const week = startOfWeek(dateInZone(new Date(), snap.apartment.timezone || DEFAULT_TIMEZONE));
      const key = `${snap.apartment.id}#${week}`;
      // the key guards against generating twice in parallel; it is dropped again if the insert fails
      if (generatedFor.current.has(key)) return false;
      generatedFor.current.add(key);
      const activeIds = new Set(snap.members.filter((m) => m.left_at === null).map((m) => m.user_id));
      const rows = generateWeekAssignments({
        absences: snap.absences,
        apartmentId: snap.apartment.id,
        weekStart: week,
        chores: snap.chores,
        rotation: { ...snap.rotation, member_order: snap.rotation.member_order.filter((id) => activeIds.has(id)) },
        existing: snap.assignments,
      });
      if (rows.length === 0) return false;
      try {
        await repo.insertAssignments(rows);
        await repo.updateRotation(snap.apartment.id, { last_generated_week: week });
        return true;
      } catch {
        // another roomie may have generated it first (the next refresh shows it), or we were
        // offline: forget the key so the next refresh tries again instead of never retrying
        generatedFor.current.delete(key);
        return false;
      }
    },
    [repo],
  );

  /** Rent, internet…: create the recurring expenses that are due (once a day per apartment, v0.7). */
  const recurringFor = useRef(new Set<string>());
  const ensureRecurring = useCallback(
    async (snap: Snapshot): Promise<boolean> => {
      if (!modulesOf(snap.apartment, features).finances || !(snap.recurring ?? []).some((r) => !r.paused)) return false;
      const key = `${snap.apartment.id}#${dateInZone(new Date(), snap.apartment.timezone || DEFAULT_TIMEZONE)}`;
      if (recurringFor.current.has(key)) return false;
      recurringFor.current.add(key);
      try {
        return (await repo.generateRecurring(snap.apartment.id)) > 0;
      } catch {
        recurringFor.current.delete(key); // offline or older server: try again next time
        return false;
      }
    },
    [repo],
  );

  const refresh = useCallback(async () => {
    if (!user || !apartmentId) return;
    const seq = ++loadSeq.current;
    setStatus((s) => (s === 'ready' ? s : 'loading'));
    let fresh = false;
    // first load of this apartment: open with the saved copy while the fresh one downloads
    if (repo.mode === 'supabase' && shownApartment.current !== apartmentId) {
      void loadCached(user.id, apartmentId).then((cached) => {
        if (!cached || fresh || seq !== loadSeq.current) return;
        shownApartment.current = apartmentId;
        showSnapshot(cached);
        setFromCache(true);
        setRevalidating(true);
        setStatus('ready');
      });
    }
    try {
      let snap = await repo.loadSnapshot(apartmentId);
      fresh = true;
      if (await ensureCurrentWeek(snap)) {
        snap = await repo.loadSnapshot(apartmentId);
        // the new week may start with someone away: tell whoever covers (sent once per turn)
        const today = dateInZone(new Date(), snap.apartment.timezone || DEFAULT_TIMEZONE);
        const covers = snap.assignments.filter(
          (a) => a.week_start === startOfWeek(today) && a.status === 'pending' && a.swapped_at === null && a.assignee_id !== a.original_assignee_id && a.due_date >= today,
        );
        if (covers.length) void repo.notifyCover(covers.map((a) => a.id));
      }
      if (await ensureRecurring(snap)) snap = await repo.loadSnapshot(apartmentId);
      if (seq !== loadSeq.current) return;
      shownApartment.current = apartmentId;
      showSnapshot(snap);
      setFromCache(false);
      setRevalidating(false);
      setStatus('ready');
      if (repo.mode === 'supabase') void saveSnapshot(user.id, snap);
    } catch {
      fresh = true;
      if (seq !== loadSeq.current) return;
      setRevalidating(false);
      const cached = repo.mode === 'supabase' ? await loadCached(user.id, apartmentId) : null;
      if (seq !== loadSeq.current) return;
      if (cached) {
        shownApartment.current = apartmentId;
        showSnapshot(cached);
        setFromCache(true);
        setStatus('ready');
      } else {
        setStatus('error');
      }
    }
  }, [repo, user, apartmentId, ensureCurrentWeek, ensureRecurring, showSnapshot]);

  useEffect(() => {
    if (apartmentId) void refresh();
  }, [apartmentId, refresh]);

  // reload when connectivity returns
  useEffect(() => {
    if (online && fromCache && !revalidating) void refresh();
  }, [online, fromCache, revalidating, refresh]);

  /**
   * Reload only what these tables changed and merge it into the snapshot on screen. Batches run one
   * after another (order kept); when unsure, or if it fails, everything is reloaded as before.
   */
  const refreshParts = useCallback(
    (tables: readonly string[]) => {
      const run = async () => {
        if (!user || !apartmentId) return;
        const base = snapRef.current;
        if (!partsForTables(tables) || !base || base.apartment.id !== apartmentId || fromCache) return refresh();
        const seq = loadSeq.current;
        try {
          const part = await repo.loadParts(apartmentId, tables);
          // a full reload started meanwhile: it is newer, let it win
          const current = snapRef.current;
          if (seq !== loadSeq.current || !current || current.apartment.id !== apartmentId) return;
          const merged = { ...current, ...part };
          showSnapshot(merged);
          if (repo.mode === 'supabase') void saveSnapshot(user.id, merged);
        } catch {
          await refresh();
        }
      };
      partsChain.current = partsChain.current.then(run, run);
      return partsChain.current;
    },
    [repo, user, apartmentId, fromCache, refresh, showSnapshot],
  );

  // realtime changes from the other roomies (debounced, then only the tables that changed)
  useEffect(() => {
    if (!apartmentId || !user) return;
    let timer: number | undefined;
    const changed = new Set<string>();
    let unknown = false;
    const unsubscribe = repo.subscribe(apartmentId, (table) => {
      if (table) changed.add(table);
      else unknown = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const tables = unknown ? [] : [...changed];
        changed.clear();
        unknown = false;
        void refreshParts(tables);
      }, 400);
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [repo, apartmentId, user, refresh, refreshParts]);

  const run = useCallback<ApartmentState['run']>(
    async (fn, opts) => {
      if (repo.mode === 'supabase' && !navigator.onLine) {
        toast.error(new OfflineError());
        return { ok: false };
      }
      try {
        const result = await fn(repo);
        await refresh();
        if (opts?.success) toast.success(typeof opts.success === 'function' ? opts.success(result) : opts.success);
        return { ok: true, value: result };
      } catch (e) {
        if (!opts?.silent) toast.error(e);
        return { ok: false };
      }
    },
    [repo, refresh, toast],
  );

  // ------------------------------------------------------------ offline queue
  useEffect(() => {
    queueRef.current = [];
    setQueueState([]);
    if (!user || !apartmentId || repo.mode !== 'supabase') return;
    let alive = true;
    void queueStore.load(user.id, apartmentId).then((saved) => {
      if (!alive || saved.length === 0) return;
      queueRef.current = saved;
      setQueueState(saved);
    });
    return () => {
      alive = false;
    };
  }, [repo, user, apartmentId]);

  const enqueue = useCallback(
    (op: OfflineOp): RunResult<void> => {
      const before = queueRef.current;
      // undoing offline only works for something marked offline too (the server state is unknown)
      const cancelsQueued = before.some((q) => JSON.stringify(q.op) === JSON.stringify(inverse(op)));
      if (op.kind === 'uncompleteAssignment' && !cancelsQueued) {
        toast.error(new OfflineError());
        return { ok: false };
      }
      setQueue(enqueueOp(before, { id: crypto.randomUUID(), at: new Date().toISOString(), op }));
      toast.info(t('offline.queued'));
      return { ok: true, value: undefined };
    },
    [setQueue, toast, t],
  );

  const mark = useCallback<ApartmentState['mark']>(
    async (op, opts) => {
      if (!user || !apartmentId) return { ok: false };
      const queueable = repo.mode === 'supabase';
      if (queueable && (!navigator.onLine || queueRef.current.length > 0)) return enqueue(op);
      try {
        await sendOp(repo, apartmentId, user.id, op, null);
        await refresh();
        if (opts?.success) toast.success(opts.success);
        return { ok: true, value: undefined };
      } catch (e) {
        // the signal says online but nothing gets through: keep it for later instead of losing it
        if (queueable && isTransientError(toErrorCode(e))) return enqueue(op);
        toast.error(e);
        return { ok: false };
      }
    },
    [repo, user, apartmentId, refresh, toast, enqueue],
  );

  // send what was saved offline as soon as the connection returns
  useEffect(() => {
    if (!online || queue.length === 0 || flushing.current || !user || !apartmentId) return;
    flushing.current = true;
    void (async () => {
      try {
        const batch = queueRef.current;
        const result = await flushQueue(repo, apartmentId, user.id, batch);
        const settled = new Set(batch.slice(0, batch.length - result.left.length).map((q) => q.id));
        // keep what was added while sending
        setQueue(queueRef.current.filter((q) => !settled.has(q.id)));
        await refresh();
        if (result.sent > 0) toast.success(t('offline.synced', { count: result.sent }));
        if (result.dropped > 0) toast.info(t('offline.dropped', { count: result.dropped }));
      } finally {
        flushing.current = false;
      }
    })();
  }, [online, queue, repo, user, apartmentId, refresh, setQueue, toast, t]);

  const shown = useMemo(() => (snapshot && user && queue.length ? applyQueued(snapshot, queue, user.id) : snapshot), [snapshot, user, queue]);

  const value = useMemo<ApartmentState>(
    () => ({ apartments, apartmentsLoaded, apartmentId, selectApartment, reloadApartments, snapshot: shown, status, fromCache, revalidating, online, refresh, run, mark, pending: queue.length }),
    [apartments, apartmentsLoaded, apartmentId, selectApartment, reloadApartments, shown, status, fromCache, revalidating, online, refresh, run, mark, queue.length],
  );
  return <ApartmentContext.Provider value={value}>{children}</ApartmentContext.Provider>;
}

/** The action that undoes `op` (none for timed tasks: done is final). */
function inverse(op: OfflineOp): OfflineOp | null {
  if (op.kind === 'completeAssignment') return { kind: 'uncompleteAssignment', assignmentId: op.assignmentId };
  if (op.kind === 'uncompleteAssignment') return { kind: 'completeAssignment', assignmentId: op.assignmentId };
  if (op.kind === 'setPurchased') return { ...op, purchased: !op.purchased };
  return null;
}

export function useApartment(): ApartmentState {
  const ctx = useContext(ApartmentContext);
  if (!ctx) throw new Error('useApartment must be used inside <ApartmentProvider>');
  return ctx;
}
