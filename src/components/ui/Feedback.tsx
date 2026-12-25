import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span role="status" className={cn('inline-flex items-center gap-2 text-muted', className)}>
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
      {label && <span className="text-sm">{label}</span>}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('shimmer rounded-xl bg-sunken', className)} />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy>
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

/**
 * v0.7: the drawing behind an empty screen. One scene for the whole app, tinted with the section
 * colour (--accent), so every empty state looks related; the icon in the middle says which one.
 */
function EmptyIllustration({ icon }: { icon: ReactNode }) {
  return (
    <div className="relative mb-4 h-28 w-40">
      <svg viewBox="0 0 160 112" className="absolute inset-0 h-full w-full" aria-hidden focusable="false">
        <ellipse cx="80" cy="102" rx="46" ry="6" className="fill-ink/5" />
        <circle cx="80" cy="54" r="44" style={{ fill: 'var(--accent-soft)' }} />
        <rect x="22" y="30" width="40" height="30" rx="7" transform="rotate(-10 42 45)" className="fill-surface stroke-line" strokeWidth="1.5" />
        <rect x="28" y="38" width="22" height="3.5" rx="1.75" transform="rotate(-10 42 45)" className="fill-line" />
        <rect x="28" y="46" width="14" height="3.5" rx="1.75" transform="rotate(-10 42 45)" className="fill-line" />
        <rect x="100" y="40" width="38" height="28" rx="7" transform="rotate(8 119 54)" className="fill-surface stroke-line" strokeWidth="1.5" />
        <rect x="106" y="48" width="20" height="3.5" rx="1.75" transform="rotate(8 119 54)" className="fill-line" />
        <circle cx="128" cy="18" r="3" style={{ fill: 'var(--accent)' }} opacity="0.55" />
        <circle cx="24" cy="86" r="2.5" style={{ fill: 'var(--accent)' }} opacity="0.4" />
        <path d="M140 84l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" style={{ fill: 'var(--accent)' }} opacity="0.5" />
      </svg>
      <span className="absolute inset-0 m-auto grid h-14 w-14 animate-float place-items-center rounded-2xl bg-surface text-(--accent-ink) shadow-[0_10px_28px_-10px_var(--accent-glow)] ring-1 ring-line">{icon}</span>
    </div>
  );
}

export function EmptyState({ icon, title, hint, action, compact }: { icon: ReactNode; title: ReactNode; hint?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn('flex flex-col items-center text-center', compact ? 'px-4 py-6' : 'px-6 py-12')}>
      {compact ? (
        <span className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-(--accent-soft) text-(--accent-ink)">{icon}</span>
      ) : (
        <EmptyIllustration icon={icon} />
      )}
      <p className="text-md font-semibold text-ink">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-sm text-muted">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * Fills in when it appears. With `completion` (the bar means "how much is done") it turns green
 * at 100 %, so "finished" reads at a glance; comparisons (e.g. workload) keep their colour.
 */
export function ProgressBar({ value, label, className, tone = 'brand', completion = false }: { value: number; /** What it measures, for screen readers. */ label: string; className?: string; tone?: 'brand' | 'warning' | 'accent'; completion?: boolean }) {
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  const fill = completion && pct === 100 ? 'bg-emerald-500' : tone === 'warning' ? 'bg-amber-500' : tone === 'accent' ? 'bg-(--accent)' : 'bg-brand-500';
  return (
    <div className={cn('h-2 overflow-hidden rounded-full bg-sunken', className)} role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cn('h-full origin-left animate-[bar-grow_800ms_cubic-bezier(0.2,0.8,0.2,1)_backwards] rounded-full transition-[width,background-color] duration-700 ease-out', fill)}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function Alert({ tone = 'info', icon, children, action }: { tone?: 'info' | 'warning' | 'danger' | 'success'; icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  const tones = {
    info: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-200',
    warning: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200',
    danger: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-200',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200',
  };
  return (
    <div className={cn('flex items-start gap-3 rounded-xl border px-4 py-3 text-sm', tones[tone])}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
