"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { useCreateXCardBasket } from "@/hooks/queries/x-card-basket";
import {
  basketFailure,
  basketPlan,
  basketProblem,
  basketRequest,
  clearBasketIntent,
  DEFAULT_BASKET_AMOUNT,
  minimumBasketUsd,
  previewSplit,
  readBasketAmount,
  takeBasketIntent,
  writeBasketIntent,
} from "@/lib/x-card-basket";
import { useT } from "@/i18n/i18n";
import { financialExecutionEnabled } from "@/services/environment";
import type { BasketResponse } from "@/types";
import type { XCard } from "@/types/x-card";

/** Who is building: the card's owner, or a visitor (who might still turn out to be the owner). */
export type BasketViewer = "owner" | "visitor";

/** What stands between the person and building the basket, in the order they meet it. */
export type BasketAccount = "previewDisabled" | "signedOut" | "emailNeeded" | "walletPreparing" | "walletFailed" | "ready";

/** How long a closed sign-in window waits for Privy to report the sign-in before the saved sheet is dropped. */
const SIGN_IN_SETTLE_MS = 1500;

/**
 * The "build a basket from this card" flow: the sheet's picks and amount, the preview
 * split, sign-in with a way back to this card, the build request, and the hand-off to
 * the shared basket review that prepares and signs each leg.
 */
export function useCardBasket(card: XCard, viewer: BasketViewer) {
  const auth = useOrenAuth();
  const t = useT();
  const plan = useMemo(() => basketPlan(card), [card]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [amount, setAmountText] = useState(DEFAULT_BASKET_AMOUNT);
  const [unticked, setUnticked] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState<BasketResponse>();
  // Set on blur and on submit: from then on an amount problem shows while typing.
  const [amountChecked, setAmountChecked] = useState(false);
  // The sheet closed for Privy's "add email" window and reopens when it closes.
  const [linkingEmail, setLinkingEmail] = useState(false);
  // A new email account comes back from sign-in with Add money queued; this page shows it only when asked here.
  const [depositAsked, setDepositAsked] = useState(false);
  // Add money reaches the session a render later; once it has opened here and closed,
  // forget the ask so a deposit queued later by sign-in isn't shown on this page.
  const [depositShown, setDepositShown] = useState(false);
  if (depositAsked && auth.depositOpen && !depositShown) setDepositShown(true);
  if (depositShown && !auth.depositOpen) {
    setDepositShown(false);
    setDepositAsked(false);
  }
  const creation = useCreateXCardBasket(card.id, auth.getAccessToken);
  const { reset, mutate } = creation;

  const kept = useMemo(() => new Set(plan.rows.map((row) => row.pick.assetId).filter((id) => !unticked.includes(id))), [plan, unticked]);
  const reading = readBasketAmount(amount);
  const amountUsd = reading.ok ? reading.usd : undefined;
  const preview = useMemo(() => previewSplit(plan.rows, kept, amountUsd), [plan, kept, amountUsd]);
  const problem = basketProblem(amountUsd, kept.size);
  /** Why the typed amount can't be read, when it can't. */
  const amountIssue = reading.ok ? undefined : reading.reason;
  // Not on every keystroke: an unreadable amount shows at once, a short or empty one after blur or submit.
  const problemShown = problem === "noStocks" || (problem !== undefined && (amountChecked || (amountIssue !== undefined && amountIssue !== "empty")));

  // Back from sign-in (or a reload during it): reopen the sheet as it was left on this card.
  useEffect(() => {
    if (!auth.authenticated) return;
    // A frame later, so Privy's own sign-in dialog has closed before the sheet opens over it.
    const frame = window.requestAnimationFrame(() => {
      const intent = takeBasketIntent(card.id);
      if (!intent) return;
      setAmountText(intent.amount);
      setUnticked(intent.unticked);
      setSheetOpen(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [auth.authenticated, card.id]);

  // A sign-in or "add email" window that closes: reopen the sheet after adding an email
  // (or giving up on it), and forget the saved sheet when sign-in was closed signed out.
  // Wallet sign-in swaps Oren's dialog for Privy's, so a close waits briefly for either.
  const signInOpen = Boolean(auth.signInOpen);
  const sawSignIn = useRef(false);
  useEffect(() => {
    if (signInOpen) {
      sawSignIn.current = true;
      return;
    }
    if (!sawSignIn.current) return;
    if (linkingEmail) {
      sawSignIn.current = false;
      const frame = window.requestAnimationFrame(() => {
        setLinkingEmail(false);
        setSheetOpen(true);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (auth.authenticated) {
      sawSignIn.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      sawSignIn.current = false;
      clearBasketIntent();
    }, SIGN_IN_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [signInOpen, linkingEmail, auth.authenticated]);

  const checkAmount = useCallback(() => setAmountChecked(true), []);

  const setAmount = useCallback((value: string) => {
    reset();
    setAmountText(value);
  }, [reset]);

  const toggle = useCallback((assetId: string) => {
    reset();
    setUnticked((current) => (current.includes(assetId) ? current.filter((id) => id !== assetId) : [...current, assetId]));
  }, [reset]);

  let account: BasketAccount;
  if (!financialExecutionEnabled) account = "previewDisabled";
  else if (!auth.authenticated) account = "signedOut";
  else if (auth.address) account = "ready";
  else if (auth.walletNeedsEmail) account = "emailNeeded";
  else account = auth.error && !auth.walletPreparing ? "walletFailed" : "walletPreparing";

  const submit = () => {
    setAmountChecked(true);
    if (account !== "ready" || problem || amountUsd === undefined || creation.isPending) return;
    mutate(basketRequest(plan.rows, kept, amountUsd));
  };

  // Privy's sign-in sits under an open modal dialog, so the sheet closes first and reopens after.
  const signIn = () => {
    writeBasketIntent({ cardId: card.id, amount, unticked });
    setSheetOpen(false);
    auth.open();
  };

  // Privy's "add email" window sits under an open modal dialog too. Once the email is
  // linked, the session creates the wallet and the reopened sheet moves on by itself.
  const addEmail = () => {
    setSheetOpen(false);
    setLinkingEmail(true);
    auth.linkEmail();
  };

  // The server's basket explains itself in English; say the same from the card, in the visitor's language.
  const thesis = card.source === "interests" ? t("card.basket.thesis.interests", { username: card.username })
    : plan.source === "ai" ? t("card.basket.thesis.ai", { username: card.username })
      : t("card.basket.thesis.equal", { username: card.username });
  const localized = (basket: BasketResponse): BasketResponse => ({ ...basket, thesis });

  const review = (basket: BasketResponse) => {
    setSheetOpen(false);
    setReviewing(localized(basket));
  };

  const closeReview = () => {
    setReviewing(undefined);
    reset();
  };

  const ownCard = viewer === "owner" || (auth.x?.username?.toLowerCase() === card.username.toLowerCase());

  return {
    plan,
    /** Whose posts set the split, for the label. */
    splitLabel: plan.source === "equal" ? ({ kind: "equal" } as const) : ownCard ? ({ kind: "yours" } as const) : ({ kind: "theirs", username: card.username } as const),
    sheetOpen,
    openSheet: () => {
      // Opening it by hand starts from what's on screen, not a sheet saved earlier.
      clearBasketIntent();
      setSheetOpen(true);
    },
    closeSheet: () => setSheetOpen(false),
    amount,
    setAmount,
    checkAmount,
    amountIssue,
    problemShown,
    kept,
    toggle,
    preview,
    problem,
    minimumUsd: minimumBasketUsd(Math.max(1, kept.size)),
    account,
    retryWallet: () => void auth.createWallet(),
    signIn,
    addEmail,
    /** Opens Add money for the signed-in wallet; it shows over the sheet. */
    addMoney: () => {
      setDepositAsked(true);
      auth.openDeposit();
    },
    depositOpen: depositAsked && auth.depositOpen,
    submit,
    building: creation.isPending,
    basket: creation.data ? localized(creation.data.basket) : undefined,
    failure: creation.error ? basketFailure(creation.error) : undefined,
    /** Kept stocks the server left out because they can't be traded right now. */
    dropped: creation.data?.dropped ?? [],
    startOver: reset,
    reviewing,
    review,
    closeReview,
  };
}

export type CardBasketState = ReturnType<typeof useCardBasket>;
