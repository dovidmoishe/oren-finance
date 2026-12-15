"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { confirmVaultLock, confirmVaultUnlock, getVaults, prepareVaultLock, prepareVaultUnlock } from "@/services/vault-service";
import type { ConfirmVaultLockRequest, ConfirmVaultUnlockRequest, VaultLockIntent, VaultUnlockIntent } from "@/types";
import { refreshWalletPortfolio } from "./portfolio";

/** Disabled queries still need a key; `getVaults(wallet!)` only runs with a wallet. */
const NO_WALLET = ["wallet", "none", "vaults"] as const;

export function useVaultsQuery(wallet: string | undefined) {
  return useQuery({
    queryKey: wallet ? queryKeys.wallet.vaults(wallet) : NO_WALLET,
    queryFn: () => getVaults(wallet!),
    enabled: Boolean(wallet),
  });
}

/** Thrown before any request while the vault program is not deployed. */
export class VaultProgramNotLiveError extends Error {
  constructor() {
    super("Oren Vault program is not live yet. Lock and unlock transactions cannot be signed until the onchain program is deployed.");
    this.name = "VaultProgramNotLiveError";
  }
}

/**
 * Lock and unlock: prepare a transaction for the wallet to sign, then confirm
 * the signed one. Money moves, so nothing retries; a confirmed change reloads
 * the vaults and the portfolio.
 */
export function useVaultMutations(wallet: string | undefined, programLive: boolean) {
  const client = useQueryClient();
  const live = () => {
    if (!programLive) throw new VaultProgramNotLiveError();
  };
  const settled = async () => {
    if (!wallet) return;
    await Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.wallet.vaults(wallet) }),
      refreshWalletPortfolio(client, wallet),
    ]);
  };
  return {
    prepareLock: useMutation({ retry: false, mutationFn: (intent: VaultLockIntent) => (live(), prepareVaultLock(intent)) }),
    prepareUnlock: useMutation({ retry: false, mutationFn: (intent: VaultUnlockIntent) => (live(), prepareVaultUnlock(intent)) }),
    confirmLock: useMutation({
      retry: false,
      mutationFn: ({ request, token }: { request: ConfirmVaultLockRequest; token?: string | null }) => (live(), confirmVaultLock(request, token)),
      onSuccess: settled,
    }),
    confirmUnlock: useMutation({
      retry: false,
      mutationFn: ({ request, token }: { request: ConfirmVaultUnlockRequest; token?: string | null }) => (live(), confirmVaultUnlock(request, token)),
      onSuccess: settled,
    }),
  };
}
