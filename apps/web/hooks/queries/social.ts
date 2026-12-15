"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { getLeaderboard, getTraderProfile, prepareCopyPortfolio } from "@/services/social-service";
import type { SocialTimeframe } from "@/types";

/** Keeps the previous timeframe's rows on screen while another one loads. */
export function useLeaderboardQuery(timeframe: SocialTimeframe) {
  return useQuery({
    queryKey: queryKeys.social.leaderboard(timeframe),
    queryFn: ({ signal }) => getLeaderboard(timeframe, undefined, signal),
    placeholderData: keepPreviousData,
  });
}

export function useTraderProfileQuery(slug: string, timeframe: SocialTimeframe) {
  return useQuery({
    queryKey: queryKeys.social.trader(slug, timeframe),
    queryFn: ({ signal }) => getTraderProfile(slug, timeframe, signal),
  });
}

/** Builds a copy-portfolio basket for review. Nothing is signed, but it is never retried. */
export function useCopyPortfolioMutation() {
  return useMutation({ mutationFn: prepareCopyPortfolio, retry: false });
}
