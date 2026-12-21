import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { startOfWeek, todayISO } from '@/domain/dates';
import { generateWeekAssignments } from '@/domain/rotation';
import type { Apartment, Snapshot, UUID } from '@/domain/types';
import { useOnline } from '@/hooks/useOnline';
import { OfflineError } from '@/services/errors';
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
      const week = startOfWeek(todayISO());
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
        const today = todayISO();
        const covers = snap.assignments.filter(
          (a) => a.week_start === startOfWeek(today) && a.status === 'pending' && a.swapped_at === null && a.assignee_id !== a.original_assignee_id && a.due_date >= today,
        );
        if (covers.length) void repo.notifyCover(covers.map((a) => a.id));
      }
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
  }, [repo, user, apartmentId, ensureCurrentWeek, showSnapshot]);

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

  const value = useMemo<ApartmentState>(
    () => ({ apartments, apartmentsLoaded, apartmentId, selectApartment, reloadApartments, snapshot, status, fromCache, revalidating, online, refresh, run }),
    [apartments, apartmentsLoaded, apartmentId, selectApartment, reloadApartments, snapshot, status, fromCache, revalidating, online, refresh, run],
  );
  return <ApartmentContext.Provider value={value}>{children}</ApartmentContext.Provider>;
}

export function useApartment(): ApartmentState {
  const ctx = useContext(ApartmentContext);
  if (!ctx) throw new Error('useApartment must be used inside <ApartmentProvider>');
  return ctx;
}
