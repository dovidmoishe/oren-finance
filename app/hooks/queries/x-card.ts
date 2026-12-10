"use client";

import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { CardRenderBusyError, createInterestsCard, createXCard, loadCardImage, loadCardVideo } from "@/services/x-card-service";
import type { XCard, XCardInterest } from "@/types/x-card";

type TokenGetter = () => Promise<string | null>;

export type MakeXCardInput =
  | { from: "posts"; username: string; ref?: string }
  | { from: "interests"; username: string; interests: XCardInterest[]; ref?: string };

/**
 * Makes the card of a typed X username, from its posts or from three interests. Public:
 * `getAccessToken` is passed only for a signed-in visitor.
 */
export function useMakeXCard(getAccessToken: TokenGetter | undefined) {
  return useMutation({
    mutationFn: ({ ref, ...input }: MakeXCardInput) => {
      const extra = ref ? { ref } : {};
      return input.from === "posts"
        ? createXCard({ username: input.username, ...extra }, getAccessToken)
        : createInterestsCard({ username: input.username, interests: input.interests, ...extra }, getAccessToken);
    },
  });
}

/** Longest wait a busy or limited render is retried after; a longer Retry-After ends in an error. */
const MAX_RENDER_WAIT_MS = 30_000;

/**
 * A busy or limited renderer is retried a few times, backing off from 5 s to 30 s and never
 * sooner than its Retry-After, with a little jitter so many clients don't return together.
 * Other failures are retried twice.
 */
export const renderRetry = {
  retry: (failures: number, error: Error) =>
    error instanceof CardRenderBusyError ? failures < 5 && error.retryAfterMs <= MAX_RENDER_WAIT_MS : failures < 2,
  retryDelay: (failures: number, error: Error) => {
    if (!(error instanceof CardRenderBusyError)) return Math.min(1000 * 2 ** failures, 8000);
    const backoff = Math.min(5000 * 2 ** failures, MAX_RENDER_WAIT_MS);
    return Math.max(error.retryAfterMs, backoff) + Math.floor(Math.random() * 1000);
  },
};

/**
 * Whole minutes to wait when the renderer refused for its limit (429) and asked for a
 * longer wait than is retried; undefined for any other failure.
 */
export function renderLimitMinutes(error: unknown): number | undefined {
  if (!(error instanceof CardRenderBusyError) || !error.limited) return undefined;
  return Math.max(1, Math.ceil(error.retryAfterMs / 60_000));
}

/** The share image as a file. Share sheets need it while the tap still counts, so it loads ahead. */
export function cardImageQuery(card: Pick<XCard, "id" | "username">) {
  return queryOptions({
    queryKey: queryKeys.card.image(card.id),
    queryFn: ({ signal }) => loadCardImage(card, signal),
    staleTime: Infinity,
    ...renderRetry,
  });
}

/** The personalized reveal video, encoded on demand once the person asks for it. */
export function useCardVideo(card: Pick<XCard, "id" | "username">, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.card.video(card.id),
    queryFn: ({ signal }) => loadCardVideo(card, signal),
    enabled,
    staleTime: Infinity,
    ...renderRetry,
  });
}
