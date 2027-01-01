import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { storeOrder } from '@/domain/shopping';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { haptic } from '@/lib/haptics';

/**
 * "Estoy en la tienda" (v0.7): big text, one tap per product; what was just bought dims and moves to
 * the bottom (tap again to undo). The screen stays on while it is open, where the phone allows it.
 */
export function StoreMode({ h, onExit }: { h: Household; onExit: () => void }) {
  const { t } = useTranslation();
  const [since] = useState(() => new Date(Date.now() - 60_000).toISOString());
  const items = storeOrder(h.snap.shopping, since);
  const left = items.filter((i) => i.status === 'pending').length;

  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } };
    nav.wakeLock?.request('screen').then(
      (l) => (lock = l),
      () => undefined,
    );
    return () => void lock?.release().catch(() => undefined);
  }, []);

  return (
    <section aria-label={t('shopping.store.title')} className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-lg font-semibold" role="status">
          {left === 0 ? t('shopping.store.allDone') : t('shopping.store.left', { count: left })}
        </p>
        <Button variant="secondary" icon={<X className="h-4 w-4" />} onClick={onExit}>
          {t('shopping.store.exit')}
        </Button>
      </div>
      <ul className="space-y-2">
        {items.map((item) => {
          const done = item.status === 'purchased';
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={done}
                onClick={() => {
                  haptic('tap');
                  void h.mark({ kind: 'setPurchased', itemId: item.id, purchased: !done });
                }}
                className={cn(
                  'pressable flex min-h-16 w-full items-center gap-4 rounded-2xl border px-4 py-3 text-left transition-opacity',
                  done ? 'border-line bg-sunken opacity-55' : 'border-line bg-surface shadow-sm',
                )}
              >
                <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl border-2', done ? 'border-brand-600 bg-brand-600 text-white' : 'border-line text-transparent')}>
                  <Check className="h-5 w-5" strokeWidth={3} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn('block text-xl font-semibold', done && 'line-through')}>{item.name}</span>
                  <span className="tabular text-base text-muted">
                    {new Intl.NumberFormat(h.intl, { maximumFractionDigits: 2 }).format(item.quantity)} {item.unit ?? ''}
                    {item.owner_id ? ` · ${t('shopping.ownerOf', { name: h.nameOf(item.owner_id) })}` : ''}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
