/**
 * Small physical feedback on Android (ignored where unsupported, and when the person asked the
 * system for reduced motion). Patterns are short on purpose: a confirmation, not a buzz.
 */
const HAPTICS_KEY = 'rh.haptics';

/** Ajustes → Preferencias → Vibración (v0.7): on unless the person turned it off on this phone. */
export function hapticsEnabled(): boolean {
  try {
    return localStorage.getItem(HAPTICS_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setHapticsEnabled(on: boolean) {
  try {
    localStorage.setItem(HAPTICS_KEY, on ? 'on' : 'off');
  } catch {
    // private mode: it simply isn't remembered
  }
}

export function haptic(kind: 'tap' | 'success' | 'celebrate' = 'tap') {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  if (!hapticsEnabled()) return;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const pattern = { tap: 8, success: 14, celebrate: [18, 60, 18, 60, 30] }[kind];
  try {
    navigator.vibrate(pattern);
  } catch {
    // some browsers throw when vibration is blocked: never break the action for it
  }
}

const CELEBRATE_EVENT = 'rh:celebrate';

/** Ask the app shell to throw a little confetti (see <Celebration />). */
export function celebrate() {
  if (typeof window === 'undefined') return;
  haptic('celebrate');
  window.dispatchEvent(new Event(CELEBRATE_EVENT));
}

export function onCelebrate(handler: () => void): () => void {
  window.addEventListener(CELEBRATE_EVENT, handler);
  return () => window.removeEventListener(CELEBRATE_EVENT, handler);
}
