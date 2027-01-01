import { env } from '@/config/env';
import type { Household } from '@/hooks/useHousehold';
import { pushSupported, subscribeToPush } from '@/lib/push';

/** Push works here: the real backend, a VAPID key and a browser that supports it. */
export const pushAvailable = (mode: 'demo' | 'supabase') => mode === 'supabase' && Boolean(env.vapidPublicKey) && pushSupported();

/** Ask the browser for permission, save this phone and send a test notification. */
export function enablePush(h: Household) {
  return h.run(async (repo) => {
    const keys = await subscribeToPush(env.vapidPublicKey);
    await repo.savePushSubscription({ ...keys, userAgent: navigator.userAgent });
    return repo.sendTestNotification();
  });
}
