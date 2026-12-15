"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { getNewsFeed } from "@/services/news-feed-service";

export type NewsScope = "for-you" | "trending";

/**
 * The news feed for one tab. Loaded stories, and a failed load, stay as they
 * are across tab switches and visits; only Refresh or Retry fetches again.
 * "For you" needs the account and wallet; trending is public.
 */
export function useNewsFeed(scope: NewsScope, identity: { userId?: string; wallet?: string; getAccessToken: () => Promise<string | null> }) {
  const { userId, wallet, getAccessToken } = identity;
  const personal = scope === "for-you";
  return useQuery({
    queryKey: personal ? queryKeys.wallet.newsForYou(wallet ?? "", userId ?? "") : queryKeys.news.trending(),
    queryFn: ({ signal }) => getNewsFeed(scope, signal, personal && wallet ? { wallet, getAccessToken } : undefined),
    enabled: !personal || Boolean(userId && wallet),
    // A failed load marks the query stale; these keep the error on screen until Retry.
    staleTime: Infinity,
    refetchOnMount: false,
    retryOnMount: false,
  });
}
