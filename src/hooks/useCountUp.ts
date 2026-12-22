import { useEffect, useRef, useState } from 'react';

/**
 * Smoothly animates an integer value toward `target`.
 * - Snaps immediately when `target === 0` (e.g. on reset, EC-KPI-09) or when
 *   `prefers-reduced-motion: reduce` is enabled (E8-06).
 */
export function useCountUp(target: number, durationMs: number = 220): number {
  const [display, setDisplay] = useState<number>(target);
  const currentRef = useRef<number>(target);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Snap immediately on reset to 0, reduced motion, or tiny deltas
    if (target === 0 || prefersReducedMotion || Math.abs(target - currentRef.current) < 5) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const startValue = currentRef.current;
    const delta = target - startValue;
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextValue = Math.round(startValue + delta * eased);
      currentRef.current = nextValue;
      setDisplay(nextValue);

      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [target, durationMs]);

  return display;
}
