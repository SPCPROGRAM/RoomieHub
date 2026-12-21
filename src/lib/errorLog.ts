/**
 * Local log of unexpected errors (screen crashes, uncaught promise errors), only on this device.
 * Nothing is sent anywhere: the person can copy it from Ajustes → Información to report a bug.
 * Messages are cleaned of anything that could be private (tokens, emails, URL parameters).
 */
const KEY = 'rh.errors';
const MAX = 30;

export interface ErrorEntry {
  at: string;
  message: string;
  /** Screen (path) where it happened. */
  where: string;
  /** First lines of the stack, cleaned. */
  stack: string | null;
  version: string;
}

/** Remove tokens, emails and URL query strings / fragments. */
export function sanitize(text: string): string {
  return text
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/g, '[token]')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '[email]')
    .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, '$1')
    .replace(/\b(sk|pk|sb|service_role)[_-][\w-]{12,}/gi, '[key]')
    .slice(0, 500);
}

export function readErrors(): ErrorEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ErrorEntry[]) : [];
  } catch {
    return [];
  }
}

export function logError(error: unknown, where = typeof location !== 'undefined' ? location.pathname : ''): void {
  try {
    const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error));
    const entry: ErrorEntry = {
      at: new Date().toISOString(),
      message: sanitize(`${e.name}: ${e.message}`),
      where: sanitize(where),
      stack: e.stack ? sanitize(e.stack.split('\n').slice(1, 6).join('\n')) : null,
      version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev',
    };
    const list = [entry, ...readErrors()].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // logging must never break the app
  }
}

export function clearErrors() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

/** Plain text for copying into a bug report. */
export function errorsAsText(list: readonly ErrorEntry[] = readErrors()): string {
  return list.map((e) => `[${e.at}] v${e.version} ${e.where}\n${e.message}${e.stack ? `\n${e.stack}` : ''}`).join('\n\n');
}

/** A lazy chunk of an older deploy is gone: the fix is reloading into the new version. */
export const isStaleChunkError = (error: unknown) =>
  error instanceof Error && /dynamically imported module|Importing a module script failed|Loading chunk|error loading dynamically/i.test(error.message);

/** Catch what no component catches (call once at start-up). */
export function installGlobalErrorLog() {
  window.addEventListener('error', (e) => logError(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logError(e.reason));
}
