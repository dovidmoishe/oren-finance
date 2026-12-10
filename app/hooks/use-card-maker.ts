"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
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
  /** Too many new cards from this device or network: no other way forward until then. */
  | { kind: "limited"; retryAfterSeconds: number }
  /** The API's per-address request limit. */
  | { kind: "tooManyTries" }
  | { kind: "error" };

export type CardMakerView =
  | { kind: "form"; notice?: CardNotice }
  /** Making the card, and then opening its page. */
  | { kind: "making"; from: "posts" | "interests" }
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
  return undefined;
}

/**
 * The /card flow: type an X username, make its card (from posts, or from three interests when
 * X can't be read), then open the card's page. Requests go through TanStack Query; this hook
 * derives the view and remembers the referring card and the last card made here.
 */
export function useCardMaker(getAccessToken: TokenGetter | undefined) {
  const router = useRouter();
  const [draft, setDraftText] = useState("");
  const [invalid, setInvalid] = useState(false);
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

  const setDraft = useCallback(
    (value: string) => {
      setDraftText(value);
      setInvalid(false);
      if (busy) return;
      resetPosts();
      resetInterests();
    },
    [busy, resetInterests, resetPosts],
  );

  const submit = useCallback(() => {
    if (busy) return;
    const username = readHandle(draft);
    resetPosts();
    resetInterests();
    if (!username) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    makeFromPosts({ from: "posts", username, ref: readRef() }, { onSuccess: (result) => result.status === "ready" && open(result.card) });
  }, [busy, draft, makeFromPosts, open, resetInterests, resetPosts]);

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

  /** From the picker back to the form, keeping what was typed. */
  const back = useCallback(() => {
    resetPosts();
    resetInterests();
  }, [resetInterests, resetPosts]);

  let view: CardMakerView;
  if (posts.isPending || posts.data?.status === "ready") view = { kind: "making", from: "posts" };
  else if (interests.isPending || interests.data?.status === "ready") view = { kind: "making", from: "interests" };
  else if (interests.data?.status === "limited") view = { kind: "form", notice: { kind: "limited", retryAfterSeconds: interests.data.retryAfterSeconds } };
  else if (fallback && fallbackUsername) view = { kind: "interests", reason: fallback, username: fallbackUsername, failed: interests.isError || interests.data !== undefined };
  else view = { kind: "form", notice: formNotice({ invalid, error: posts.error, result: posts.data, username: posts.variables?.username }) };

  return { view, draft, setDraft, submit, pickInterests, back, lastCard };
}
