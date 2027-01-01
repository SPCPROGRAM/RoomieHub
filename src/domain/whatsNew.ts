/** "1.2.3" or "1.2.3-beta" → [1, 2, 3]; anything unreadable counts as 0. */
function parts(version: string): number[] {
  return version
    .split('-')[0]!
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
}

/** Negative when a < b, 0 when equal, positive when a > b (the "-beta" suffix is ignored). */
export function compareVersions(a: string, b: string): number {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The "RoomieHub se actualizó" notice (v0.7), shown once per phone after an update.
 * - Someone brand new gets the quick guide instead: nothing new to announce (the caller then saves
 *   the current version as seen).
 * - A phone that never stored a version but whose person already used RoomieHub (they came from
 *   0.6 or earlier, before this notice existed) does see it.
 * - Otherwise only when the stored version is older than the running one (never after going back).
 */
export function shouldShowWhatsNew(seenVersion: string | null, currentVersion: string, tour: 'tour' | 'card' | null): boolean {
  if (tour === 'tour') return false;
  if (seenVersion === null) return true;
  return compareVersions(seenVersion, currentVersion) < 0;
}
