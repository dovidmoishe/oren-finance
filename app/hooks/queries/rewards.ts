"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { claimWeeklyReward, getWeeklyRewards, type WeeklyRewardsSummary } from "@/services/rewards-service";

type TokenProvider = () => Promise<string | null>;

/** Polls faster while a claimed bonus is being paid. */
export function weeklyRewardsRefetchMs(summary: WeeklyRewardsSummary | undefined) {
  const paying = summary?.awards.some((award) => award.status === "pending" || award.status === "paused");
  return paying ? 10_000 : 60_000;
}

/** The signed-in account's weekly bonus progress and awards. */
export function useWeeklyRewardsQuery(userId: string | undefined, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: queryKeys.account.weeklyRewards(userId ?? ""),
    queryFn: ({ signal }) => getWeeklyRewards(getAccessToken, signal),
    enabled: Boolean(userId),
    refetchInterval: (query) => weeklyRewardsRefetchMs(query.state.data),
  });
}

/** Claims one award (never retried), then shows the server's payout state. */
export function useClaimWeeklyReward(userId: string | undefined, getAccessToken: TokenProvider) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (awardId: string) => claimWeeklyReward(getAccessToken, awardId),
    retry: false,
    onSuccess: (result) => {
      if (!userId) return;
      const key = queryKeys.account.weeklyRewards(userId);
      client.setQueryData(key, (previous: WeeklyRewardsSummary | undefined) =>
        previous && {
          ...previous,
          awards: previous.awards.map((award) => (award.id === result.id ? { ...award, status: result.status } : award)),
        },
      );
      void client.invalidateQueries({ queryKey: key });
    },
  });
}
