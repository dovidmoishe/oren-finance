"use client";

import { useEffect, useRef, useState } from "react";

const DURATION = 700;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Rolls a displayed number from its previous value to the new one: up from zero on first load,
 * then between values when the portfolio refreshes. Reduced motion shows the final value at once.
 */
export function useRollingNumber(value: number) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  const current = useRef(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = value;
      setShown(value);
      return;
    }
    from.current = current.current;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      // rAF timestamps can predate `start`, so clamp at zero to never ease below the old value.
      const progress = Math.min(1, Math.max(0, (now - start) / DURATION));
      current.current = from.current + (value - from.current) * easeOut(progress);
      setShown(progress === 1 ? value : current.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return shown;
}
