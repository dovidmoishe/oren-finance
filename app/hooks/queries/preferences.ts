"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { requestPreferences, type Preferences } from "@/services/preferences-service";

type TokenProvider = () => Promise<string | null>;

/** The account's interests and email choices; settings and onboarding share one copy. */
export function usePreferencesQuery(userId: string | undefined, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: queryKeys.account.preferences(userId ?? ""),
    queryFn: ({ signal }) => requestPreferences(getAccessToken, signal),
    enabled: Boolean(userId),
  });
}

/** Saves preferences once (never retried) and shares the saved copy with every reader. */
export function useSavePreferences(userId: string | undefined, getAccessToken: TokenProvider) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (preferences: Preferences) =>
      // A save is not cancelled when the form closes; the server keeps it either way.
      requestPreferences(getAccessToken, new AbortController().signal, preferences),
    retry: false,
    onSuccess: (saved) => {
      if (!userId) return;
      // A save's reply may leave out the supported interests; keep the ones already loaded.
      client.setQueryData(queryKeys.account.preferences(userId), (previous: typeof saved | undefined) => ({
        ...saved,
        supportedInterests: saved.supportedInterests ?? previous?.supportedInterests,
      }));
    },
  });
}
