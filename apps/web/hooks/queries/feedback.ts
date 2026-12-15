"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { listFeedback, submitFeedback } from "@/services/feedback-service";
import type { FeedbackTicket, FeedbackTicketInput } from "@/types";

type TokenProvider = () => Promise<string | null>;

/** Tickets this wallet has sent. Without a session there is nothing to list. */
export function useFeedbackTickets(wallet: string, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: queryKeys.wallet.feedback(wallet),
    queryFn: async ({ signal }) => {
      const token = await getAccessToken();
      return token ? listFeedback(wallet, token, signal) : [];
    },
  });
}

/** Sends one ticket (never retried) and puts it at the top of the wallet's history. */
export function useSubmitFeedback(wallet: string, getAccessToken: TokenProvider, signInAgain: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: FeedbackTicketInput) => {
      const token = await getAccessToken();
      if (!token) throw new Error(signInAgain);
      return submitFeedback(input, wallet, token);
    },
    retry: false,
    onSuccess: (ticket) => {
      client.setQueryData<FeedbackTicket[]>(queryKeys.wallet.feedback(wallet), (current) => [ticket, ...(current ?? [])]);
    },
  });
}
