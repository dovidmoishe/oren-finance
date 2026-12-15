"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { listLimitOrders } from "@/services/execution-service";
import type { LimitOrderRecord } from "@/types";

/** Disabled without a wallet, so `queryFn` only runs when `wallet` is set. */
const NO_WALLET = ["wallet", "none", "limit-orders"] as const;

export function openOrdersFor(orders: LimitOrderRecord[], stock: { assetId: string; ticker: string }) {
  return orders.filter(
    (order) => order.status === "open" && (order.assetId === stock.assetId || order.ticker === stock.ticker),
  );
}

/** The wallet's open limit orders for one stock. Listing is best-effort; a failed refresh keeps the last list. */
export function useOpenLimitOrdersQuery(wallet: string | undefined, stock: { assetId: string; ticker: string }) {
  return useQuery({
    queryKey: wallet ? queryKeys.wallet.limitOrders(wallet) : NO_WALLET,
    queryFn: ({ signal }) => listLimitOrders(wallet!, { signal }),
    enabled: Boolean(wallet),
    select: (orders) => openOrdersFor(orders, stock),
  });
}
