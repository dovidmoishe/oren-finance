"use client";

import { MotionConfig, motion, useReducedMotion } from "motion/react";
import "@fontsource-variable/inter/opsz.css";
import { ArrowRight, Check, Copy, Download, Film, LoaderCircle, Play, RotateCcw, Share2, Wallet } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, ButtonLink } from "@/components/ui/button";
import { browserHasPrivySession } from "@/components/auth/privy-session-hint";
import { XLogo } from "./x-logo";
import { kindWords, personaCopy, sceneImagePath, wrappedShareText, wrappedShareUrl, wrappedVideoPath } from "@/lib/wrapped";
import { ApiError } from "@/services/api-client";
import { getMyWrapped, readWrappedByAddress, setWrappedKind, startWrapped, startWrappedByAddress } from "@/services/wrapped-service";
import type { Wrapped, WrappedAddressResponse, WrappedChoices, WrappedKind, WrappedPrivateStats, WrappedStatusResponse } from "@/types/wrapped";
import { WrappedAddressForm } from "./wrapped-address-form";
import { createTrack, type Track } from "./track";
import { WrappedCard } from "./wrapped-card";
import { FadeUp, EASE, Kinetic } from "./story-parts";
import { useDialog } from "./use-dialog";
import { AllCards } from "./all-cards";
import { deliverFetched, deliverImage, fetchImage, preloadPaintings, WrappedStory } from "./wrapped-story";

type ViewSource = "owner" | "address";

type Ready = { wrapped: Wrapped; amounts?: WrappedPrivateStats; choices: WrappedChoices; source: ViewSource; shareId?: string; token?: string };

type Phase =
  | { kind: "landing"; limit?: string }
  | { kind: "pick" }
  | { kind: "building"; scanned: number; total: number | null; misses?: number; source: ViewSource; token?: string }
  | ({ kind: "ready" } & Ready)
  | { kind: "empty"; year: number; source: ViewSource }
  | { kind: "failed"; reason?: "slow" | "wallet" | "signin" | "limit"; message?: string; source: ViewSource };

const noop = () => () => {};
const INTENT_KEY = "oren.wrapped.intent";
/** A "wrap my year" tap waits this long for sign-in and the wallet, then is forgotten. */
const INTENT_TTL_MS = 10 * 60_000;

function rememberIntent() {
  try {
    window.sessionStorage.setItem(INTENT_KEY, String(Date.now()));
  } catch {
    /* Optional storage. */
  }
}

/** True when a recent tap is waiting; a stale one is cleared. */
function pendingIntent() {
  try {
    const at = Number(window.sessionStorage.getItem(INTENT_KEY));
    if (at && Date.now() - at < INTENT_TTL_MS) return true;
    window.sessionStorage.removeItem(INTENT_KEY);
  } catch {
    /* Optional storage. */
  }
  return false;
}

function clearIntent() {
  try {
    window.sessionStorage.removeItem(INTENT_KEY);
  } catch {
    /* Optional storage. */
  }
}

const MAX_POLL_MISSES = 6;

const FAILURE_COPY = {
  slow: "The blockchain was slow to answer. Give it another go.",
  wallet: "That wallet isn't linked to your account. Pick one you signed in with.",
  signin: "Your sign-in ran out. Sign in again, then try once more.",
  limit: "You've looked up enough wallets for now. You can open one you've already viewed, and another opens up as time passes.",
} as const;

/** Why a request failed, in terms the person can act on. */
function failureReason(error: unknown): keyof typeof FAILURE_COPY {
  if (error instanceof ApiError) {
    if (error.status === 429) return "limit";
    if (error.status === 401) return "signin";
    if (error.status === 400 || error.status === 403 || error.status === 404) return "wallet";
    return "slow";
  }
  if (error instanceof Error && /sign in/i.test(error.message)) return "signin";
  return "slow";
}

function failureMessage(error: unknown, reason: keyof typeof FAILURE_COPY) {
  if (reason === "limit" && error instanceof ApiError && error.message) return error.message;
  return FAILURE_COPY[reason];
}

function addressReady(status: Extract<WrappedAddressResponse, { status: "ready" }>): Ready {
  const shareId = status.wrapped.shareId;
  return {
    source: "address",
    shareId,
    token: status.token,
    choices: status.choices,
    wrapped: {
      id: shareId ?? "address-preview",
      number: status.wrapped.number ?? 0,
      walletShort: status.wrapped.walletShort,
      stats: status.wrapped.stats,
      ...(status.wrapped.ranks ? { ranks: status.wrapped.ranks } : {}),
      createdAt: status.wrapped.createdAt,
    },
  };
}

function timeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}


export type WrappedHero = {
  /** The page's h1, in two lines: the second sits muted under the first. */
  heading: [string, string];
  lead: string;
  /** Five example cards fanned beside the heading; the last sits on top. */
  hand?: HandCard[];
};

const DEFAULT_HERO: WrappedHero = {
  heading: ["Your year in trading,", "wrapped."],
  lead: "Your trades, your number one, your best call and the kind of trader you are. Stocks or crypto, set to an original track.",
};

export function WrappedExperience({ hero = DEFAULT_HERO }: { hero?: WrappedHero }) {
  const auth = useOrenAuth();
  const sessionHint = useSyncExternalStore(noop, browserHasPrivySession, () => false);
  const [phase, setPhase] = useState<Phase>({ kind: "landing" });
  const [wallet, setWallet] = useState<string>();
  const [story, setStory] = useState<Ready | null>(null);
  const [switching, setSwitching] = useState<WrappedKind | null>(null);
  const [replays, setReplays] = useState(0);
  const track = useRef<Track | null>(null);
  const [trackReady, setTrackReady] = useState<Track | null>(null);
  const { getAccessToken } = auth;

  // Audio may only start from a tap, so every button that opens the story calls this first.
  const startTrack = useCallback(() => {
    track.current ??= createTrack();
    track.current.seek(0);
    void track.current.play();
    setTrackReady(track.current);
    return track.current;
  }, []);

  useEffect(() => () => track.current?.destroy(), []);

  // As soon as there's a Wrapped to play, start downloading the music and the paintings, so
  // Play starts at once instead of waiting on a megabyte of audio.
  const readyWrapped = phase.kind === "ready" ? phase.wrapped : null;
  useEffect(() => {
    if (!readyWrapped) return;
    track.current ??= createTrack();
    preloadPaintings(readyWrapped);
  }, [readyWrapped]);

  const apply = useCallback((status: WrappedStatusResponse) => {
    if (status.status === "ready")
      setPhase({ kind: "ready", source: "owner", wrapped: status.wrapped, amounts: status.private, choices: status.choices, shareId: status.wrapped.id });
    else if (status.status === "building") setPhase({ kind: "building", source: "owner", scanned: status.scanned, total: status.total });
    else if (status.status === "empty") setPhase({ kind: "empty", source: "owner", year: status.year });
    else if (status.status === "failed") setPhase({ kind: "failed", source: "owner" });
    else setPhase({ kind: "landing" });
  }, []);

  const applyAddress = useCallback((status: WrappedAddressResponse) => {
    if (status.status === "ready") setPhase({ kind: "ready", ...addressReady(status) });
    else if (status.status === "building") setPhase({ kind: "building", source: "address", token: status.token, scanned: status.scanned, total: status.total });
    else if (status.status === "empty") setPhase({ kind: "empty", source: "address", year: status.year });
    else setPhase({ kind: "failed", source: "address" });
  }, []);

  const build = useCallback(
    async (address: string) => {
      setWallet(address);
      setPhase({ kind: "building", source: "owner", scanned: 0, total: null });
      try {
        apply(await startWrapped(getAccessToken, address));
      } catch (error) {
        setPhase({ kind: "failed", source: "owner", reason: failureReason(error) });
      }
    },
    [apply, getAccessToken],
  );

  const lookup = useCallback(async (address: string) => {
    setWallet(address);
    setPhase({ kind: "building", source: "address", scanned: 0, total: null });
    try {
      applyAddress(await startWrappedByAddress(address));
    } catch (error) {
      const reason = failureReason(error);
      setPhase({ kind: "failed", source: "address", reason, message: failureMessage(error, reason) });
    }
  }, [applyAddress]);

  // After signing in (or coming back signed in), carry on to the right wallet. A new
  // email account gets its wallet a moment after sign-in, so wait for it.
  useEffect(() => {
    if (!auth.authenticated || phase.kind !== "landing") return;
    if (!pendingIntent()) return;
    if (!auth.address && !auth.wallets.length) return;
    clearIntent();
    queueMicrotask(() => {
      if (auth.wallets.length > 1) setPhase({ kind: "pick" });
      else if (auth.address) void build(auth.address);
    });
  }, [auth.authenticated, auth.address, auth.wallets.length, phase.kind, build]);

  // While the year is being read, check in every couple of seconds. Errors back off, and
  // after a run of them (or a sign-in problem) the build is reported as failed.
  useEffect(() => {
    if (phase.kind !== "building") return;
    if (phase.source === "address" ? !phase.token : !wallet) return;
    const misses = phase.misses ?? 0;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const request = phase.source === "address" && phase.token
        ? readWrappedByAddress(phase.token, undefined, controller.signal)
        : getMyWrapped(getAccessToken, wallet ?? "", controller.signal);
      request
        .then((status) => (phase.source === "address" ? applyAddress(status as WrappedAddressResponse) : apply(status as WrappedStatusResponse)))
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          const reason = failureReason(error);
          if (reason !== "slow" || misses + 1 >= MAX_POLL_MISSES) setPhase({ kind: "failed", source: phase.source, reason, message: failureMessage(error, reason) });
          else setPhase((current) => (current.kind === "building" ? { ...current, misses: misses + 1 } : current));
        });
    }, Math.min(2_000 * 2 ** misses, 15_000));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [phase, wallet, getAccessToken, apply, applyAddress]);

  const begin = () => {
    if (!auth.authenticated) {
      rememberIntent();
      auth.signInWithWallet();
      return;
    }
    if (auth.wallets.length > 1) setPhase({ kind: "pick" });
    else if (auth.address) void build(auth.address);
    // Signed in but the wallet isn't ready yet: carry on as soon as it is.
    else rememberIntent();
  };

  /** Plays the chosen kind, switching the saved Wrapped first when it's the other one. */
  const play = async (ready: Ready, kind: WrappedKind) => {
    if (ready.wrapped.stats.kind === kind) {
      startTrack();
      setStory(ready);
      return;
    }
    // Switching takes a request first. Unlock the audio on this tap, but start the music
    // only with the story, so it doesn't play over the wait.
    track.current ??= createTrack();
    track.current.unlock();
    setSwitching(kind);
    try {
      const next: Ready =
        ready.source === "address"
          ? await readWrappedByAddress(ready.token ?? "", kind).then((status) => {
              if (status.status !== "ready") throw new Error("not ready");
              return addressReady(status);
            })
          : await setWrappedKind(getAccessToken, ready.wrapped.id, kind).then((status) => {
              if (status.status !== "ready") throw new Error("not ready");
              return { source: "owner" as const, shareId: status.wrapped.id, wrapped: status.wrapped, amounts: status.private, choices: status.choices };
            });
      setPhase({ kind: "ready", ...next });
      startTrack();
      setStory(next);
    } catch {
      track.current?.pause();
    } finally {
      setSwitching(null);
    }
  };

  const ownerHeaders = useCallback(async (): Promise<HeadersInit | undefined> => {
    const token = await getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : undefined;
  }, [getAccessToken]);

  const closeStory = () => {
    track.current?.pause();
    setStory(null);
  };

  const restoring = (!auth.authenticated && sessionHint && !auth.ready && !auth.restoreTimedOut) || (auth.authenticated && !auth.address && auth.walletPreparing);

  return (
    <>
      <div className="grid items-center gap-14 pb-[40px] pt-[56px] lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)] lg:gap-10 lg:pt-[72px] at-most-767:pt-[32px]">
        <div className="max-w-[540px] at-most-1023:mx-auto at-most-1023:text-center">
          <h1 className="text-[clamp(2.8rem,6vw,5rem)] font-medium leading-[1] tracking-[-.06em] text-balance" id="wrapped-heading">
            {hero.heading[0]}
            <span className="block text-valley-muted">{hero.heading[1]}</span>
          </h1>
          <p className="mt-6 max-w-[440px] text-pretty text-[17px] leading-[1.6] text-[#474139] at-most-1023:mx-auto">{hero.lead}</p>

          <div aria-live="polite" className="mt-9">
            {phase.kind === "landing" ? (
              <>
                <div className="flex flex-wrap items-center gap-3 at-most-1023:justify-center">
                  <Button disabled={restoring} onClick={begin} size="xl" variant="primary">
                    {restoring ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Wallet aria-hidden className="size-4" strokeWidth={1.75} />}
                    {auth.authenticated ? "Wrap my year" : "Connect wallet"}
                  </Button>
                </div>
                <WrappedAddressForm disabled={restoring} error={phase.limit} onLookup={(address) => void lookup(address)} />
              </>
            ) : null}
            {phase.kind === "pick" ? <WalletPicker onPick={(address) => void build(address)} wallets={auth.wallets} /> : null}
            {phase.kind === "building" ? <Building scanned={phase.scanned} total={phase.total} /> : null}
            {phase.kind === "empty" ? (
              <>
                <Note title={`No trades in ${phase.year} yet.`} body="This wallet hasn't traded stocks or crypto this year. Try another wallet, or come back after your first trade." action={phase.source === "owner" && auth.wallets.length > 1 ? { label: "Pick another wallet", onClick: () => setPhase({ kind: "pick" }) } : undefined} />
                {phase.source === "address" ? <WrappedAddressForm onLookup={(address) => void lookup(address)} /> : null}
              </>
            ) : null}
            {phase.kind === "failed" ? (
              <>
                <Note
                  title={phase.reason === "limit" ? "That's the day's lookups." : "We couldn't read your year."}
                  body={phase.message ?? FAILURE_COPY[phase.reason ?? "slow"]}
                  action={phase.reason === "limit" || !wallet ? undefined : { label: "Try again", onClick: () => void (phase.source === "address" ? lookup(wallet) : build(wallet)) }}
                />
                {phase.source === "address" ? <WrappedAddressForm error={phase.reason === "limit" ? phase.message : undefined} onLookup={(address) => void lookup(address)} /> : null}
              </>
            ) : null}
          </div>
        </div>

        <HandOfScenes cards={hero.hand} />
      </div>

      {phase.kind === "ready" && !story ? <ReadyScreen busy={switching} onClose={() => setPhase({ kind: "landing" })} onPlay={(kind) => void play(phase, kind)} ready={phase} /> : null}

      {story && trackReady ? (
        <WrappedStory
          amounts={story.amounts}
          finale={
            <Finale
              choices={story.choices}
              onReplay={() => {
                trackReady.seek(0);
                void trackReady.play();
                setReplays((count) => count + 1);
              }}
              onSwitch={(kind) => {
                setStory(null);
                void play(story, kind);
              }}
              amounts={story.amounts}
              authHeaders={story.source === "owner" ? ownerHeaders : undefined}
              canShare={story.source === "owner" || !!story.shareId}
              owner={story.source === "owner"}
              wrapped={story.wrapped}
            />
          }
          key={`${story.wrapped.stats.kind}-${story.wrapped.id}-${replays}`}
          onClose={closeStory}
          owner={story.source === "owner"}
          authHeaders={story.source === "owner" ? ownerHeaders : undefined}
          shareId={story.source === "owner" ? story.wrapped.id : story.shareId}
          timeZone={timeZone()}
          track={trackReady}
          wrapped={story.wrapped}
        />
      ) : null}
    </>
  );
}

const KIND_ART: Record<WrappedKind, { painting: string; tint: string }> = {
  stocks: { painting: "/wrapped/scenes/top.webp", tint: "from-[#3a2306]/10 via-[#2a1a10]/40 to-[#0b0910]" },
  crypto: { painting: "/wrapped/scenes/crypto.webp", tint: "from-[#0e2a35]/10 via-[#151a3a]/40 to-[#0b0910]" },
};

/** "Your year is ready": pick stocks or crypto, then play. Each card is a tap, so the music can start. */
function ReadyScreen({ ready, busy, onPlay, onClose }: { ready: Ready; busy: WrappedKind | null; onPlay: (kind: WrappedKind) => void; onClose: () => void }) {
  const reduce = useReducedMotion();
  const kinds = (["stocks", "crypto"] as const).filter((kind) => ready.choices[kind]);
  const dialog = useRef<HTMLDivElement>(null);
  useDialog(dialog, onClose);
  return (
    <motion.div animate={{ opacity: 1 }} aria-label="Your Wrapped is ready" aria-modal="true" className="fixed inset-0 z-[55] overflow-y-auto bg-[#07060b]/92 text-white backdrop-blur-xl" initial={{ opacity: 0 }} ref={dialog} role="dialog">
      <div className="mx-auto flex min-h-dvh max-w-[920px] flex-col items-center justify-center px-6 py-16">
        <p className="font-mono text-[11px] uppercase tracking-[.24em] text-[#c7bde7]">{`Oren Wrapped ${ready.wrapped.stats.year}`}</p>
        <h2 className="mt-4 text-center text-[clamp(2.4rem,6vw,4.2rem)] font-semibold leading-[.95] tracking-[-.055em]">
          {kinds.length > 1 ? "Which year do you want to relive?" : "Your year is ready."}
        </h2>
        <p className="mt-4 max-w-[440px] text-center text-[16px] leading-[1.6] text-white/65">
          {kinds.length > 1 ? "We found stock trades and crypto trades. Pick one; you can watch the other after." : "Sound on. It's about a minute."}
        </p>
        <div className={`mt-10 grid w-full gap-5 ${kinds.length > 1 ? "max-w-[720px] sm:grid-cols-2" : "max-w-[360px]"}`}>
          {kinds.map((kind, index) => {
            const choice = ready.choices[kind]!;
            const words = kindWords(kind);
            return (
              <motion.button
                animate={{ opacity: 1, y: 0 }}
                className="group relative isolate aspect-[4/5] overflow-hidden rounded-[28px] text-left shadow-[0_30px_80px_-30px_rgb(0_0_0/.9),0_0_0_1px_rgb(255_255_255/.12)] transition-transform duration-300 hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white active:scale-[.98] disabled:opacity-70"
                data-autofocus={index === 0 ? "" : undefined}
                disabled={!!busy}
                initial={reduce ? false : { opacity: 0, y: 40 }}
                key={kind}
                onClick={() => onPlay(kind)}
                transition={{ delay: 0.1 + index * 0.12, duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
                type="button"
              >
                <Image alt="" className="-z-2 object-cover transition-transform duration-[1.2s] ease-out group-hover:scale-110" fill sizes="(max-width: 640px) 100vw, 360px" src={KIND_ART[kind].painting} />
                <span className={`absolute inset-0 -z-1 bg-linear-to-b ${KIND_ART[kind].tint}`} />
                <span className="flex h-full flex-col justify-end p-6">
                  <span className="font-mono text-[11px] uppercase tracking-[.22em] text-white/70">Your year in</span>
                  <span className="mt-1 text-[clamp(2.6rem,7vw,3.6rem)] font-semibold leading-[.9] tracking-[-.055em]">{words.label}</span>
                  <span className="mt-3 text-[15px] text-white/75">
                    {choice.trades.toLocaleString("en-US")} trades · {choice.assets} {choice.assets === 1 ? words.one : words.many}
                  </span>
                  <span className="mt-5 inline-flex h-11 w-fit items-center gap-2 rounded-[10px] bg-white px-[18px] text-[14px] font-medium text-[#111110] shadow-[inset_0_1px_0_rgb(255_255_255/.6),0_1px_2px_rgb(0_0_0/.3)] transition-transform group-hover:scale-[1.03]">
                    {busy === kind ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Play aria-hidden className="size-4 fill-current" />}
                    Play
                  </span>
                </span>
              </motion.button>
            );
          })}
        </div>
        <button className="mt-8 text-[14px]! text-white/55 underline-offset-4 hover:text-white hover:underline" onClick={onClose} type="button">
          Not now
        </button>
      </div>
    </motion.div>
  );
}

/** Example share images, held like a hand of cards. Hovering fans them out; nothing loops. */
/** Where each of the five example cards sits in the fan; the last one is on top. */
const HAND_PLACES = [
  "-translate-x-[146%] rotate-[-13deg] group-hover:-translate-x-[160%] group-hover:rotate-[-16deg]",
  "-translate-x-[100%] rotate-[-6deg] group-hover:-translate-x-[108%] group-hover:rotate-[-8deg]",
  "translate-x-0 rotate-[6deg] group-hover:translate-x-[8%] group-hover:rotate-[8deg]",
  "translate-x-[46%] rotate-[13deg] group-hover:translate-x-[60%] group-hover:rotate-[16deg]",
  "-translate-x-1/2 -translate-y-[4%] rotate-0 group-hover:-translate-y-[9%]",
];

export type HandCard = { src: string; alt: string };

const HAND: HandCard[] = [
  { src: "/wrapped/examples/top.jpg", alt: "Number one: NVIDIA" },
  { src: "/wrapped/examples/month.jpg", alt: "Busiest month: April" },
  { src: "/wrapped/examples/persona.jpg", alt: "Trader type: Swing Trader" },
  { src: "/wrapped/examples/trades.jpg", alt: "128 trades this year" },
  { src: "/wrapped/examples/card.jpg", alt: "The Wrapped card" },
];

/**
 * Rendered on the server too, so the entrance can't depend on useReducedMotion (unknown on
 * the server). MotionConfig drops the movement for reduced motion and keeps the fade.
 */
function HandOfScenes({ cards = HAND }: { cards?: HandCard[] }) {
  return (
    <MotionConfig reducedMotion="user">
    <div aria-label="Example share images" className="group relative mx-auto h-[clamp(340px,40vw,500px)] w-full max-w-[540px]" role="img">
      {cards.slice(0, HAND_PLACES.length).map((card, index) => (
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          className={`absolute bottom-[6%] left-1/2 w-[31%] origin-bottom transition-transform duration-500 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${HAND_PLACES[index]}`}
          initial={{ opacity: 0, y: 30 }}
          key={card.src}
          transition={{ delay: 0.1 + index * 0.07, duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        >
          <Image
            alt={card.alt}
            className="aspect-[9/16] w-full rounded-[18px] object-cover shadow-[0_0_0_1px_rgb(20_16_28/.08),0_30px_60px_-24px_rgb(20_16_28/.55)]"
            height={1280}
            priority={index === HAND_PLACES.length - 1}
            sizes="220px"
            src={card.src}
            width={720}
          />
        </motion.div>
      ))}
    </div>
    </MotionConfig>
  );
}

function WalletPicker({ wallets, onPick }: { wallets: { address: string; label: string }[]; onPick: (address: string) => void }) {
  return (
    <div className="max-w-[440px]">
      <p className="text-[15px] font-medium text-valley-ink">Which wallet should we wrap?</p>
      <div className="mt-3 grid gap-2">
        {wallets.map((wallet) => (
          <button className="flex min-h-[52px] items-center justify-between gap-3 rounded-2xl bg-white/85 px-4 text-left text-valley-ink shadow-[0_0_0_1px_rgb(40_30_20/.1)] backdrop-blur-md transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-focus" key={wallet.address} onClick={() => onPick(wallet.address)} type="button">
            <span className="font-mono text-[14px]">{wallet.address.slice(0, 4)}…{wallet.address.slice(-4)}</span>
            <span className="text-[13px] text-valley-muted">{wallet.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const BUILD_LINES = ["Reading your 2026", "Finding every swap", "Sorting stocks from crypto", "Counting the late nights", "Picking your number one", "Wrapping it up"];

function Building({ scanned, total }: { scanned: number; total: number | null }) {
  const [line, setLine] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setLine((value) => Math.min(value + 1, BUILD_LINES.length - 1)), 3_200);
    return () => clearInterval(timer);
  }, []);
  const progress = total ? Math.min(1, scanned / total) : null;
  return (
    <div className="max-w-[440px]" role="status">
      <p className="flex items-center gap-3 text-[19px] font-medium tracking-[-.03em] text-valley-ink">
        <LoaderCircle aria-hidden className="size-5 animate-spin text-brand motion-reduce:animate-none" />
        {BUILD_LINES[line]}…
      </p>
      <div className="mt-4 h-[6px] overflow-hidden rounded-full bg-[#e5dfd6]">
        <span className={`block h-full rounded-full bg-[linear-gradient(90deg,#6e5c9c,#c7bde7)] transition-[width] duration-700 ${progress === null ? "w-1/3 motion-safe:animate-pulse" : ""}`} style={progress === null ? undefined : { width: `${Math.max(6, progress * 100)}%` }} />
      </div>
      <p className="mt-3 text-[13.5px] tabular-nums text-valley-muted">{scanned ? `${scanned.toLocaleString("en-US")} transactions read${total ? ` of ${total.toLocaleString("en-US")}` : ""}` : "This takes up to a minute."}</p>
    </div>
  );
}

function Note({ title, body, action }: { title: string; body: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="max-w-[440px] rounded-[20px] bg-white/85 p-5 text-valley-ink shadow-[0_0_0_1px_rgb(40_30_20/.08)] backdrop-blur-md" role="status">
      <p className="text-[16px] font-medium tracking-[-.02em]">{title}</p>
      <p className="mt-1 text-[14px] leading-[1.6] text-valley-muted">{body}</p>
      {action ? (
        <button className="mt-3 inline-flex items-center gap-2 text-[14px]! font-medium! text-brand-text underline-offset-4 hover:underline" onClick={action.onClick} type="button">
          <RotateCcw aria-hidden className="size-4" /> {action.label}
        </button>
      ) : null}
    </div>
  );
}

/** The last scene: the card, one way to share it, and a quiet row of the rest. */
export function Finale({
  wrapped,
  owner,
  choices,
  onSwitch,
  onReplay,
  authHeaders,
  amounts,
  canShare = true,
}: {
  wrapped: Wrapped;
  owner: boolean;
  /** Scene images and the public link. Off when a pasted address has no shareable card. */
  canShare?: boolean;
  /** The owner's own figures, so their private cards join the rest. */
  amounts?: WrappedPrivateStats | null;
  choices?: WrappedChoices;
  onSwitch?: (kind: WrappedKind) => void;
  onReplay?: () => void;
  /** The owner's sign-in, so their card reads the view they're on, even just after a switch. */
  authHeaders?: () => Promise<HeadersInit | undefined>;
}) {
  const reduce = useReducedMotion();
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<"saved" | "again" | null>(null);
  const persona = personaCopy(wrapped.stats);
  const other: WrappedKind = wrapped.stats.kind === "crypto" ? "stocks" : "crypto";
  const canSwitch = !!choices?.[other] && !!onSwitch;
  const intent = new URL("https://x.com/intent/post");
  intent.searchParams.set("text", wrappedShareText(wrapped));
  intent.searchParams.set("url", wrappedShareUrl(wrapped.id));

  // The card image is fetched ahead too, so the tap can open the share sheet.
  const cardUrl = sceneImagePath(wrapped.id, "card", wrapped.stats.kind);
  const cardName = `oren-wrapped-${wrapped.stats.year}.png`;
  const [card, setCard] = useState<File | null>(null);
  useEffect(() => {
    if (!canShare) return;
    const controller = new AbortController();
    void (async () => (owner ? await authHeaders?.() : undefined))()
      .then((headers) => fetchImage(cardUrl, cardName, headers, controller.signal))
      .then(setCard, () => {});
    return () => controller.abort();
  }, [canShare, cardUrl, cardName, owner, authHeaders]);

  const saveCard = async () => {
    try {
      if (card) {
        deliverImage(card, wrappedShareText(wrapped));
        setSaved("saved");
        return;
      }
      const file = await fetchImage(cardUrl, cardName, owner ? await authHeaders?.() : undefined);
      // Keep it, so a second tap shares at once if this one lost the share sheet.
      setCard(file);
      setSaved((await deliverFetched(file, wrappedShareText(wrapped))) === "again" ? "again" : "saved");
    } catch {
      /* Cancelled, or the image couldn't be made. */
    }
  };

  // A video costs a server encode, so it's only made when the owner asks for it. Share
  // sheets open only straight from a tap, so the tap that finishes making it can't also
  // share it: the button turns into "Share the video" with the file in hand.
  type VideoState = { status: "idle" | "making" | "failed" } | { status: "ready"; file: File };
  // Tagged with the Wrapped it was made for, so switching views reads as idle again.
  const videoFor = `${wrapped.id}:${wrapped.stats.kind}`;
  const [videoState, setVideoState] = useState<{ for: string; state: VideoState } | null>(null);
  const video: VideoState = videoState?.for === videoFor ? videoState.state : { status: "idle" };
  const setVideo = (state: VideoState) => setVideoState({ for: videoFor, state });
  const making = useRef<AbortController | null>(null);
  useEffect(() => () => making.current?.abort(), [videoFor]);

  const makeVideo = async () => {
    const controller = new AbortController();
    making.current = controller;
    setVideo({ status: "making" });
    try {
      const response = await fetch(wrappedVideoPath(wrapped.id), { signal: controller.signal });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("video/")) throw new Error("No video");
      const file = new File([await response.blob()], `oren-wrapped-${wrapped.stats.year}.mp4`, { type: "video/mp4" });
      if (!controller.signal.aborted) setVideo({ status: "ready", file });
    } catch {
      if (!controller.signal.aborted) setVideo({ status: "failed" });
    }
  };

  const shareText = `${wrappedShareText(wrapped)}\n${wrappedShareUrl(wrapped.id)}`;
  const onVideo = () => {
    if (video.status === "ready") deliverImage(video.file, shareText);
    else if (video.status !== "making") void makeVideo();
  };

  const share = () => {
    // The best thing in hand: the video if it's made, else the card (fetched ahead).
    const file = video.status === "ready" ? video.file : card;
    if (file && navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file], text: shareText }).catch(() => {});
      return;
    }
    // No share sheet: post the link on X.
    window.open(intent.href, "_blank", "noopener,noreferrer");
  };

  const videoLabel =
    video.status === "ready"
      ? "Share the video"
      : video.status === "making"
        ? "Making your video"
        : video.status === "failed"
          ? "The video didn't finish. Try again"
          : "Make a video of your year";

  const small = "flex size-12 items-center justify-center rounded-full bg-white/10 backdrop-blur-xl transition-[background-color,transform] hover:bg-white/20 active:scale-95";

  return (
    <div className="grid w-full flex-1 items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-16">
      <motion.div
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="mx-auto w-full max-w-[300px] md:order-2 md:max-w-[400px]"
        initial={reduce ? false : { opacity: 0, y: 40, scale: 0.94 }}
        transition={{ duration: 1.2, ease: EASE, delay: 0.15 }}
      >
        <WrappedCard wrapped={wrapped} />
      </motion.div>
      <div className="md:order-1">
        <Kinetic className="text-[clamp(2.6rem,6vw,5.2rem)] font-semibold leading-[.95] tracking-[-.045em]" text="That's a wrap." />
        <FadeUp className="mt-4 max-w-[34ch] text-[clamp(1.05rem,1.6vw,1.3rem)] leading-[1.5] text-white/70" delay={0.4}>
          {owner ? `${persona.title}. Share it, and see what your friends get.` : `${persona.title}. What kind of trader are you?`}
        </FadeUp>
        <FadeUp className="mt-8 flex flex-wrap items-center gap-3" delay={0.6}>
          {!owner ? (
            <ButtonLink href="/wrapped" size="xl" variant="white">
              <Wallet aria-hidden className="size-4" strokeWidth={1.75} /> Wrap my own year
            </ButtonLink>
          ) : (
            <Button onClick={share} size="xl" variant="white">
              <Share2 aria-hidden className="size-4" strokeWidth={1.75} /> Share my Wrapped
            </Button>
          )}
          {canShare ? (
            <>
              <a aria-label="Post on X" className={small} href={intent.href} rel="noopener noreferrer" target="_blank">
                <XLogo className="size-4" />
              </a>
              <button aria-label={saved === "saved" ? "Card saved" : saved === "again" ? "Tap again to save the card" : "Save the card"} className={small} onClick={() => void saveCard()} title={saved === "again" ? "Tap again" : undefined} type="button">
                {saved === "saved" ? <Check aria-hidden className="size-[18px]" /> : <Download aria-hidden className="size-[18px]" />}
              </button>
            </>
          ) : null}
          {owner ? (
            <>
              <button
                aria-busy={video.status === "making"}
                aria-label={videoLabel}
                className={small}
                disabled={video.status === "making"}
                onClick={onVideo}
                title={videoLabel}
                type="button"
              >
                {video.status === "making" ? (
                  <LoaderCircle aria-hidden className="size-[18px] animate-spin motion-reduce:animate-none" />
                ) : video.status === "ready" ? (
                  <Share2 aria-hidden className="size-[18px]" />
                ) : video.status === "failed" ? (
                  <RotateCcw aria-hidden className="size-[18px]" />
                ) : (
                  <Film aria-hidden className="size-[18px]" />
                )}
              </button>
              <button
                aria-label={copied ? "Link copied" : "Copy link"}
                className={small}
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(wrappedShareUrl(wrapped.id))
                    .then(() => setCopied(true))
                    .catch(() => window.prompt("Copy your link", wrappedShareUrl(wrapped.id)))
                }
                type="button"
              >
                {copied ? <Check aria-hidden className="size-[18px]" /> : <Copy aria-hidden className="size-[18px]" />}
              </button>
            </>
          ) : null}
        </FadeUp>
        {owner ? (
          <FadeUp delay={0.7}>
            <AllCards amounts={amounts} authHeaders={authHeaders} owner shareText={`${wrappedShareText(wrapped)}\n${wrappedShareUrl(wrapped.id)}`} wrapped={wrapped} />
          </FadeUp>
        ) : null}
        {canSwitch || onReplay ? (
          <FadeUp className="mt-8 flex items-center gap-6 text-[14px]" delay={0.8}>
            {onReplay ? (
              <button className="inline-flex items-center gap-2 text-[14px]! text-white/60 transition-colors hover:text-white" onClick={onReplay} type="button">
                <RotateCcw aria-hidden className="size-4" /> Replay
              </button>
            ) : null}
            {canSwitch ? (
              <button className="inline-flex items-center gap-2 text-[14px]! font-medium! text-[#fdd793] transition-colors hover:text-white" onClick={() => onSwitch!(other)} type="button">
                Watch your {kindWords(other).market} year <ArrowRight aria-hidden className="size-4" />
              </button>
            ) : null}
          </FadeUp>
        ) : null}
      </div>
    </div>
  );
}
