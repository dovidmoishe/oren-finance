"use client";

import { useRefreshPortfolio } from "@/hooks/queries/portfolio";
import { useWalletStore } from "@/store/wallet-store";

/** Refetches the signed-in wallet's balances, history (every range) and activity. */
export function usePortfolioRefresh() {
  const wallet = useWalletStore((state) => state.address);
  return useRefreshPortfolio(wallet);
}
