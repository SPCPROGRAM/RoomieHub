import { useEffect, useRef, useState } from 'react';

function motionOff(): boolean {
  return (
    typeof window === 'undefined' ||
    typeof window.requestAnimationFrame !== 'function' ||
    import.meta.env.MODE === 'test' ||
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

/** Counts up to `target` in ~0.6 s, and from the old value when it changes. Instant with reduced motion. */
export function useCountUp(target: number, duration = 600): number {
  const [value, setValue] = useState(() => (motionOff() ? target : 0));
  const from = useRef(motionOff() ? target : 0);
  useEffect(() => {
    if (motionOff() || from.current === target) {
      from.current = target;
      setValue(target);
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - p) ** 3;
      setValue(Math.round(origin + (target - origin) * eased));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    from.current = target;
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return value;
}

/** useCountUp as a component, for numbers inside JSX. */
export function CountUp({ value }: { value: number }) {
  return useCountUp(value);
}
