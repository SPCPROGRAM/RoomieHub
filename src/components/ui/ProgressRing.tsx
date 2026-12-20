import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Circular progress that fills in when it appears. `value` is 0…1. */
export function ProgressRing({ value, size = 88, stroke = 9, className, trackClassName = 'stroke-white/20', barClassName = 'stroke-white', children, label }: {
  value: number;
  size?: number;
  stroke?: number;
  className?: string;
  trackClassName?: string;
  barClassName?: string;
  children?: ReactNode;
  label: string;
}) {
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value));
  return (
    <div className={cn('relative grid shrink-0 place-items-center', className)} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className={trackClassName} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          className={cn('transition-[stroke-dashoffset] duration-700 ease-out', barClassName)}
          strokeDasharray={length}
          strokeDashoffset={length * (1 - pct)}
          style={{ '--ring-length': `${length}`, animation: 'ring-fill 1s cubic-bezier(0.2, 0.8, 0.2, 1) backwards' } as CSSProperties}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}
