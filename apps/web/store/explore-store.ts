"use client";

import { create } from "zustand";

export type ExploreScope = "for-you" | "trending";

/** Which news tab is open. The feeds themselves are server state (`useNewsFeed`). */
interface ExploreState {
  selectedScope: ExploreScope;
  selectScope: (scope: ExploreScope) => void;
}

export const useExploreStore = create<ExploreState>((set) => ({
  selectedScope: "for-you",
  selectScope: (selectedScope) => set({ selectedScope }),
}));
