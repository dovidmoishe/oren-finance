"use client";

import { queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { queryKeys } from "@/lib/query/keys";
import { CardRenderBusyError, createInterestsCard, createXCard, getXCardWall, loadCardImage, loadCardVideo, optOutXCard } from "@/services/x-card-service";
import type { XCard, XCardInterest, XCardWallResponse } from "@/types/x-card";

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

/** The API caches the wall for about 30 s, so reading it more often gains nothing. */
const WALL_STALE_MS = 30_000;

/** Later pages can repeat a card when new ones arrive in between; the first copy stays. Pure. */
export function mergeWallPages(pages: readonly XCardWallResponse[]): XCard[] {
  const seen = new Set<string>();
  return pages.flatMap((page) => page.cards).filter((card) => (seen.has(card.id) ? false : (seen.add(card.id), true)));
}

/**
 * The public wall of posts cards, newest first, 24 a page. The /card page reads the same
 * query for its live count and the "meanwhile" lines, so one request serves all three.
 */
export function useCardWall() {
  const query = useInfiniteQuery({
    queryKey: queryKeys.card.wall(),
    // The first page has no cursor ("").
    queryFn: ({ pageParam, signal }) => getXCardWall(pageParam || undefined, signal),
    initialPageParam: "",
    getNextPageParam: (last) => last.next,
    staleTime: WALL_STALE_MS,
  });
  const cards = useMemo(() => mergeWallPages(query.data?.pages ?? []), [query.data]);
  return { ...query, cards, total: query.data?.pages[0]?.total };
}

/** Opts a handle out of cards. Public: anyone may, as it only removes. */
/** Opts a handle out; the wall is dropped so the next visit refetches it without that handle's cards. */
export function useOptOutXCard() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (username: string) => optOutXCard({ username }),
    onSuccess: () => client.removeQueries({ queryKey: queryKeys.card.wall() }),
  });
}
