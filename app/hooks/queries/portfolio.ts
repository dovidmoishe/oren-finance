"use client";

import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { queryKeys } from "@/lib/query/keys";
import {
  getPortfolio,
  getPortfolioActivity,
  getPortfolioHistory,
  getTradingCalendar,
  getTradingCalendarDay,
} from "@/services/portfolio-service";
import type { PortfolioRange } from "@/types";

/**
 * Disabled queries still need a key; this one is never fetched. Each `queryFn`
 * below runs only when `enabled` holds, which is why its `wallet!` is safe.
 */
const NO_WALLET = ["wallet", "none"] as const;

export type CalendarInput = { month?: string; start?: string; end?: string; timeZone?: string };

export function usePortfolioQuery(wallet: string | undefined) {
  return useQuery({
    queryKey: wallet ? queryKeys.wallet.portfolio(wallet) : NO_WALLET,
    queryFn: ({ signal }) => getPortfolio(wallet!, signal),
    enabled: Boolean(wallet),
  });
}

/** Keeps the last range's points on screen while another range loads. */
export function usePortfolioHistoryQuery(wallet: string | undefined, range: PortfolioRange) {
  return useQuery({
    queryKey: wallet ? queryKeys.wallet.history(wallet, range) : NO_WALLET,
    queryFn: ({ signal }) => getPortfolioHistory(wallet!, range, signal),
    enabled: Boolean(wallet),
  });
}

export function usePortfolioActivityQuery(wallet: string | undefined) {
  return useQuery({
    queryKey: wallet ? queryKeys.wallet.activity(wallet) : NO_WALLET,
    queryFn: ({ signal }) => getPortfolioActivity(wallet!, signal),
    enabled: Boolean(wallet),
  });
}

export function useTradingCalendarQuery(wallet: string | undefined, input: CalendarInput, enabled = true) {
  return useQuery({
    queryKey: wallet ? queryKeys.wallet.calendar(wallet, input) : NO_WALLET,
    queryFn: ({ signal }) => getTradingCalendar(wallet!, input, signal),
    enabled: enabled && Boolean(wallet),
  });
}

export function useTradingCalendarDayQuery(wallet: string | undefined, date: string | undefined, input: { timeZone?: string }) {
  return useQuery({
    queryKey: wallet && date ? queryKeys.wallet.calendarDay(wallet, date, input) : NO_WALLET,
    queryFn: ({ signal }) => getTradingCalendarDay(wallet!, date!, input, signal),
    enabled: Boolean(wallet && date),
  });
}

/**
 * Refetches the wallet's balances, history and activity, e.g. after a trade or
 * deposit settles. Resolves once the visible queries have reloaded.
 */
export function refreshWalletPortfolio(client: QueryClient, wallet: string) {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.wallet.portfolio(wallet) }),
    client.invalidateQueries({ queryKey: ["wallet", wallet, "portfolio-history"] }),
    client.invalidateQueries({ queryKey: queryKeys.wallet.activity(wallet) }),
  ]).then(() => undefined);
}

export function useRefreshPortfolio(wallet: string | undefined) {
  const client = useQueryClient();
  return useCallback(async () => {
    if (wallet) await refreshWalletPortfolio(client, wallet);
  }, [client, wallet]);
}
