"use client";

import { createContext, useContext } from "react";
import type { Evidence } from "./evidence";

export const BenchData = createContext<Evidence | null>(null);

export function useBenchData() {
  const data = useContext(BenchData);
  if (!data) throw new Error("Bench data is unavailable");
  return data;
}
