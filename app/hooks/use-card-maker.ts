"use client";

import { useCallback, useEffect, useRef } from "react";
import type { OrenAuth } from "@/components/auth/auth-context";
import { useMakeXCard, useMyXCard } from "@/hooks/queries/x-card";
import { readIntent, readRef, rememberRef, writeIntent } from "@/lib/x-card-intent";
import type { CreateXCardResponse, XCard, XCardInterest } from "@/types/x-card";

/** Why the interests picker is showing instead of a card read from posts. */
export type FallbackReason = Exclude<CreateXCardResponse["status"], "ready" | "link_x">;

export type CardMakerView =
  | { kind: "intro" }
  | { kind: "checking" }
  | { kind: "link" }
  | { kind: "make" }
  | { kind: "making"; from: "posts" | "interests" }
  | { kind: "interests"; reason: FallbackReason }
  | { kind: "done"; card: XCard }
  | { kind: "error" };

type CardAuth = Pick<OrenAuth, "authenticated" | "userId" | "x" | "getAccessToken" | "linkX" | "signInWithX" | "open">;

/** Where a finished request leaves the flow; undefined when the account's card shows instead. */
function afterResult(result: CreateXCardResponse | undefined): CardMakerView | undefined {
  if (!result || result.status === "ready") return undefined;
  if (result.status === "link_x") return { kind: "link" };
  return { kind: "interests", reason: result.status };
}

/**
 * The /card flow: sign in, link X, make the card (from posts, or from interests when X
 * can't be read), then show it. Server state lives in TanStack Query; this hook only
 * derives the view and carries the visitor's intent across sign-in and the trip to X.
 */
export function useCardMaker(auth: CardAuth) {
  const { authenticated, userId, getAccessToken, linkX, signInWithX, open } = auth;
  const xUsername = auth.x?.username;
  const signedInUser = authenticated ? userId : undefined;
  const mine = useMyXCard(signedInUser, xUsername, getAccessToken);
  const making = useMakeXCard(signedInUser, xUsername, getAccessToken);
  const { mutate, reset, isPending } = making;

  // A visitor from someone's card arrives on /card?ref=<id>; keep it through sign-in and X.
  useEffect(() => rememberRef(window.location.search), []);

  const make = useCallback(() => {
    if (isPending) return;
    writeIntent(undefined);
    mutate({ from: "posts", ref: readRef() });
  }, [isPending, mutate]);

  const makeFromInterests = useCallback(
    (interests: XCardInterest[]) => {
      if (isPending) return;
      mutate({ from: "interests", interests, ref: readRef() });
    },
    [isPending, mutate],
  );

  // Continue what the visitor asked for before signing in or linking X, once per answer.
  const handled = useRef<typeof mine.data>(undefined);
  useEffect(() => {
    const data = mine.data;
    if (!data || handled.current === data || isPending) return;
    handled.current = data;
    const intent = readIntent();
    if (data.card) writeIntent(undefined);
    else if (!data.xLinked && intent === "link") {
      // They chose Connect X before signing in: go straight on to X.
      writeIntent("make");
      linkX();
    } else if (data.xLinked && intent) make();
  }, [mine.data, isPending, linkX, make]);

  // Signed out, Connect X is the sign-up: one trip to X makes the Oren account with X
  // linked, and the card is made on return. No email or wallet first.
  const connect = useCallback(() => {
    reset();
    writeIntent("make");
    if (authenticated) linkX();
    else signInWithX();
  }, [authenticated, linkX, reset, signInWithX]);

  // Someone with an Oren account already signs in to it first, then links X there, so
  // their card lands on the account they have rather than a new one.
  const signInFirst = useCallback(() => {
    reset();
    writeIntent("link");
    open();
  }, [open, reset]);

  const fallback = afterResult(making.data);
  let view: CardMakerView;
  if (!authenticated) view = { kind: "intro" };
  else if (making.isPending) view = { kind: "making", from: making.variables.from };
  else if (making.isError) view = { kind: "error" };
  else if (fallback) view = fallback;
  else if (mine.data?.card) view = { kind: "done", card: mine.data.card };
  else if (mine.isError) view = { kind: "error" };
  else if (!mine.data) view = { kind: "checking" };
  else view = mine.data.xLinked ? { kind: "make" } : { kind: "link" };

  // A failed status check is retried as a check: retrying it as a make would pay for an X read.
  const { refetch } = mine;
  const failedMake = making.isError;
  const retry = useCallback(() => {
    if (failedMake) make();
    else void refetch();
  }, [failedMake, make, refetch]);

  return {
    view,
    xUsername,
    make,
    retry,
    makeFromInterests,
    connect,
    signInFirst,
    /** After a delete the account has no card: start over from "make". */
    cleared: reset,
  };
}
