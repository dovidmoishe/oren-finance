"use client";

import { useCallback, useEffect, useEffectEvent, useRef } from "react";
import { quoteIsLive } from "@/lib/trade-ticket";
import type { QuoteResponse } from "@/types";

export const AUTO_QUOTE_DELAY_MS = 450;

/**
 * Fetches a market quote once the user stops typing. `quoteKey` names the
 * trade (wallet, stock, side, amount); undefined pauses auto-quoting, as while
 * signed out, blocked or already loading. A key is quoted once: a live quote
 * for it, or a quote already requested for it, stops another request until
 * `forget()` clears the memory (after an edit or a finished trade).
 */
export function useAutoQuote({
  quoteKey,
  activeQuote,
  onQuote,
  delayMs = AUTO_QUOTE_DELAY_MS,
}: {
  quoteKey: string | undefined;
  activeQuote: QuoteResponse | undefined;
  onQuote: () => void;
  delayMs?: number;
}) {
  const quotedKey = useRef<string | undefined>(undefined);
  // An event, not a dependency: a new `onQuote` (say, after a language change)
  // must not restart the timer.
  const quote = useEffectEvent(onQuote);

  useEffect(() => {
    if (!quoteKey) return;
    if (quoteIsLive(activeQuote, Date.now())) {
      quotedKey.current = quoteKey;
      return;
    }
    if (quotedKey.current === quoteKey && activeQuote) return;

    const timeout = window.setTimeout(() => {
      quotedKey.current = quoteKey;
      quote();
    }, delayMs);
    return () => window.clearTimeout(timeout);
  }, [activeQuote, delayMs, quoteKey]);

  const forget = useCallback(() => {
    quotedKey.current = undefined;
  }, []);

  return { forget };
}
