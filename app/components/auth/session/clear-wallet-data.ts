import { getQueryClient } from "@/lib/query/client";
import { queryKeys } from "@/lib/query/keys";
import { invalidateWalletSession } from "@/services/wallet-session";
import {
  useAgentStore,
  useExecutionStore,
  usePortfolioStore,
  usePrivateBalanceStore,
  useWalletStore,
} from "@/store";

/** Drops everything the previous account or wallet loaded, so it cannot reach the next one. */
export function clearWalletData() {
  invalidateWalletSession();
  // Cancels in-flight reads too, so a late response cannot refill the cache.
  // Wallet, account and agent-connection reads all belong to this session.
  const client = getQueryClient();
  for (const queryKey of [queryKeys.wallet.all, queryKeys.account.all, queryKeys.market.forYouAll, queryKeys.mcp.all]) {
    client.removeQueries({ queryKey });
  }
  useWalletStore.getState().reset();
  usePortfolioStore.getState().reset();
  useExecutionStore.getState().resetAll();
  // Ends the worker that holds the private balance key.
  usePrivateBalanceStore.getState().reset();
  void useAgentStore.getState().initialize();
}
