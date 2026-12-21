import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { BellRing, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { InstallButton } from '@/components/layout/StatusBanners';
import { Button } from '@/components/ui/Button';
import { features } from '@/config/features';
import { tourSteps, type TourStepId } from '@/domain/onboarding';
import { enablePush, pushAvailable } from '@/features/settings/pushActions';
import { useHousehold } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { useToast } from '@/providers/ToastProvider';

/** What each step points at, first visible match wins (the mobile bar keeps some under «Más»). */
const TARGETS: Record<TourStepId, string[]> = {
  welcome: [],
  turns: ['turns'],
  mark: ['mark'],
  calendar: ['nav-calendar', 'nav-maintenance', 'nav-more'],
  modules: ['nav-finances', 'nav-shopping', 'nav-more'],
  admin: ['nav-settings', 'nav-more'],
  notify: [],
};

const PAD = 6;
const EDGE = 4;

/** The highlight box around the target, kept inside the screen (e.g. «Más» at the very edge). */
function spotlight(r: DOMRect) {
  const left = Math.max(EDGE, r.left - PAD);
  const top = Math.max(EDGE, r.top - PAD);
  const right = Math.min(window.innerWidth - EDGE, r.right + PAD);
  const bottom = Math.min(window.innerHeight - EDGE, r.bottom + PAD);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function findTarget(names: readonly string[]): HTMLElement | null {
  for (const name of names) {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
      if (el.getClientRects().length > 0 && el.offsetWidth > 0) return el;
    }
  }
  return null;
}

/** The highlighted element's box, kept up to date while the page scrolls or resizes. */
function useTargetRect(names: readonly string[]) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    const el = findTarget(names);
    if (!el) return setRect(null);
    el.scrollIntoView?.({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    const measure = () => setRect(el.getBoundingClientRect());
    measure();
    const late = window.setTimeout(measure, 400); // after the smooth scroll
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(late);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [names]);
  return rect;
}

export default function Tour({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const h = useHousehold();
  const toast = useToast();
  const steps = useMemo(() => tourSteps({ finances: features.finances, shopping: features.shopping, isAdmin: h.isAdmin }), [h.isAdmin]);
  const [index, setIndex] = useState(0);
  const step = steps[index]!;
  const last = index === steps.length - 1;
  const rect = useTargetRect(TARGETS[step]);
  const titleId = useId();
  const bodyId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const dragStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const next = useCallback(() => (last ? onClose() : setIndex((i) => i + 1)), [last, onClose]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // screen readers and keyboards land on the new step's title
  useEffect(() => headingRef.current?.focus(), [index]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') return onClose();
    if (e.key === 'ArrowRight') return next();
    if (e.key === 'ArrowLeft') return back();
    if (e.key !== 'Tab' || !cardRef.current) return;
    // keep the focus inside the card
    const focusable = [...cardRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')];
    if (!focusable.length) return;
    const first = focusable[0]!;
    const end = focusable[focusable.length - 1]!;
    if (e.shiftKey && (document.activeElement === first || document.activeElement === headingRef.current)) {
      e.preventDefault();
      end.focus();
    } else if (!e.shiftKey && document.activeElement === end) {
      e.preventDefault();
      first.focus();
    }
  };

  // swipe the card down or sideways to close the guide
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return;
    dragStart.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const s = dragStart.current;
    if (!s || s.id !== e.pointerId) return;
    setDrag({ x: e.clientX - s.x, y: Math.max(0, e.clientY - s.y) });
  };
  const onPointerEnd = () => {
    if (!dragStart.current) return;
    dragStart.current = null;
    if (drag.y > 90 || Math.abs(drag.x) > 110) return onClose();
    setDrag({ x: 0, y: 0 });
  };

  const turnOnPush = async () => {
    setBusy(true);
    const r = await enablePush(h);
    setBusy(false);
    if (r.ok) {
      toast.success(t('settings.notifications.enabledToast'));
      onClose();
    }
  };

  // the card sits on the half of the screen the highlight does not use
  const cardAtTop = rect !== null && rect.top + rect.height / 2 > window.innerHeight / 2;
  const modulesKey = features.finances && features.shopping ? 'both' : features.finances ? 'finances' : 'shopping';
  const body = step === 'modules' ? t(`tour.steps.modules.${modulesKey}`) : t(`tour.steps.${step}.body`);

  return (
    <div className="fixed inset-0 z-[70]" data-testid="tour">
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-2xl ring-2 ring-white/90 motion-safe:transition-all motion-safe:duration-300"
          style={{ ...spotlight(rect), boxShadow: '0 0 0 9999px rgb(6 10 9 / 0.62)' }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0 bg-[rgb(6_10_9/0.62)]" />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        style={{ transform: drag.x || drag.y ? `translate(${drag.x}px, ${drag.y}px)` : undefined, opacity: drag.x || drag.y ? Math.max(0.4, 1 - (drag.y + Math.abs(drag.x)) / 300) : undefined }}
        className={cn(
          'fixed inset-x-3 mx-auto max-w-md touch-none rounded-card border border-line bg-elevated p-5 text-ink shadow-float motion-safe:animate-pop',
          rect ? (cardAtTop ? 'top-[calc(1rem+env(safe-area-inset-top))]' : 'bottom-[calc(1rem+env(safe-area-inset-bottom))]') : 'top-[18%]',
        )}
      >
        <div className="flex items-center justify-between gap-3">
          <p className="tabular text-xs font-semibold text-muted">{t('tour.progress', { n: index + 1, total: steps.length })}</p>
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg px-2 text-sm font-medium text-muted hover:bg-sunken hover:text-ink">
            {t('tour.skip')}
          </button>
        </div>
        <div className="mt-1 flex gap-1.5" aria-hidden>
          {steps.map((s, i) => (
            <span key={s} className={cn('h-1.5 flex-1 rounded-full motion-safe:transition-colors', i <= index ? 'bg-brand-500' : 'bg-sunken')} />
          ))}
        </div>
        <h2 ref={headingRef} id={titleId} tabIndex={-1} className="mt-4 text-lg font-semibold leading-snug outline-none">
          {t(`tour.steps.${step}.title`)}
        </h2>
        <p id={bodyId} className="mt-1.5 text-[15px] leading-relaxed text-muted">
          {body}
        </p>

        {step === 'notify' && (
          <div className="mt-4 space-y-3">
            {pushAvailable(h.mode) ? (
              <Button icon={<BellRing className="h-4 w-4" />} loading={busy} onClick={() => void turnOnPush()} block>
                {t('tour.enablePush')}
              </Button>
            ) : (
              h.mode === 'demo' && <p className="text-sm text-muted">{t('errors.demo_no_push')}</p>
            )}
            <p className="text-sm text-muted">{t('tour.installHint')}</p>
            <InstallButton className="w-full" />
          </div>
        )}

        <div className="mt-5 flex items-center justify-between gap-3">
          <Button variant="ghost" icon={<ChevronLeft className="h-4 w-4" />} onClick={back} disabled={index === 0}>
            {t('tour.back')}
          </Button>
          <Button variant={step === 'notify' && pushAvailable(h.mode) ? 'secondary' : 'primary'} onClick={next}>
            {step === 'notify' && pushAvailable(h.mode) ? t('tour.notNow') : last ? t('tour.done') : t('tour.next')}
            {!last && <ChevronRight className="h-4 w-4" aria-hidden />}
          </Button>
        </div>
      </div>
    </div>
  );
}
