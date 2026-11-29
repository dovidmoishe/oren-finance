"use client";

import { ArrowUpRight, Check, Copy, Download, LoaderCircle, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { browserHasPrivySession } from "@/components/auth/privy-session-hint";
import { absoluteUrl } from "@/lib/seo";
import { cardImagePath, cardPath, cardRarity, shareIntentUrl, withArticle } from "@/lib/x-card";
import { createXCard, deleteXCard, getMyXCard } from "@/services/x-card-service";
import type { XCard } from "@/types/x-card";
import { TradingCard, TradingCardBack, type TradingCardData } from "./trading-card";
import { XLogo } from "./x-logo";

type Problem = "busy" | "no_posts" | "no_match" | "unavailable" | "error";
type Phase =
  | { kind: "intro" }
  | { kind: "checking" }
  | { kind: "link" }
  | { kind: "make" }
  | { kind: "making" }
  | { kind: "done"; card: XCard }
  | { kind: "problem"; problem: Problem };

/** What the visitor already asked for, kept across sign-in and the trip to X. */
const INTENT_KEY = "oren.card.intent";
const INTENT_MS = 15 * 60_000;
type Intent = "link" | "make";

function readIntent(): Intent | undefined {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(INTENT_KEY) ?? "null") as { step?: Intent; at?: number } | null;
    if (value?.step && typeof value.at === "number" && Date.now() - value.at < INTENT_MS) return value.step;
  } catch {
    /* Optional storage. */
  }
  return undefined;
}

function writeIntent(step: Intent | undefined) {
  try {
    if (step) window.sessionStorage.setItem(INTENT_KEY, JSON.stringify({ step, at: Date.now() }));
    else window.sessionStorage.removeItem(INTENT_KEY);
  } catch {
    /* Optional storage. */
  }
}

const noop = () => () => {};

export const EXAMPLE_CARD: TradingCardData = {
  id: "example-card",
  number: 42,
  username: "yourhandle",
  name: "You",
  label: "Coffee-fuelled builder",
  picks: [
    { assetId: "", ticker: "NVDA", name: "NVIDIA", theme: "late-night coding sessions", posts: 6 },
    { assetId: "", ticker: "SBUX", name: "Starbucks", theme: "morning coffee runs", posts: 4 },
    { assetId: "", ticker: "TSLA", name: "Tesla", theme: "road trip plans", posts: 3 },
  ],
};

const PROBLEMS: Record<Problem, { title: string; body: string; retry: boolean }> = {
  busy: { title: "Lots of cards today.", body: "Oren makes a limited number each day. Try again tomorrow.", retry: true },
  no_posts: { title: "We couldn't read your posts.", body: "Oren reads public, original posts. Protected and brand-new accounts don't work yet.", retry: true },
  no_match: { title: "Nothing matched yet.", body: "Your recent posts didn't point to any stock Oren lists. Post a bit more and try again later.", retry: false },
  unavailable: { title: "Cards are paused.", body: "Making new cards is off for now. Try again later.", retry: true },
  error: { title: "Something went wrong.", body: "Your card wasn't made. Try again.", retry: true },
};

const MAKING_STEPS = ["Reading your recent posts", "Matching them to stocks", "Drawing your card"];

export function CardMaker() {
  const auth = useOrenAuth();
  const sessionHint = useSyncExternalStore(noop, browserHasPrivySession, () => false);
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [step, setStep] = useState(0);
  const making = useRef(false);
  const { getAccessToken, linkX } = auth;
  const xUsername = auth.x?.username;

  const make = useCallback(async () => {
    if (making.current) return;
    making.current = true;
    writeIntent(undefined);
    setPhase({ kind: "making" });
    try {
      const result = await createXCard(getAccessToken);
      if (result.status === "ready") setPhase({ kind: "done", card: result.card });
      else if (result.status === "link_x") setPhase({ kind: "link" });
      else setPhase({ kind: "problem", problem: result.status });
    } catch {
      setPhase({ kind: "problem", problem: "error" });
    } finally {
      making.current = false;
    }
  }, [getAccessToken]);

  // Once signed in, ask the API for this account's card. Linking X changes the answer.
  useEffect(() => {
    if (!auth.authenticated || !auth.userId) return;
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      if (active && !making.current) setPhase((current) => (current.kind === "done" ? current : { kind: "checking" }));
    });
    getMyXCard(getAccessToken, controller.signal)
      .then((mine) => {
        if (!active || making.current) return;
        const intent = readIntent();
        if (mine.card) {
          writeIntent(undefined);
          setPhase({ kind: "done", card: mine.card });
        } else if (!mine.xLinked) {
          setPhase({ kind: "link" });
          // They chose Connect X before signing in: go straight on to X.
          if (intent === "link") {
            writeIntent("make");
            linkX();
          }
        } else if (intent) {
          void make();
        } else {
          setPhase({ kind: "make" });
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) setPhase({ kind: "problem", problem: "error" });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [auth.authenticated, auth.userId, xUsername, getAccessToken, linkX, make]);

  useEffect(() => {
    if (phase.kind !== "making") return;
    const timers = [setTimeout(() => setStep(1), 3_500), setTimeout(() => setStep(2), 10_000)];
    return () => {
      timers.forEach(clearTimeout);
      setStep(0);
    };
  }, [phase.kind]);

  const signedOut = !auth.authenticated;
  const restoring = signedOut && sessionHint && !auth.ready && !auth.restoreTimedOut && !auth.restoreError;
  const view: Phase = signedOut ? { kind: "intro" } : phase;

  const connect = () => {
    if (signedOut) {
      writeIntent("link");
      auth.open();
      return;
    }
    writeIntent("make");
    linkX();
  };

  const card = view.kind === "done" ? view.card : undefined;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-[44px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-[48px]">
      <div className="mx-auto flex max-w-[520px] flex-col items-center text-center lg:mx-0 lg:items-start lg:text-left">
        <h1 className="text-[clamp(2.4rem,5vw,3.9rem)] font-medium leading-[1] tracking-[-.055em] text-balance" id="card-heading">
          {card ? (
            <>
              You pulled {withArticle(cardRarity(card.id))}.<span className="block text-valley-muted">Share it on X.</span>
            </>
          ) : (
            <>
              Your X timeline,<span className="block text-valley-muted">in stocks.</span>
            </>
          )}
        </h1>
        <p className="mt-[18px] max-w-[440px] text-pretty text-[16px] leading-[1.6] text-[#474139] at-most-767:text-[15px]">
          {card
            ? "Post it with the prefilled text, or download the image and attach it yourself."
            : "Connect X and Oren turns your recent posts into a collectible card: the three stocks they point to, your rarity and your number."}
        </p>

        <div aria-live="polite" className="mt-[28px] flex w-full flex-col items-center lg:items-start">
          {view.kind === "intro" || view.kind === "link" ? (
            <PrimaryButton busy={restoring} onClick={connect}>
              <XLogo className="size-[15px]" /> {restoring ? "Restoring your sign-in" : "Connect X"}
            </PrimaryButton>
          ) : null}
          {view.kind === "checking" ? (
            <PrimaryButton busy disabled>
              Checking your account
            </PrimaryButton>
          ) : null}
          {view.kind === "make" ? (
            <PrimaryButton onClick={() => void make()}>
              Make my card{xUsername ? ` as @${xUsername}` : ""}
            </PrimaryButton>
          ) : null}
          {view.kind === "making" ? <MakingSteps step={step} /> : null}
          {view.kind === "problem" ? <ProblemNote onRetry={() => void make()} problem={view.problem} /> : null}
          {card ? <ShareActions card={card} /> : null}
        </div>

        {card ? null : (
          <p className="mt-[18px] max-w-[440px] text-pretty text-[12.5px] leading-[1.6] text-[#8a8378]">
            Read-only. Oren reads up to 30 recent public posts once and keeps only the card. For fun, not a recommendation.
          </p>
        )}
      </div>

      <div className="relative mx-auto grid w-full max-w-[420px] place-items-center py-[8px]">
        <span aria-hidden className="pointer-events-none absolute inset-[-10%] -z-1 rounded-full bg-[radial-gradient(closest-side,rgb(244_191_174/.55),rgb(175_167_202/.25)_55%,transparent)] blur-2xl" />
        {card ? (
          <div className="w-full [perspective:1400px]" key={card.id}>
            <div className="animate-[card-reveal_.9s_cubic-bezier(.2,.8,.2,1)] [transform-style:preserve-3d] motion-reduce:animate-none">
              <TradingCard card={card} className="mx-auto" />
            </div>
          </div>
        ) : view.kind === "making" ? (
          <TradingCardBack busy className="mx-auto" />
        ) : (
          <div className="relative w-full">
            <TradingCardBack className="absolute inset-x-0 top-0 mx-auto max-w-[340px]! translate-x-[16%] rotate-[8deg] opacity-90 at-most-767:hidden" />
            <TradingCard card={EXAMPLE_CARD} className="relative mx-auto -rotate-[3deg]" rarity="Rare" />
            <p className="mt-[18px] text-center font-mono text-[10px] uppercase tracking-[.1em] text-[#969083]">Example card</p>
          </div>
        )}
      </div>

      {card ? (
        <CardFooter
          card={card}
          onDeleted={() => setPhase({ kind: "make" })}
        />
      ) : null}
    </div>
  );
}

function PrimaryButton({ children, busy = false, disabled = false, onClick }: { children: React.ReactNode; busy?: boolean; disabled?: boolean; onClick?: () => void }) {
  return (
    <button
      aria-busy={busy || undefined}
      className="inline-flex min-h-[48px] items-center justify-center gap-[9px] rounded-full bg-valley-ink px-[24px] text-[15px]! font-medium! text-white shadow-[0_12px_26px_-12px_rgb(18_15_11/.55)] transition-[transform,background-color] duration-150 hover:bg-[#2b2620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] disabled:cursor-default disabled:opacity-70 disabled:active:scale-100 motion-reduce:transition-none"
      disabled={disabled || busy}
      onClick={onClick}
      type="button"
    >
      {busy ? <LoaderCircle aria-hidden className="size-[16px] animate-spin motion-reduce:animate-none" /> : null}
      {children}
    </button>
  );
}

function MakingSteps({ step }: { step: number }) {
  return (
    <ol aria-label="Making your card" className="grid w-full max-w-[340px] gap-[8px] text-left">
      {MAKING_STEPS.map((label, index) => {
        const state = index < step ? "done" : index === step ? "active" : "next";
        return (
          <li
            className="flex items-center gap-[10px] rounded-[14px] bg-white/80 px-[14px] py-[10px] text-[14px] shadow-[0_0_0_1px_rgb(40_30_60/.06)] data-[state=next]:text-[#9a9186]"
            data-state={state}
            key={label}
          >
            <span aria-hidden className="grid size-[18px] place-items-center">
              {state === "done" ? (
                <Check className="size-[15px] text-brand-text" strokeWidth={2.6} />
              ) : state === "active" ? (
                <LoaderCircle className="size-[15px] animate-spin text-brand-text motion-reduce:animate-none" />
              ) : (
                <span className="size-[6px] rounded-full bg-[#cfc8bd]" />
              )}
            </span>
            {label}
            <span className="sr-only">{state === "done" ? "(done)" : state === "active" ? "(in progress)" : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ProblemNote({ problem, onRetry }: { problem: Problem; onRetry: () => void }) {
  const copy = PROBLEMS[problem];
  return (
    <div className="w-full max-w-[440px] rounded-[18px] bg-white/85 px-[18px] py-[16px] text-left shadow-[0_0_0_1px_rgb(40_30_60/.07)]" role="status">
      <p className="text-[15px] font-medium tracking-[-.02em] text-valley-ink">{copy.title}</p>
      <p className="mt-[4px] text-pretty text-[14px] leading-[1.6] text-valley-muted">{copy.body}</p>
      {copy.retry ? (
        <button className="mt-[12px] inline-flex min-h-[36px] items-center gap-[6px] text-[13.5px]! font-medium! text-brand-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={onRetry} type="button">
          <RotateCcw aria-hidden className="size-[14px]" /> Try again
        </button>
      ) : null}
    </div>
  );
}

function ShareActions({ card }: { card: XCard }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_800);
    return () => clearTimeout(timer);
  }, [copied]);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(absoluteUrl(cardPath(card.id)));
      setCopied(true);
    } catch {
      /* Clipboard can be blocked; the link is still on the page. */
    }
  };
  const secondary =
    "inline-flex min-h-[48px] items-center justify-center gap-[8px] rounded-full bg-white px-[20px] text-[14.5px] font-medium text-valley-ink shadow-[0_0_0_1px_rgb(40_30_60/.1),0_8px_20px_-14px_rgb(70_50_90/.45)] transition-[transform,box-shadow] duration-150 hover:shadow-[0_0_0_1px_rgb(40_30_60/.18),0_8px_20px_-14px_rgb(70_50_90/.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] motion-reduce:transition-none";
  return (
    <div className="flex flex-wrap items-center justify-center gap-[10px] lg:justify-start">
      <a
        className="inline-flex min-h-[48px] items-center justify-center gap-[9px] rounded-full bg-valley-ink px-[24px] text-[15px] font-medium text-white shadow-[0_12px_26px_-12px_rgb(18_15_11/.55)] transition-[transform,background-color] duration-150 hover:bg-[#2b2620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] motion-reduce:transition-none"
        href={shareIntentUrl(card)}
        rel="noopener noreferrer"
        target="_blank"
      >
        <XLogo className="size-[15px]" /> Post on X
      </a>
      <a className={secondary} download href={cardImagePath(card.id, true)}>
        <Download aria-hidden className="size-[16px]" /> Download image
      </a>
      <button aria-label={copied ? "Link copied" : "Copy link"} className={`${secondary} w-[48px] px-0`} onClick={() => void copyLink()} title="Copy link" type="button">
        {copied ? <Check aria-hidden className="shrink-0 text-brand-text" size={16} strokeWidth={2.6} /> : <Copy aria-hidden className="shrink-0" size={16} />}
      </button>
      <span aria-live="polite" className="sr-only">{copied ? "Link copied" : ""}</span>
    </div>
  );
}

function CardFooter({ card, onDeleted }: { card: XCard; onDeleted: () => void }) {
  const { getAccessToken } = useOrenAuth();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const remove = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setDeleting(true);
    setFailed(false);
    try {
      await deleteXCard(getAccessToken, card.id);
      onDeleted();
    } catch {
      setFailed(true);
    } finally {
      setDeleting(false);
      setConfirming(false);
    }
  };
  return (
    <div className="flex flex-col gap-[14px] border-t border-valley-line/80 pt-[22px] lg:col-span-2 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center justify-center gap-[8px] lg:justify-start">
        <span className="text-[13px] text-valley-muted">Look closer in Oren:</span>
        {card.picks.map((pick) => (
          // A full page load: the app starts its own sign-in, and a second one in this page never finishes.
          <a
            className="inline-flex min-h-[34px] items-center gap-[4px] rounded-full bg-white/80 px-[12px] text-[13px] font-medium text-valley-ink shadow-[0_0_0_1px_rgb(40_30_60/.08)] transition-shadow hover:shadow-[0_0_0_1px_rgb(40_30_60/.18)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={`/app/stocks/${encodeURIComponent(pick.assetId)}`}
            key={pick.ticker}
          >
            {pick.ticker} <ArrowUpRight aria-hidden className="size-[13px] text-valley-muted" />
          </a>
        ))}
      </div>
      <div className="flex items-center justify-center gap-[10px]" role="status">
        {failed ? <span className="text-[13px] text-valley-muted">Couldn&apos;t delete it. Try again.</span> : null}
        <button
          className="inline-flex min-h-[36px] items-center gap-[6px] rounded-full px-[10px] text-[13px]! text-valley-muted transition-colors hover:text-valley-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60"
          disabled={deleting}
          onBlur={() => setConfirming(false)}
          onClick={() => void remove()}
          type="button"
        >
          {deleting ? <LoaderCircle aria-hidden className="size-[14px] animate-spin motion-reduce:animate-none" /> : <Trash2 aria-hidden className="size-[14px]" />}
          {confirming ? "Delete it for good?" : "Delete my card"}
        </button>
      </div>
    </div>
  );
}
