"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { discardDraft, getDraft } from "@/services/strategies-api";

type TokenProvider = () => Promise<string | null>;

const SIGNED_OUT = ["account", "none", "strategy-draft"] as const;

/** How often a card checks on a draft Oren is still writing. */
export const DRAFT_POLL_MS = 3_000;

/** One strategy draft, polled while Oren writes it and left alone once it ends. */
export function useStrategyDraftQuery(userId: string | undefined, draftId: string, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: userId ? queryKeys.account.strategyDraft(userId, draftId) : SIGNED_OUT,
    queryFn: ({ signal }) => getDraft(getAccessToken, draftId, signal),
    enabled: Boolean(userId),
    refetchInterval: (query) => (query.state.data?.status === "drafting" ? DRAFT_POLL_MS : false),
  });
}

/** Hides a finished draft's card. */
export function useDiscardStrategyDraft(userId: string | undefined, draftId: string, getAccessToken: TokenProvider) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => discardDraft(getAccessToken, draftId),
    retry: false,
    onSuccess: (view) => {
      if (userId) client.setQueryData(queryKeys.account.strategyDraft(userId, draftId), view);
    },
  });
}
