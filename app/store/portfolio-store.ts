"use client";

import { create } from "zustand";
import type { PortfolioRange } from "@/types";

/**
 * UI state for the portfolio screens. Balances, history, activity and the
 * trading calendar are server state: see `hooks/queries/portfolio.ts`.
 */
interface PortfolioState {
  selectedRange: PortfolioRange;
  selectRange: (range: PortfolioRange) => void;
  reset: () => void;
}

export const usePortfolioStore = create<PortfolioState>((set) => ({
  selectedRange: "1W",
  selectRange: (selectedRange) => set({ selectedRange }),
  reset() {
    set({ selectedRange: "1W" });
  },
}));
