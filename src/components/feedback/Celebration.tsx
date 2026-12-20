import { useEffect, useState, type CSSProperties } from 'react';
import { onCelebrate } from '@/lib/haptics';

const COLORS = ['#14b8a6', '#6366f1', '#f59e0b', '#f43f5e', '#0ea5e9', '#a855f7', '#10b981'];
const PIECES = 28;

/** A short confetti burst from the bottom centre. Pure CSS, gone after ~1.2 s, skipped with reduced motion. */
export function Celebration() {
  const [burst, setBurst] = useState(0);
  useEffect(
    () =>
      onCelebrate(() => {
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        setBurst((b) => b + 1);
      }),
    [],
  );
  useEffect(() => {
    if (!burst) return;
    const timer = window.setTimeout(() => setBurst(0), 1400);
    return () => window.clearTimeout(timer);
  }, [burst]);

  if (!burst) return null;
  return (
    <div key={burst} className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center lg:bottom-1/3" aria-hidden>
      {Array.from({ length: PIECES }, (_, i) => {
        const angle = (Math.PI * (i / (PIECES - 1))) * 0.9 + Math.PI * 0.05; // fan upwards
        const distance = 140 + ((i * 37) % 120);
        const style = {
          '--dx': `${Math.cos(angle) * distance * (i % 2 ? 1 : -1)}px`,
          '--dy': `${-Math.sin(angle) * distance - 60}px`,
          '--rot': `${(i * 67) % 360}deg`,
          backgroundColor: COLORS[i % COLORS.length],
          animation: `confetti ${900 + ((i * 53) % 400)}ms cubic-bezier(0.2, 0.7, 0.3, 1) ${(i % 6) * 25}ms both`,
        } as CSSProperties;
        return <span key={i} className={i % 3 === 0 ? 'absolute h-2 w-2 rounded-full' : 'absolute h-2.5 w-1.5 rounded-[2px]'} style={style} />;
      })}
    </div>
  );
}
