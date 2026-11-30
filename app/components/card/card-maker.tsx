"use client";

import { ArrowUpRight, Check, Copy, Download, Ellipsis, Film, ImageIcon, LoaderCircle, RotateCcw, Share2, Trash2 } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useAnchoredPopover } from "@/hooks/use-anchored-popover";
import { useOrenAuth } from "@/components/auth/auth-context";
import { browserHasPrivySession } from "@/components/auth/privy-session-hint";
import { isCardId, cardImagePath, cardRarity, cardShareUrl, RARITY_FOIL, shareIntentUrl, shareText, withArticle } from "@/lib/x-card";
import { createInterestsCard, createXCard, deleteXCard, getMyXCard, recordCardAction } from "@/services/x-card-service";
import { X_CARD_INTERESTS, type XCard, type XCardInterest } from "@/types/x-card";
import { TradingCard, TradingCardBack, type TradingCardData } from "./trading-card";
import { XLogo } from "./x-logo";

/** Why the interests picker is showing instead of a card read from posts. */
type FallbackReason = "busy" | "no_posts" | "no_match" | "unavailable";
type Phase =
  | { kind: "intro" }
  | { kind: "checking" }
  | { kind: "link" }
  | { kind: "make" }
  | { kind: "making"; from: "posts" | "interests" }
  | { kind: "interests"; reason: FallbackReason }
  | { kind: "done"; card: XCard }
  | { kind: "error" };

/** What the visitor already asked for, kept across sign-in and the trip to X. */
const INTENT_KEY = "oren.card.intent";
const INTENT_MS = 15 * 60_000;
type Intent = "link" | "make";
/** The card whose link brought this visitor here, so it gets the referral. */
const REF_KEY = "oren.card.ref";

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

function readRef(): string | undefined {
  try {
    const ref = window.sessionStorage.getItem(REF_KEY) ?? undefined;
    return ref && isCardId(ref) ? ref : undefined;
  } catch {
    return undefined;
  }
}

const noop = () => () => {};

/** Touch screens whose share sheet takes files: there it opens the X app with the image. */
function canShareFiles() {
  try {
    return (
      window.matchMedia("(pointer: coarse)").matches &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [new File([""], "card.png", { type: "image/png" })] })
    );
  } catch {
    return false;
  }
}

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

const FALLBACK_COPY: Record<FallbackReason, { title: string; body: string }> = {
  busy: { title: "Reading X is paused for a moment.", body: "Pick three things you're into and get your card now." },
  no_posts: { title: "We couldn't read your posts.", body: "Protected and brand-new accounts can't be read. Pick three things you're into instead." },
  no_match: { title: "Your posts didn't point to any stock yet.", body: "Pick three things you're into and Oren finds the stocks behind them." },
  unavailable: { title: "Reading X is off for now.", body: "Pick three things you're into and get your card now." },
};

const MAKING_STEPS = {
  posts: ["Reading your recent posts", "Matching them to stocks", "Drawing your card"],
  interests: ["Matching your interests", "Drawing your card"],
};

const cardGrid = "grid grid-cols-[minmax(0,1fr)] items-center gap-[44px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-[48px]";
const cardColumn = "mx-auto flex max-w-[520px] flex-col items-center text-center lg:mx-0 lg:items-start lg:text-left";
const cardHeading = "text-[clamp(2.4rem,5vw,3.9rem)] font-medium leading-[1] tracking-[-.055em] text-balance";

export function CardMaker() {
  const auth = useOrenAuth();
  const sessionHint = useSyncExternalStore(noop, browserHasPrivySession, () => false);
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [step, setStep] = useState(0);
  const making = useRef(false);
  const { getAccessToken, linkX } = auth;
  const xUsername = auth.x?.username;

  // A visitor from someone's card arrives on /card?ref=<id>; keep it through sign-in and X.
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (!ref || !isCardId(ref)) return;
    try {
      window.sessionStorage.setItem(REF_KEY, ref);
    } catch {
      /* Optional storage. */
    }
  }, []);

  const finish = useCallback((result: Awaited<ReturnType<typeof createXCard>>) => {
    if (result.status === "ready") setPhase({ kind: "done", card: result.card });
    else if (result.status === "link_x") setPhase({ kind: "link" });
    else setPhase({ kind: "interests", reason: result.status });
  }, []);

  const make = useCallback(async () => {
    if (making.current) return;
    making.current = true;
    writeIntent(undefined);
    setPhase({ kind: "making", from: "posts" });
    try {
      finish(await createXCard(getAccessToken, readRef()));
    } catch {
      setPhase({ kind: "error" });
    } finally {
      making.current = false;
    }
  }, [finish, getAccessToken]);

  const makeFromInterests = useCallback(
    async (interests: XCardInterest[]) => {
      if (making.current) return;
      making.current = true;
      setPhase({ kind: "making", from: "interests" });
      try {
        finish(await createInterestsCard(getAccessToken, interests, readRef()));
      } catch {
        setPhase({ kind: "error" });
      } finally {
        making.current = false;
      }
    },
    [finish, getAccessToken],
  );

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
        if (active && !controller.signal.aborted) setPhase({ kind: "error" });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [auth.authenticated, auth.userId, xUsername, getAccessToken, linkX, make]);

  useEffect(() => {
    if (phase.kind !== "making") return;
    const timers = phase.from === "posts" ? [setTimeout(() => setStep(1), 3_500), setTimeout(() => setStep(2), 9_000)] : [setTimeout(() => setStep(1), 700)];
    return () => {
      timers.forEach(clearTimeout);
      setStep(0);
    };
  }, [phase]);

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

  if (card) return <CardResult key={card.id} card={card} onDeleted={() => setPhase({ kind: "make" })} onReadPosts={() => void make()} />;

  return (
    <div className={cardGrid}>
      <div className={cardColumn}>
        <h1 className={cardHeading} id="card-heading">
          Your X timeline,<span className="block text-valley-muted">in stocks.</span>
        </h1>
        <p className="mt-[18px] max-w-[440px] text-pretty text-[16px] leading-[1.6] text-[#474139] at-most-767:text-[15px]">
          Connect X and Oren turns your recent posts into a collectible card: the three stocks they point to, your rarity and your number.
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
          {view.kind === "making" ? <MakingSteps labels={MAKING_STEPS[view.from]} step={step} /> : null}
          {view.kind === "interests" ? <InterestPicker onPick={(interests) => void makeFromInterests(interests)} reason={view.reason} /> : null}
          {view.kind === "error" ? <ErrorNote onRetry={() => void make()} /> : null}
        </div>

        {view.kind === "interests" ? null : (
          <p className="mt-[18px] max-w-[440px] text-pretty text-[12.5px] leading-[1.6] text-[#8a8378]">
            Read-only. Oren reads up to 30 recent public posts once and keeps only the card. For fun, not a recommendation.
          </p>
        )}
      </div>

      <div className={`relative mx-auto grid w-full max-w-[420px] place-items-center py-[8px] ${view.kind === "making" ? "order-first lg:order-none at-most-1023:max-w-[210px]" : ""}`}>
        <span aria-hidden className="pointer-events-none absolute inset-[-10%] -z-1 rounded-full bg-[radial-gradient(closest-side,rgb(244_191_174/.55),rgb(175_167_202/.25)_55%,transparent)] blur-2xl" />
        {view.kind === "making" ? (
          <FoilPack />
        ) : (
          <div className="relative w-full">
            <TradingCardBack className="absolute inset-x-0 top-0 mx-auto max-w-[340px]! translate-x-[16%] rotate-[8deg] opacity-90 at-most-767:hidden" />
            <TradingCard card={EXAMPLE_CARD} className="relative mx-auto -rotate-[3deg]" rarity="Rare" />
            <p className="mt-[18px] text-center font-mono text-[10px] uppercase tracking-[.1em] text-[#969083]">Example card</p>
          </div>
        )}
      </div>

    </div>
  );
}

type VideoResult = { file: File; url: string };

/** The sealed foil pack, waiting in the light while the card is made. */
function FoilPack() {
  return (
    <div className="relative mx-auto w-full max-w-[320px] py-[10px]" role="img" aria-label="Opening your pack">
      <div className="relative aspect-[2/3] animate-[pack-wobble_2.6s_ease-in-out_infinite] motion-reduce:animate-none">
        <Image alt="" className="object-contain drop-shadow-[0_30px_40px_rgb(60_40_70/.35)]" fill priority sizes="320px" src="/card/foil-pack.webp" />
        <span
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(105deg,transparent_35%,rgb(255_247_209/.75)_47%,rgb(252_221_255/.55)_51%,transparent_63%)] bg-[length:250%_100%] mix-blend-screen [mask-image:url(/card/foil-pack.webp)] [mask-position:center] [mask-repeat:no-repeat] [mask-size:contain] animate-[pack-gleam_2.2s_ease-in-out_infinite] motion-reduce:animate-none"
        />
      </div>
      <span aria-hidden className="mx-auto mt-[6px] block h-[22px] w-[62%] rounded-[50%] bg-[#4c3943]/25 blur-[14px]" />
    </div>
  );
}

/** A flash in the card's foil colours as it flips in, settling into a soft halo. */
function RarityGlow({ id }: { id: string }) {
  const foil = RARITY_FOIL[cardRarity(id)];
  const glow = { backgroundImage: `radial-gradient(closest-side, ${foil.via}, ${foil.from} 45%, transparent)` };
  return (
    <>
      <span aria-hidden className="pointer-events-none absolute inset-[-12%] -z-1 rounded-full opacity-60 blur-2xl" style={glow} />
      <span aria-hidden className="pointer-events-none absolute inset-[-12%] -z-1 rounded-full opacity-0 blur-xl animate-[rarity-burst_1.2s_ease-out_.35s_both] motion-reduce:animate-none" style={glow} />
    </>
  );
}

function CardResult({ card, onDeleted, onReadPosts }: { card: XCard; onDeleted: () => void; onReadPosts: () => void }) {
  const [format, setFormat] = useState<"image" | "video">("image");
  const [attempt, setAttempt] = useState(0);
  const [video, setVideo] = useState<VideoResult>();
  const [failed, setFailed] = useState(false);

  // Prepare once on demand. The later Share tap can hand the ready file to the OS immediately.
  useEffect(() => {
    if (!attempt) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    async function prepare() {
      try {
        const response = await fetch(`/card/${encodeURIComponent(card.id)}/video`, { signal: controller.signal });
        if (!response.ok || response.headers.get("content-type") !== "video/mp4") throw new Error("Video unavailable");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        const file = new File([blob], `oren-card-${card.username}.mp4`, { type: "video/mp4" });
        objectUrl = URL.createObjectURL(file);
        setVideo({ file, url: objectUrl });
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void prepare();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attempt, card.id, card.username]);

  const prepareVideo = () => {
    setFailed(false);
    setAttempt((count) => count + 1);
  };

  return (
    <div className="grid min-w-0 gap-y-4 text-center lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-x-12 lg:gap-y-0 lg:text-left">
      <h1 className={`${cardHeading} at-most-767:text-[clamp(1.45rem,6.6vw,2rem)]! lg:col-start-1 lg:row-start-1 lg:self-end`} id="card-heading">
        You pulled {withArticle(cardRarity(card.id))}.<span className="block text-valley-muted at-most-767:hidden">Share it on X.</span>
      </h1>
      <div className="relative mx-auto grid w-full max-w-[420px] place-items-center py-2 text-left at-most-767:max-w-[300px] lg:col-start-2 lg:row-start-1 lg:row-span-2">
        <RarityGlow id={card.id} />
        {format === "video" && video ? (
          <video aria-label={`Pack opening for @${card.username}`} className="aspect-4/5 w-full rounded-3xl" controls playsInline preload="auto" src={video.url} />
        ) : (
          <div className="w-full [perspective:1400px]">
            <div className="animate-[card-reveal_.9s_cubic-bezier(.2,.8,.2,1)] [transform-style:preserve-3d] motion-reduce:animate-none">
              <TradingCard card={card} className="mx-auto" />
            </div>
          </div>
        )}
      </div>
      <div className="mx-auto flex w-full max-w-[420px] flex-col items-center lg:col-start-1 lg:row-start-2 lg:mx-0 lg:max-w-none lg:items-start lg:self-start lg:pt-6">
        <div aria-label="Card format" className="inline-flex rounded-full bg-white/75 p-1 ring-1 ring-valley-line" role="group">
          {(["image", "video"] as const).map((option) => (
            <button
              key={option}
              aria-pressed={format === option}
              className="inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-focus aria-pressed:bg-valley-ink aria-pressed:text-white"
              onClick={() => {
                setFormat(option);
                if (option === "video" && !attempt) prepareVideo();
              }}
              type="button"
            >
              {option === "image" ? <ImageIcon aria-hidden size={15} /> : <Film aria-hidden size={15} />}
              {option === "image" ? "Image" : "Reveal video · 6s"}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-col items-center gap-3 at-most-767:w-full lg:items-start">
          {format === "image" ? <ShareActions card={card} /> : video ? (
            <VideoShareActions card={card} video={video} />
          ) : failed ? (
            <div role="status">
              <p className="mb-2 text-sm text-valley-muted">Your video couldn&apos;t be prepared.</p>
              <button className={secondaryAction} onClick={prepareVideo} type="button"><RotateCcw size={15} /> Try again</button>
            </div>
          ) : <PrimaryButton busy>Preparing your video</PrimaryButton>}
        </div>
      </div>
      <CardFooter card={card} onDeleted={onDeleted} onReadPosts={onReadPosts} />
    </div>
  );
}

function VideoShareActions({ card, video }: { card: XCard; video: VideoResult }) {
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const caption = `${shareText(card)}\n${cardShareUrl(card.id)}`;
  const native = !!navigator.canShare?.({ files: [video.file] });

  async function share() {
    setSharing(true);
    setShareFailed(false);
    try {
      await navigator.share({ files: [video.file], text: caption });
      recordCardAction(card.id, "share");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setShareFailed(true);
    } finally {
      setSharing(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(caption);
      recordCardAction(card.id, "copy");
      setCopied(true);
    } catch {
      setManualCopy(true);
    }
  }

  return (
    <>
      <div className={shareToolbar}>
        {native ? (
          <button className={sharePrimary} disabled={sharing} onClick={() => void share()} type="button"><Share2 size={16} /> Share video</button>
        ) : (
          <a className={sharePrimary} download={video.file.name} href={video.url} onClick={() => recordCardAction(card.id, "download")}><Download size={16} /> Download video</a>
        )}
        <MoreActions>
          {native ? <a className={menuAction} download={video.file.name} href={video.url} onClick={() => recordCardAction(card.id, "download")}><Download size={16} /> Download video</a> : null}
          <button className={menuAction} onClick={() => void copy()} type="button">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "Caption copied" : "Copy caption"}</button>
        </MoreActions>
      </div>
      {shareFailed || !native ? <p className="text-sm text-valley-muted" role="status">Attach the downloaded MP4 to your X post and paste your caption.</p> : null}
      {manualCopy ? <textarea aria-label="Caption to copy" className="w-full rounded-xl border border-valley-line p-3 text-sm" onFocus={(event) => event.target.select()} readOnly rows={5} value={caption} /> : null}
    </>
  );
}

function PrimaryButton({ children, busy = false, disabled = false, onClick }: { children: React.ReactNode; busy?: boolean; disabled?: boolean; onClick?: () => void }) {
  return (
    <button
      aria-busy={busy || undefined}
      className="inline-flex min-h-[48px] items-center justify-center gap-[9px] rounded-full bg-valley-ink px-[24px] text-[15px]! font-medium! text-white shadow-[0_12px_26px_-12px_rgb(18_15_11/.55)] transition-[transform,background-color] duration-150 hover:bg-[#2b2620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] disabled:cursor-default disabled:opacity-60 disabled:active:scale-100 motion-reduce:transition-none"
      disabled={disabled || busy}
      onClick={onClick}
      type="button"
    >
      {busy ? <LoaderCircle aria-hidden className="size-[16px] animate-spin motion-reduce:animate-none" /> : null}
      {children}
    </button>
  );
}

function MakingSteps({ labels, step }: { labels: string[]; step: number }) {
  return (
    <ol aria-label="Making your card" className="grid w-full max-w-[340px] gap-[8px] text-left">
      {labels.map((label, index) => {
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

/** The free card: when X can't be read, people pick three interests and still get a card. */
function InterestPicker({ reason, onPick }: { reason: FallbackReason; onPick: (interests: XCardInterest[]) => void }) {
  const [picked, setPicked] = useState<XCardInterest[]>([]);
  const copy = FALLBACK_COPY[reason];
  const toggle = (id: XCardInterest) =>
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : current.length < 3 ? [...current, id] : current));
  return (
    <div className="w-full max-w-[480px] text-left">
      <p className="text-[16px] font-medium tracking-[-.02em] text-valley-ink">{copy.title}</p>
      <p className="mt-[4px] text-pretty text-[14px] leading-[1.6] text-valley-muted">{copy.body}</p>
      <div aria-label="Interests" className="mt-[16px] flex flex-wrap gap-[8px]" role="group">
        {X_CARD_INTERESTS.map((interest) => {
          const on = picked.includes(interest.id);
          const full = !on && picked.length === 3;
          return (
            <button
              aria-pressed={on}
              className="inline-flex min-h-[38px] items-center gap-[6px] rounded-full bg-white/85 px-[14px] text-[13.5px]! font-medium! text-valley-ink shadow-[0_0_0_1px_rgb(40_30_60/.1)] transition-[box-shadow,background-color,transform] duration-150 hover:shadow-[0_0_0_1px_rgb(40_30_60/.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] disabled:opacity-45 disabled:active:scale-100 aria-pressed:bg-valley-ink aria-pressed:text-white aria-pressed:shadow-none motion-reduce:transition-none"
              disabled={full}
              key={interest.id}
              onClick={() => toggle(interest.id)}
              type="button"
            >
              {on ? <Check aria-hidden className="size-[13px]" strokeWidth={2.6} /> : null}
              {interest.label}
            </button>
          );
        })}
      </div>
      <div className="mt-[18px] flex flex-wrap items-center gap-[14px]">
        <PrimaryButton disabled={picked.length !== 3} onClick={() => onPick(picked)}>
          Make my card
        </PrimaryButton>
        <span className="text-[13px] tabular-nums text-valley-muted">{picked.length} of 3 picked</span>
      </div>
    </div>
  );
}

function ErrorNote({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="w-full max-w-[440px] rounded-[18px] bg-white/85 px-[18px] py-[16px] text-left shadow-[0_0_0_1px_rgb(40_30_60/.07)]" role="status">
      <p className="text-[15px] font-medium tracking-[-.02em] text-valley-ink">Something went wrong.</p>
      <p className="mt-[4px] text-pretty text-[14px] leading-[1.6] text-valley-muted">Your card wasn&apos;t made. Try again.</p>
      <button className="mt-[12px] inline-flex min-h-[36px] items-center gap-[6px] text-[13.5px]! font-medium! text-brand-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={onRetry} type="button">
        <RotateCcw aria-hidden className="size-[14px]" /> Try again
      </button>
    </div>
  );
}

const primaryAction =
  "inline-flex min-h-[48px] items-center justify-center gap-[9px] rounded-full bg-valley-ink px-[24px] text-[15px]! font-medium! text-white shadow-[0_12px_26px_-12px_rgb(18_15_11/.55)] transition-[transform,background-color] duration-150 hover:bg-[#2b2620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] disabled:opacity-60 motion-reduce:transition-none";
const secondaryAction =
  "inline-flex min-h-[48px] items-center justify-center gap-[8px] rounded-full bg-white px-[20px] text-[14.5px]! font-medium! text-valley-ink shadow-[0_0_0_1px_rgb(40_30_60/.1),0_8px_20px_-14px_rgb(70_50_90/.45)] transition-[transform,box-shadow] duration-150 hover:shadow-[0_0_0_1px_rgb(40_30_60/.18),0_8px_20px_-14px_rgb(70_50_90/.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] motion-reduce:transition-none";

const shareToolbar = "flex flex-wrap items-center justify-center gap-2 at-most-767:w-full at-most-767:flex-nowrap lg:justify-start";
const sharePrimary = `${primaryAction} at-most-767:flex-1`;
const menuAction = `${secondaryAction} at-most-767:w-full at-most-767:justify-start at-most-767:rounded-lg at-most-767:px-3 at-most-767:shadow-none`;

function subscribePhone(change: () => void) {
  const media = window.matchMedia("(max-width: 767px)");
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
const isPhone = () => window.matchMedia("(max-width: 767px)").matches;

function MoreActions({ children }: { children: React.ReactNode }) {
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false);
  const id = useId();
  const { trigger, menu, onBeforeToggle, onToggle } = useAnchoredPopover();
  if (!phone) return <>{children}</>;
  return (
    <>
      <button aria-label="More sharing options" className={secondaryAction} popoverTarget={id} ref={trigger} type="button">
        <Ellipsis aria-hidden size={20} />
      </button>
      <div aria-label="Sharing options" className="fixed inset-auto m-0 w-48 rounded-xl border border-valley-line bg-white p-1 shadow-lg" id={id} onBeforeToggle={onBeforeToggle} onToggle={onToggle} popover="auto" ref={menu}>
        <div className="grid" onClick={() => menu.current?.hidePopover()}>{children}</div>
      </div>
    </>
  );
}

/**
 * Phones (and Safari) can hand the card image straight to the X app with the text, so
 * the post lands as a native image. Elsewhere, Post on X opens X with the text and link.
 */
function ShareActions({ card }: { card: XCard }) {
  const nativeShare = useSyncExternalStore(noop, canShareFiles, () => false);
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const image = useRef<Promise<File | null> | null>(null);

  // Fetch the image ahead of the tap: share sheets need the file while the tap still counts.
  useEffect(() => {
    if (!nativeShare) return;
    image.current = fetch(cardImagePath(card.id, true))
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => (blob ? new File([blob], `oren-card-${card.username}.png`, { type: "image/png" }) : null))
      .catch(() => null);
  }, [card.id, card.username, nativeShare]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_800);
    return () => clearTimeout(timer);
  }, [copied]);

  const share = async () => {
    setSharing(true);
    try {
      const file = await image.current;
      if (!file) throw new Error("No image");
      await navigator.share({ files: [file], text: `${shareText(card)}\n${cardShareUrl(card.id)}` });
      recordCardAction(card.id, "share");
    } catch (error) {
      // Cancelling the share sheet is fine; anything else falls back to the X post page.
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        recordCardAction(card.id, "post");
        window.open(shareIntentUrl(card), "_blank", "noopener,noreferrer");
      }
    } finally {
      setSharing(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(cardShareUrl(card.id));
      recordCardAction(card.id, "copy");
      setCopied(true);
    } catch {
      /* Clipboard can be blocked; the link is still on the page. */
    }
  };

  const postLink = (
    <a className={nativeShare ? menuAction : sharePrimary} href={shareIntentUrl(card)} onClick={() => recordCardAction(card.id, "post")} rel="noopener noreferrer" target="_blank">
      <XLogo className="size-[15px]" /> Post on X
    </a>
  );
  return (
    <div className={shareToolbar}>
      {nativeShare ? (
        <button className={sharePrimary} disabled={sharing} onClick={() => void share()} type="button">
          {sharing ? <LoaderCircle aria-hidden className="size-[16px] animate-spin motion-reduce:animate-none" /> : <Share2 aria-hidden size={16} />}
          Share card
        </button>
      ) : postLink}
      <MoreActions>
        {nativeShare ? postLink : null}
        <a className={menuAction} download href={cardImagePath(card.id, true)} onClick={() => recordCardAction(card.id, "download")}>
          <Download aria-hidden size={16} /> Download image
        </a>
        <button aria-label={copied ? "Link copied" : "Copy link"} className={`${menuAction} md:w-12 md:px-0`} onClick={() => void copyLink()} title="Copy link" type="button">
          {copied ? <Check aria-hidden size={16} /> : <Copy aria-hidden size={16} />} <span className="md:sr-only">{copied ? "Link copied" : "Copy link"}</span>
        </button>
      </MoreActions>
      <span aria-live="polite" className="sr-only">{copied ? "Link copied" : ""}</span>
    </div>
  );
}

function CardFooter({ card, onDeleted, onReadPosts }: { card: XCard; onDeleted: () => void; onReadPosts: () => void }) {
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
  const quiet =
    "inline-flex min-h-[36px] items-center gap-[6px] rounded-full px-[10px] text-[13px]! text-valley-muted transition-colors hover:text-valley-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60";
  return (
    <div className="mt-6 flex flex-col gap-[14px] border-t border-valley-line/80 pt-[22px] lg:col-span-2 lg:flex-row lg:items-center lg:justify-between">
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
      <div className="flex flex-wrap items-center justify-center gap-[6px]" role="status">
        {failed ? <span className="text-[13px] text-valley-muted">Couldn&apos;t delete it. Try again.</span> : null}
        {card.source === "interests" ? (
          <button className={quiet} onClick={onReadPosts} type="button">
            <RotateCcw aria-hidden className="size-[14px]" /> Read my posts instead
          </button>
        ) : null}
        <button className={quiet} disabled={deleting} onBlur={() => setConfirming(false)} onClick={() => void remove()} type="button">
          {deleting ? <LoaderCircle aria-hidden className="size-[14px] animate-spin motion-reduce:animate-none" /> : <Trash2 aria-hidden className="size-[14px]" />}
          {confirming ? "Delete it for good?" : "Delete my card"}
        </button>
      </div>
    </div>
  );
}
