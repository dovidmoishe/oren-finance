"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { getAgentModels, saveAgentModel } from "@/services/agent-service";
import type { AgentModelsResponse } from "@/types";

/** The chat models on offer, the saved choice and the allowance left for this wallet. */
export function useAgentModelsQuery(walletAddress: string | undefined) {
  return useQuery({
    queryKey: queryKeys.wallet.agentModels(walletAddress ?? ""),
    queryFn: ({ signal }) => getAgentModels(walletAddress!, signal),
    enabled: Boolean(walletAddress),
    staleTime: 60_000,
  });
}

/** Saves the chat model once (never retried) and keeps the wallet's allowance already loaded. */
export function useSaveAgentModel(walletAddress: string | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: saveAgentModel,
    retry: false,
    onSuccess: (saved) => {
      if (!walletAddress) return;
      client.setQueryData(
        queryKeys.wallet.agentModels(walletAddress),
        (previous: AgentModelsResponse | undefined) => ({
          ...saved,
          allowance: saved.allowance ?? previous?.allowance ?? null,
        }),
      );
    },
  });
}
