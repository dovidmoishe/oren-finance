"use client";

import { useEffect, useMemo, useState } from "react";
import { useCardWall } from "@/hooks/queries/x-card";
import { meanwhileLines } from "@/lib/x-card";

/** How long each "meanwhile" line stays before the next. */
export const MEANWHILE_MS = 4_000;

/**
 * The line to show while a card is made, rotating through the wall's newest cards every
 * four seconds. Undefined while the wall loads, when it is empty or when it failed.
 */
export function useMeanwhile() {
  const { cards } = useCardWall();
  const lines = useMemo(() => meanwhileLines(cards), [cards]);
  const [tick, setTick] = useState(0);
  const count = lines.length;
  useEffect(() => {
    if (count < 2) return;
    const timer = setInterval(() => setTick((current) => current + 1), MEANWHILE_MS);
    return () => clearInterval(timer);
  }, [count]);
  return count ? lines[tick % count] : undefined;
}
