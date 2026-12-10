"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import { useMakeXCard } from "@/hooks/queries/x-card";
import { cardPath, readHandle } from "@/lib/x-card";
import { lastCardSnapshot, parseLastCard, readRef, rememberLastCard, rememberRef, subscribeLastCard } from "@/lib/x-card-visitor";
import { ApiError } from "@/services/api-client";
import type { CreateXCardResponse, XCard, XCardInterest } from "@/types/x-card";

/** Answers that offer the interests picker for the same handle instead of a card read from posts. */
const FALLBACKS = ["busy", "no_posts", "no_match", "unavailable"] as const;
export type FallbackReason = (typeof FALLBACKS)[number];

/** What the form says under the username field. */
export type CardNotice =
  /** The typed text can't be an X username (the form's own hint, or the server's 400). */
  | { kind: "invalid" }
  | { kind: "notFound"; username: string }
  /** The account opted out of cards: nothing is read or made for it, so no picker either. */
  | { kind: "optedOut"; username: string }
  /** Too many new cards from this device or network: no other way forward until then. */
  | { kind: "limited"; retryAfterSeconds: number }
  /** The API's per-address request limit. */
  | { kind: "tooManyTries" }
  | { kind: "error" };

export type CardMakerView =
  | { kind: "form"; notice?: CardNotice }
  /** Making the card, and then opening its page. */
  | { kind: "making"; from: "posts" | "interests" }
  /**
   * Reading X was busy: the posts card is tried again by itself after `seconds`. `turn` counts
   * the waits (1 to 3), so each wait is its own countdown.
   */
  | { kind: "queue"; username: string; seconds: number; turn: number }
  | { kind: "interests"; reason: FallbackReason; username: string; failed: boolean };

type TokenGetter = () => Promise<string | null>;

function fallbackReason(result: CreateXCardResponse | undefined): FallbackReason | undefined {
  return FALLBACKS.find((reason) => reason === result?.status);
}

function errorNotice(error: unknown): CardNotice {
  if (error instanceof ApiError && error.status === 400) return { kind: "invalid" };
  if (error instanceof ApiError && error.status === 429) return { kind: "tooManyTries" };
  return { kind: "error" };
}

/** The form's notice from the last posts request and the local check. Pure. */
export function formNotice(state: { invalid: boolean; error: unknown; result: CreateXCardResponse | undefined; username: string | undefined }): CardNotice | undefined {
  if (state.invalid) return { kind: "invalid" };
  if (state.error) return errorNotice(state.error);
  if (state.result?.status === "limited") return { kind: "limited", retryAfterSeconds: state.result.retryAfterSeconds };
  if (state.result?.status === "not_found" && state.username) return { kind: "notFound", username: state.username };
  if (state.result?.status === "opted_out" && state.username) return { kind: "optedOut", username: state.username };
  return undefined;
}

/**
 * Waits before each automatic retry of a busy posts card: 10 s, 20 s, then 30 s. Only a busy
 * answer the server marks `retryable` (it cost the visitor nothing and X billed nothing) is
 * retried, so waiting in line never uses up the visitor's daily reads; any other busy answer
 * goes straight to the interests picker, as does the last wait. Nothing else is retried.
 */
export const QUEUE_WAITS_SECONDS = [10, 20, 30] as const;

/** A wait in line: the handle and which wait this is (0-based, an index into the waits). */
type Queue = { username: string; turn: number };

/**
 * The /card flow: type an X username, make its card (from posts, or from three interests when
 * X can't be read), then open the card's page. Requests go through TanStack Query; this hook
 * derives the view and remembers the referring card and the last card made here.
 */
export function useCardMaker(getAccessToken: TokenGetter | undefined) {
  const router = useRouter();
  const [draft, setDraftText] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [queue, setQueue] = useState<Queue>();
  const posts = useMakeXCard(getAccessToken);
  const interests = useMakeXCard(getAccessToken);
  const busy = posts.isPending || interests.isPending;

  // A visitor from someone's card arrives on /card?ref=<id>; keep it for the card they make.
  useEffect(() => rememberRef(window.location.search), []);

  const lastCardText = useSyncExternalStore(subscribeLastCard, lastCardSnapshot, () => null);
  const lastCard = useMemo(() => parseLastCard(lastCardText), [lastCardText]);

  const open = useCallback(
    (card: XCard) => {
      rememberLastCard(card);
      router.push(cardPath(card.id));
    },
    [router],
  );

  const { reset: resetPosts, mutate: makeFromPosts } = posts;
  const { reset: resetInterests, mutate: makeFromInterests } = interests;

  /** Asks for the posts card; `turn` is how many busy waits came before this try. */
  const requestPosts = useCallback(
    (username: string, turn: number) =>
      makeFromPosts(
        { from: "posts", username, ref: readRef() },
        {
          onSuccess: (result) => {
            if (result.status === "ready") open(result.card);
            else if (result.status === "busy" && result.retryable && turn < QUEUE_WAITS_SECONDS.length) setQueue({ username, turn });
          },
        },
      ),
    [makeFromPosts, open],
  );

  // In line: try again once the wait is over. Leaving the page, a new username or picking
  // interests clears `queue`, which cancels the timer. Only a new wait restarts it.
  const retry = useEffectEvent((next: Queue) => {
    setQueue(undefined);
    requestPosts(next.username, next.turn + 1);
  });
  useEffect(() => {
    if (!queue) return;
    const timer = setTimeout(() => retry(queue), QUEUE_WAITS_SECONDS[queue.turn] * 1000);
    return () => clearTimeout(timer);
  }, [queue]);

  const setDraft = useCallback(
    (value: string) => {
      setDraftText(value);
      setInvalid(false);
      setQueue(undefined);
      if (busy) return;
      resetPosts();
      resetInterests();
    },
    [busy, resetInterests, resetPosts],
  );

  const submit = useCallback(() => {
    if (busy) return;
    const username = readHandle(draft);
    setQueue(undefined);
    resetPosts();
    resetInterests();
    if (!username) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    requestPosts(username, 0);
  }, [busy, draft, requestPosts, resetInterests, resetPosts]);

  const fallback = fallbackReason(posts.data);
  const fallbackUsername = posts.variables?.username;

  const pickInterests = useCallback(
    (picked: XCardInterest[]) => {
      if (busy || !fallbackUsername) return;
      makeFromInterests(
        { from: "interests", username: fallbackUsername, interests: picked, ref: readRef() },
        { onSuccess: (result) => result.status === "ready" && open(result.card) },
      );
    },
    [busy, fallbackUsername, makeFromInterests, open],
  );

  /** Out of the line and straight to the interests picker. */
  const skipQueue = useCallback(() => setQueue(undefined), []);

  /** From the picker back to the form, keeping what was typed. */
  const back = useCallback(() => {
    setQueue(undefined);
    resetPosts();
    resetInterests();
  }, [resetInterests, resetPosts]);

  let view: CardMakerView;
  if (posts.isPending || posts.data?.status === "ready") view = { kind: "making", from: "posts" };
  else if (interests.isPending || interests.data?.status === "ready") view = { kind: "making", from: "interests" };
  else if (interests.data?.status === "limited") view = { kind: "form", notice: { kind: "limited", retryAfterSeconds: interests.data.retryAfterSeconds } };
  else if (interests.data?.status === "opted_out" && fallbackUsername) view = { kind: "form", notice: { kind: "optedOut", username: fallbackUsername } };
  else if (queue) view = { kind: "queue", username: queue.username, seconds: QUEUE_WAITS_SECONDS[queue.turn], turn: queue.turn + 1 };
  else if (fallback && fallbackUsername) view = { kind: "interests", reason: fallback, username: fallbackUsername, failed: interests.isError || interests.data !== undefined };
  else view = { kind: "form", notice: formNotice({ invalid, error: posts.error, result: posts.data, username: posts.variables?.username }) };

  return { view, draft, setDraft, submit, pickInterests, skipQueue, back, lastCard };
}

/** Whole seconds left of a `seconds` countdown that starts when the caller mounts. */
export function useCountdown(seconds: number) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const timer = setInterval(() => setLeft((current) => Math.max(0, current - 1)), 1000);
    return () => clearInterval(timer);
  }, []);
  return left;
}
