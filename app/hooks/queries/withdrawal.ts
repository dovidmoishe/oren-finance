"use client";

import { useQuery } from "@tanstack/react-query";
import { getWithdrawalStocks, recoverWithdrawal } from "@/services/withdrawal-service";

export const withdrawalKeys = {
  stocks: (wallet: string) => ["wallet", wallet, "withdrawal-stocks"] as const,
  recovery: (wallet: string) => ["wallet", wallet, "withdrawal-recovery"] as const,
};

type TokenSource = () => Promise<string | null>;

/** Stocks the wallet can send out, read fresh each time the form opens. */
export function useWithdrawalStocksQuery(wallet: string, getAccessToken: TokenSource) {
  return useQuery({
    queryKey: withdrawalKeys.stocks(wallet),
    queryFn: async ({ signal }) => getWithdrawalStocks(wallet, await getAccessToken(), signal),
    staleTime: 0,
  });
}

/**
 * A withdrawal this wallet left unfinished (a lost response or a closed tab).
 * Never cached: the form must check the server again every time it opens.
 */
export function useWithdrawalRecoveryQuery(wallet: string, getAccessToken: TokenSource) {
  return useQuery({
    queryKey: withdrawalKeys.recovery(wallet),
    queryFn: async () => (await recoverWithdrawal(wallet, await getAccessToken())) ?? null,
    staleTime: 0,
    gcTime: 0,
  });
}
