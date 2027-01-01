import type { DataMode, Repository, SessionUser } from './repository';

/**
 * The real implementation (Supabase client, or the demo with its seed) is the heaviest code in the
 * app and only one of them is ever used. This stands in for it: the module starts downloading as
 * soon as it is created (in parallel with the first render) and every call waits for it.
 *
 * Calls keep their order: they all chain on the same loading promise.
 */
export interface LazyRepository extends Repository {
  /** Resolves to the loaded implementation (e.g. to reach demo-only methods). */
  ready(): Promise<Repository>;
}

/** Demo-only methods, reachable through `ready()` when mode === 'demo'. */
export interface DemoControls {
  signInAs(userId: string): void | Promise<void>;
  reset(): void | Promise<void>;
}

const loaders: Record<DataMode, () => Promise<Repository>> = {
  supabase: () => import('./supabaseRepository').then((m) => new m.SupabaseRepository()),
  demo: () => import('./demoRepository').then((m) => new m.DemoRepository()),
};

export function createLazyRepository(mode: DataMode, load: () => Promise<Repository> = loaders[mode]): LazyRepository {
  let loaded: Repository | null = null;
  const loading = load().then((r) => (loaded = r));
  // an unhandled rejection here would be reported twice: every call surfaces it anyway
  loading.catch(() => undefined);

  /** Listener registrations return their unsubscribe synchronously: defer them until loaded. */
  const deferred =
    <A extends unknown[]>(method: 'onAuthChange' | 'subscribe') =>
    (...args: A) => {
      if (loaded) return (loaded[method] as unknown as (...a: A) => () => void).apply(loaded, args);
      let off: (() => void) | null = null;
      let cancelled = false;
      void loading.then((r) => {
        if (!cancelled) off = (r[method] as unknown as (...a: A) => () => void).apply(r, args);
      });
      return () => {
        cancelled = true;
        off?.();
      };
    };

  const target = {
    mode,
    ready: () => loading,
    onAuthChange: deferred<[(user: SessionUser | null, event: string) => void]>('onAuthChange'),
    subscribe: deferred<[string, () => void]>('subscribe'),
  };

  return new Proxy(target, {
    get(t, prop, receiver) {
      if (prop in t) return Reflect.get(t, prop, receiver);
      // never look like a promise (await / Promise.resolve would try to call `then`)
      if (prop === 'then' || typeof prop === 'symbol') return undefined;
      return (...args: unknown[]) => loading.then((r) => (r as unknown as Record<string, (...a: unknown[]) => unknown>)[prop]!.apply(r, args));
    },
  }) as unknown as LazyRepository;
}
