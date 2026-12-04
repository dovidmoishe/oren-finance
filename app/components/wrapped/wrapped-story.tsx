"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronLeft, ChevronRight, LoaderCircle, Lock, Pause, Play, RotateCcw, Share, Volume2, VolumeX, X } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MONTHS, PRIVATE_SCENES, formatDay, formatPct, formatSignedUsd, formatSol, formatUsd, holdText, kindWords, logoOf, personaCopy, sceneImagePath, scenesFor, shortName, type WrappedSceneKey } from "@/lib/wrapped";
import type { Wrapped, WrappedPlay, WrappedPrivateStats } from "@/types/wrapped";
import { Decode, EASE, FadeUp, Kicker, Kinetic, logoSrc, Odometer, StockLogo } from "./story-parts";
import { Crowd, Dial, FeeGrid, Galaxy, MonthBars, PersonaEmblem, WeekBars } from "./story-viz";
import { BAR, DROP, type Track } from "./track";
import { useDialog } from "./use-dialog";

type Scene = {
  key: WrappedSceneKey;
  /** File name in /wrapped/scenes (portrait) and /wrapped/scenes/wide (landscape). */
  painting: string;
  /** Bars it lasts; the build scenes share the eight bars before the drop. */
  bars: number;
  build?: boolean;
  text: () => ReactNode;
  /** The right-hand visual on wide screens; above the text on phones. */
  visual?: () => ReactNode;
};

export type StoryProps = {
  wrapped: Wrapped;
  /** Dollar figures to show: the owner's own, or the ones they chose to share. */
  amounts?: WrappedPrivateStats;
  owner: boolean;
  track: Track;
  timeZone?: string;
  /** The last scene: the share card and actions. */
  finale: ReactNode;
  /** The Wrapped whose scene images are shared. */
  shareId: string;
  shareKind?: "stocks" | "crypto";
  /** The owner's sign-in, so their private scenes (profit, amounts) can be saved as images. */
  authHeaders?: () => Promise<HeadersInit | undefined>;
  onClose?: () => void;
};

const HEADLINE = "text-[clamp(2.4rem,6.4vw,5.6rem)] font-semibold leading-[.95] tracking-[-.045em]";
const SUB = "text-[clamp(1.25rem,2.2vw,1.9rem)] font-medium leading-[1.25] tracking-[-.02em] text-white/80";
const GIANT = "font-semibold leading-[.8] tracking-[-.06em] tabular-nums";

function buildScenes(wrapped: Wrapped, amounts: WrappedPrivateStats | undefined, owner: boolean, timeZone: string | undefined, reduce: boolean): Scene[] {
  const { stats } = wrapped;
  const words = kindWords(stats.kind);
  const persona = personaCopy(stats);
  const [top, ...rest] = stats.topStocks;
  const crypto = stats.kind === "crypto";
  const all: Record<Exclude<WrappedSceneKey, "card">, () => Scene> = {
    intro: () => ({
      key: "intro",
      build: true,
      bars: 4,
      painting: "intro",
      text: () => (
        <>
          <Kicker className="text-[#c7bde7]">{shortName(wrapped)} · Oren Wrapped</Kicker>
          <motion.p
            animate={{ opacity: 1, y: 0 }}
            className={`mt-4 bg-[linear-gradient(180deg,#fff_30%,#d9d0f2_75%,#fdcda2)] bg-clip-text text-[clamp(6rem,19vw,16rem)] text-transparent ${GIANT}`}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 30 }}
            transition={{ duration: 2.2, ease: EASE }}
          >
            {stats.year}
          </motion.p>
          <Kinetic className={`mt-6 max-w-[14ch] ${HEADLINE}`} delay={1.1} text={`Let's rewind your year in ${words.market}.`} />
        </>
      ),
    }),
    first: () => {
      const first = stats.firstTrade!;
      return {
        key: "first",
        build: true,
        bars: 4,
        painting: "rhythm",
        text: () => (
          <>
            <Kicker className="text-[#f4bfae]">Where it started</Kicker>
            <Kinetic className={`mt-4 ${HEADLINE}`} text={`${formatDay(first.at, timeZone)}.`} />
            <FadeUp className={`mt-5 flex items-center gap-3 ${SUB}`} delay={0.7}>
              <StockLogo size={40} stock={first} />
              <span>
                Your first {first.side}: <span className="text-white">{first.name}</span>
              </span>
            </FadeUp>
            <FadeUp className="mt-10 text-[15px] text-white/55" delay={4.4}>
              And then it all kicked off.
            </FadeUp>
          </>
        ),
        visual: () => <BigLogo stock={first} tone="rose" />,
      };
    },
    trades: () => ({
      key: "trades",
      bars: 2,
      painting: "trades",
      text: () => (
        <>
          <Kicker className="text-[#fdd793]">Trades</Kicker>
          <Kinetic className={`mt-4 ${SUB}`} text="This year you made" />
          <p className={`mt-2 text-[clamp(7rem,22vw,17rem)] ${GIANT}`}>
            <Odometer value={stats.trades} />
          </p>
          <Kinetic className={`mt-1 ${HEADLINE}`} delay={0.4} text="trades." />
          <FadeUp className="mt-8 flex gap-10 text-white/70" delay={1}>
            {[
              ["buys", stats.buys],
              ["sells", stats.sells],
              ["days in the market", stats.activeDays],
            ].map(([label, value]) => (
              <p className="text-[15px]" key={label}>
                <span className="block text-[clamp(1.6rem,2.6vw,2.2rem)] font-semibold tabular-nums tracking-[-.03em] text-white">{value}</span>
                {label}
              </p>
            ))}
          </FadeUp>
        </>
      ),
      visual: () => <Galaxy legend={false} seed={wrapped.id} stats={stats} />,
    }),
    range: () => ({
      key: "range",
      bars: 2,
      painting: crypto ? "crypto" : "rhythm",
      text: () => (
        <>
          <Kicker className={crypto ? "text-[#9fe7de]" : "text-[#c7bde7]"}>Range</Kicker>
          <p className={`mt-4 text-[clamp(7rem,20vw,15rem)] ${GIANT}`}>
            <Odometer value={stats.stocks} />
          </p>
          <Kinetic className={`mt-2 ${HEADLINE}`} delay={0.35} text={stats.stocks === 1 ? `${words.one}. You knew what you liked.` : `different ${words.many}.`} />
        </>
      ),
      visual: () => <Orbit stocks={[...stats.topStocks, ...stats.holdings]} />,
    }),
    top: () => ({
      key: "top",
      bars: 2,
      painting: "top",
      text: () => (
        <>
          <Kicker className="text-[#fdd793]">Your number one</Kicker>
          <Kinetic className={`mt-4 ${HEADLINE}`} delay={0.2} text={top!.name} />
          <FadeUp className={`mt-3 ${SUB}`} delay={0.6}>
            ${top!.ticker} · {top!.trades} {top!.trades === 1 ? "trade" : "trades"}
          </FadeUp>
          {rest.length ? (
            <FadeUp className="mt-8 flex flex-wrap gap-x-8 gap-y-3" delay={1}>
              {rest.map((stock, index) => (
                <span className="flex items-center gap-2.5 text-[16px] text-white/75" key={stock.ticker}>
                  <span className="font-medium text-[#fdd793]">{index + 2}</span>
                  <StockLogo size={28} stock={stock} />
                  {stock.name}
                  <span className="text-white/45">{stock.trades}</span>
                </span>
              ))}
            </FadeUp>
          ) : null}
        </>
      ),
      visual: () => <BigLogo stock={top!} tone="gold" />,
    }),
    month: () => {
      const busiest = stats.busiestMonth!;
      return {
        key: "month",
        bars: 2,
        painting: "persona",
        text: () => (
          <>
            <Kicker className="text-[#fdd793]">Your month</Kicker>
            <Kinetic className={`mt-4 text-[clamp(4rem,11vw,9rem)] ${GIANT}`} text={MONTHS[busiest.month - 1]} />
            <Kinetic className={`mt-4 ${SUB}`} delay={0.4} text={`${busiest.trades} trades in one month. Your busiest by far.`} />
          </>
        ),
        visual: () => <MonthBars stats={stats} />,
      };
    },
    clock: () => {
      const night = stats.nightShare >= stats.weekendShare;
      return {
        key: "clock",
        bars: 2,
        painting: "rhythm",
        text: () => (
          <>
            <Kicker className="text-[#9fe7de]">After hours</Kicker>
            <Kinetic className={`mt-4 max-w-[12ch] ${HEADLINE}`} text={night ? (stats.nightShare > 0 ? "The night was yours." : "You kept sensible hours.") : "Weekends were yours."} />
          </>
        ),
        visual: () =>
          night && stats.hourly?.length === 24 ? (
            <Dial hourly={stats.hourly} />
          ) : !night && stats.weekly?.length === 7 ? (
            <WeekBars weekly={stats.weekly} />
          ) : (
            <div className="flex gap-[clamp(1.5rem,4vw,3.5rem)]">
              <Ring label="on a weekend" value={stats.weekendShare} />
              <Ring label="after midnight" value={stats.nightShare} />
            </div>
          ),
      };
    },
    fees: () => {
      const fees = stats.fees!;
      return {
        key: "fees",
        bars: 2,
        painting: "night",
        text: () => (
          <>
            <Kicker className="text-[#9fe7de]">Network fees</Kicker>
            <p className={`mt-4 flex whitespace-nowrap text-[clamp(3.6rem,11vw,9rem)] ${GIANT}`}>{formatSol(fees.sol)}</p>
            <Kinetic className={`mt-4 ${SUB}`} delay={0.4} text={`across ${fees.transactions.toLocaleString("en-US")} transactions.`} />
            {fees.failed ? (
              <FadeUp className="mt-3 text-[16px] text-white/60" delay={0.9}>
                {fees.failed.toLocaleString("en-US")} of them failed. You paid anyway.
              </FadeUp>
            ) : null}
            {amounts?.feesUsd != null ? (
              <FadeUp className="mt-2 text-[16px] text-white/60" delay={1.1}>
                About {formatUsd(amounts.feesUsd)} at the time.
              </FadeUp>
            ) : null}
          </>
        ),
        visual: () => <FeeGrid fees={fees} />,
      };
    },
    volume: () => ({
      key: "volume",
      bars: 2,
      painting: "top",
      text: () => (
        <>
          <Kicker className="text-[#fdd793]">Volume</Kicker>
          <Kinetic className={`mt-4 ${SUB}`} text="You moved" />
          <p className={`mt-2 flex whitespace-nowrap text-[clamp(3.6rem,11vw,9rem)] ${GIANT}`}>
            $<Odometer value={Math.round(amounts!.volumeUsd!)} />
          </p>
          <Kinetic className={`mt-3 ${HEADLINE}`} delay={0.5} text={`through ${words.market}.`} />
          {amounts!.biggestTradeUsd != null ? (
            <FadeUp className="mt-6 text-[16px] text-white/70" delay={1}>
              Biggest single trade: <span className="text-white">{formatUsd(amounts!.biggestTradeUsd)}</span>
            </FadeUp>
          ) : null}
          {owner && !wrapped.amounts ? (
            <FadeUp className="mt-3 flex items-center gap-1.5 text-[13px] text-white/50" delay={1.2}>
              <Lock aria-hidden size={13} /> Only you can see this
            </FadeUp>
          ) : null}
        </>
      ),
    }),
    plays: () => {
      const order = ["degen", "best_call", "investment", "worst"] as const;
      const plays = [...amounts!.plays!].sort((a, b) => order.indexOf(a.play) - order.indexOf(b.play));
      const [lead, next] = plays;
      const title = { degen: "Biggest degen play", best_call: "Best call of the year", investment: "Best long hold", worst: "The one that got away" }[lead.play];
      return {
        key: "plays",
        bars: 2,
        painting: "trades",
        text: () => (
          <>
            <Kicker className="text-[#f4bfae]">{title}</Kicker>
            <Kinetic className={`mt-4 text-[clamp(4rem,11vw,9rem)] ${GIANT}`} text={`$${lead.ticker}`} />
            <FadeUp className={`mt-4 ${SUB}`} delay={0.5}>
              {playLine(lead)}
            </FadeUp>
            <FadeUp className={`mt-5 text-[clamp(2rem,4vw,3.2rem)] font-semibold tracking-[-.04em] ${lead.pnlUsd >= 0 ? "text-[#fdd793]" : "text-[#f4bfae]"}`} delay={0.8}>
              {formatPct(lead.returnPct)} · {formatSignedUsd(lead.pnlUsd)}
            </FadeUp>
            {next ? (
              <FadeUp className="mt-8 flex items-center gap-3 text-[15px] text-white/70" delay={1.2}>
                <StockLogo size={30} stock={next} />
                {{ degen: "Degen play", best_call: "Best call", investment: "Best long hold", worst: "Toughest" }[next.play]}: <span className="text-white">${next.ticker}</span> {formatPct(next.returnPct)}
              </FadeUp>
            ) : null}
          </>
        ),
        visual: () => (
          <motion.div animate={{ opacity: 1, scale: 1, rotate: 0 }} initial={{ opacity: 0, scale: 0.6, rotate: -12 }} transition={{ duration: 1.1, ease: EASE }}>
            <StockLogo className="size-[clamp(120px,16vw,220px)]! shadow-[0_30px_80px_rgb(0_0_0/.5)]" size={200} stock={lead} />
          </motion.div>
        ),
      };
    },
    rank: () => {
      const ranks = wrapped.ranks!;
      const fan = ranks.topAssetTopPct != null && ranks.topAssetFans >= 10 && top;
      return {
        key: "rank",
        bars: 2,
        painting: "night",
        text: () => (
          <>
            <Kicker className="text-[#9fe7de]">{ranks.tradesTopPct != null ? "Among Oren traders" : `Top ${top?.name} trader`}</Kicker>
            <p className={`mt-4 flex items-baseline gap-[.18em] whitespace-nowrap text-[clamp(4.5rem,14vw,12rem)] ${GIANT}`}>
              <span>Top</span>
              <span className="inline-flex">
                <Odometer value={ranks.tradesTopPct ?? ranks.topAssetTopPct!} />%
              </span>
            </p>
            <FadeUp className={`mt-5 max-w-[30ch] ${SUB}`} delay={0.5}>
              {ranks.tradesTopPct != null
                ? `You made more trades than ${100 - ranks.tradesTopPct}% of everyone on Oren Wrapped.`
                : `Of the ${ranks.topAssetFans.toLocaleString("en-US")} people whose number one was ${top!.name}.`}
            </FadeUp>
            {fan && ranks.tradesTopPct != null ? (
              <FadeUp className={`mt-6 flex items-center gap-3 ${SUB}`} delay={1.1}>
                <StockLogo size={36} stock={top} />
                And top {ranks.topAssetTopPct}% of {top.name} traders.
              </FadeUp>
            ) : null}
          </>
        ),
        visual: () => <Crowd pct={ranks.tradesTopPct ?? ranks.topAssetTopPct!} />,
      };
    },
    persona: () => ({
      key: "persona",
      bars: 4,
      painting: "persona",
      text: () => (
        <>
          <Kicker className="text-[#c7bde7]">Your trader type</Kicker>
          <Decode className={`mt-4 block text-[clamp(3.6rem,10vw,8.5rem)] ${GIANT}`} delay={0.3} duration={1.5} text={persona.title} />
          <FadeUp className={`mt-6 max-w-[30ch] ${SUB}`} delay={1.9}>
            {persona.line}
          </FadeUp>
        </>
      ),
      visual: () => <PersonaEmblem persona={stats.persona} />,
    }),
  };
  return scenesFor(stats, amounts, wrapped.ranks)
    .filter((key): key is Exclude<WrappedSceneKey, "card"> => key !== "card")
    .map((key) => all[key]());
}

/** "Bought March 18 at 2am, sold 7 hours later." */
export function playLine(play: WrappedPlay, timeZone?: string) {
  const bought = formatDay(play.boughtAt, timeZone);
  if (play.open) return `In since ${bought}. Still holding.`;
  return `Bought ${bought}, sold ${holdText(play.holdDays) ?? "soon"} later.`;
}

/** Where each scene starts on the track. The build scenes split the eight bars before the drop. */
function timeline(scenes: Scene[]) {
  const build = scenes.filter((scene) => scene.build).length;
  const starts: number[] = [];
  let at = 0;
  for (const scene of scenes) {
    if (scene.build) {
      starts.push(at);
      at += DROP / build;
    } else {
      at = Math.max(at, DROP);
      starts.push(at);
      at += scene.bars * BAR;
    }
  }
  return { starts, finale: at };
}

/** A logo, large and glowing, for the scenes about one asset. */
const GLOW = {
  gold: "bg-[radial-gradient(closest-side,rgb(253_215_147/.45),transparent)]",
  rose: "bg-[radial-gradient(closest-side,rgb(244_191_174/.45),transparent)]",
};

function BigLogo({ stock, tone }: { stock: Parameters<typeof StockLogo>[0]["stock"]; tone: keyof typeof GLOW }) {
  const reduce = useReducedMotion();
  return (
    <div className="relative grid place-items-center">
      <span aria-hidden className={`absolute size-[150%] rounded-full blur-2xl ${GLOW[tone]}`} />
      <motion.div animate={{ opacity: 1, scale: 1 }} initial={reduce ? false : { opacity: 0, scale: 0.7 }} transition={{ duration: 1.1, ease: EASE }}>
        <StockLogo className="size-[min(44vw,24svh,240px)]! shadow-[0_30px_80px_rgb(0_0_0/.5),0_0_0_6px_rgb(255_255_255/.18)] md:size-[min(22vw,40svh,300px)]!" size={240} stock={stock} />
      </motion.div>
    </div>
  );
}

function Ring({ value, label }: { value: number; label: string }) {
  const reduce = useReducedMotion();
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="text-center">
      <div className="relative size-[clamp(120px,15vw,190px)]">
        <svg aria-hidden className="size-full -rotate-90" viewBox="0 0 110 110">
          <circle className="stroke-white/12" cx="55" cy="55" fill="none" r={radius} strokeWidth="5" />
          <motion.circle
            animate={{ strokeDashoffset: circumference * (1 - value) }}
            className="stroke-[#9fe7de]"
            cx="55"
            cy="55"
            fill="none"
            initial={reduce ? false : { strokeDashoffset: circumference }}
            r={radius}
            strokeDasharray={circumference}
            strokeLinecap="round"
            strokeWidth="5"
            transition={{ delay: 0.5, duration: 1.6, ease: EASE }}
          />
        </svg>
        <span className="absolute inset-0 grid place-items-center text-[clamp(1.8rem,3vw,2.6rem)] font-semibold tabular-nums tracking-[-.04em]">{Math.round(value * 100)}%</span>
      </div>
      <p className="mt-3 text-[14px] text-white/65">{label}</p>
    </div>
  );
}

/** The logos traded and held, drifting slowly around a ring. */
function Orbit({ stocks }: { stocks: Array<{ ticker: string; name: string; logo?: string }> }) {
  const reduce = useReducedMotion();
  const unique = stocks.filter((stock, index) => stocks.findIndex((other) => other.ticker === stock.ticker) === index).slice(0, 6);
  return (
    <div aria-hidden className="relative aspect-square w-[clamp(220px,30vw,420px)]">
      <span className="absolute inset-0 rounded-full border border-white/12" />
      <span className="absolute inset-[22%] rounded-full border border-white/8" />
      <motion.div animate={reduce ? undefined : { rotate: 360 }} className="absolute inset-0" transition={{ duration: 40, ease: "linear", repeat: Infinity }}>
        {unique.map((stock, index) => {
          const angle = (index / unique.length) * Math.PI * 2 - Math.PI / 2;
          const ring = index % 2 ? 0.28 : 0.5;
          return (
            <motion.div
              animate={{ opacity: 1, scale: 1 }}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              initial={reduce ? false : { opacity: 0, scale: 0.6 }}
              key={stock.ticker}
              style={{ left: `${50 + Math.cos(angle) * ring * 100}%`, top: `${50 + Math.sin(angle) * ring * 100}%` }}
              transition={{ delay: 0.25 + index * 0.1, duration: 0.9, ease: EASE }}
            >
              <motion.div animate={reduce ? undefined : { rotate: -360 }} transition={{ duration: 40, ease: "linear", repeat: Infinity }}>
                <StockLogo className="shadow-[0_16px_40px_rgb(0_0_0/.45)]" size={index % 2 ? 48 : 64} stock={stock} />
              </motion.div>
            </motion.div>
          );
        })}
      </motion.div>
    </div>
  );
}

/** Fetches one share image as a file. */
/** Every painting a story can show. */
const PAINTINGS = ["intro", "rhythm", "trades", "crypto", "top", "persona", "night", "finale"] as const;

/** The painting's file for this screen: portrait under 768px, wide from there (Tailwind's md). */
function paintingSrc(painting: string, wide: boolean) {
  return wide ? `/wrapped/scenes/wide/${painting}.webp` : `/wrapped/scenes/${painting}.webp`;
}

/**
 * Share images already fetched this visit, by who asked and URL, so a replay, a second tap
 * or a return to a scene never downloads one again. About 300 KB each; the oldest go past 24.
 */
const shareFiles = new Map<string, File>();

/** The cache key for a share image: who asks is part of it (an owner's copy carries their figures). */
export function shareFileKey(owner: boolean, url: string) {
  return `${owner ? "owner" : "visitor"}:${url}`;
}

/** A share image already fetched this visit, if there is one. */
export function cachedShareFile(key: string) {
  return shareFiles.get(key);
}

export function rememberShareFile(key: string, file: File) {
  shareFiles.delete(key);
  shareFiles.set(key, file);
  for (const oldest of shareFiles.keys()) {
    if (shareFiles.size <= 24) break;
    shareFiles.delete(oldest);
  }
}

const inflight = new Map<string, Promise<File>>();

/**
 * A share image, fetched once: from the cache if it's here, else joining a request already
 * under way (the story warms the cards the end screen shows), else a new request.
 */
export function loadShareFile(owner: boolean, url: string, fileName: string, headers?: HeadersInit) {
  const key = shareFileKey(owner, url);
  const cached = shareFiles.get(key);
  if (cached) return Promise.resolve(cached);
  let pending = inflight.get(key);
  if (!pending) {
    pending = fetchImage(url, fileName, headers)
      .then((file) => {
        rememberShareFile(key, file);
        return file;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}

// Kept, not just started: a browser may drop the download of an image nothing refers to.
const preloaded = new Map<string, HTMLImageElement>();

function preload(src: string) {
  if (preloaded.has(src)) return;
  const image = new window.Image();
  image.decoding = "async";
  image.src = src;
  preloaded.set(src, image);
}

/** Every token logo a Wrapped's scenes can show, wherever it sits in the stats. */
function logosIn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) logosIn(item, found);
  else if (value && typeof value === "object")
    for (const [key, item] of Object.entries(value)) {
      if (key === "logo" && typeof item === "string" && item) found.add(item);
      else logosIn(item, found);
    }
  // SOL's mark is our own file, not in the data.
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const logo = logoOf(value as { assetId?: string; logo?: string });
    if (logo) found.add(logo);
  }
  return found;
}

/**
 * Starts downloading every painting for this screen size, and the Wrapped's token logos,
 * so each scene is complete when the music gets to it. About a megabyte of paintings;
 * safe to call often.
 */
export function preloadPaintings(wrapped?: Pick<Wrapped, "stats" | "amounts">) {
  if (typeof window === "undefined") return;
  const wide = window.matchMedia("(min-width: 768px)").matches;
  for (const painting of PAINTINGS) preload(paintingSrc(painting, wide));
  if (wrapped) for (const logo of logosIn([wrapped.stats, wrapped.amounts])) preload(logoSrc(logo));
}

/** A painting that fades in once it has fully loaded, never drawn half downloaded. */
function Painting({ painting }: { painting: string }) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const shown = loaded === painting;
  // Both sizes are in the page; only the one this screen shows decides when to fade in.
  const showIfReady = (image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth && (image.checkVisibility ? image.checkVisibility() : image.offsetParent !== null)) setLoaded(painting);
  };
  const onLoad = (event: React.SyntheticEvent<HTMLImageElement>) => showIfReady(event.currentTarget);
  return (
    <div className={`absolute inset-0 transition-opacity duration-700 ease-out motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`}>
      {/* Plain images: already-sized WebPs at exactly the URLs preloadPaintings fetched, so
          the browser reuses those downloads (next/image would add a ?dpl= and fetch again).
          The ref catches an image already in the cache, which loads before onLoad is attached. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
      <img alt="" aria-hidden className="absolute inset-0 size-full object-cover md:hidden" decoding="async" onLoad={onLoad} ref={showIfReady} src={paintingSrc(painting, false)} />
      {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
      <img alt="" aria-hidden className="absolute inset-0 hidden size-full object-cover md:block" decoding="async" onLoad={onLoad} ref={showIfReady} src={paintingSrc(painting, true)} />
    </div>
  );
}

export async function fetchImage(url: string, fileName: string, headers?: HeadersInit, signal?: AbortSignal) {
  const response = await fetch(url, { headers, cache: "no-store", signal });
  const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!response.ok || !type.startsWith("image/")) throw new Error("image");
  // Share images are JPEGs now; keep the file name's extension true to what came back.
  const name = fileName.replace(/\.(png|jpe?g)$/i, type === "image/jpeg" ? ".jpg" : ".png");
  return new File([await response.blob()], name, { type });
}

/**
 * Hands an image to the share sheet where there is one, or downloads it. Call it straight
 * from a tap: browsers only open the share sheet during the tap.
 */
export function deliverImage(file: File, text: string) {
  if (navigator.canShare?.({ files: [file] })) {
    // A share sheet that won't open for this file (not a cancel) still gets the image saved.
    void navigator.share({ files: [file], text }).catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) download(file);
    });
    return "shared" as const;
  }
  download(file);
  return "saved" as const;
}

function download(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5_000);
}

/**
 * Delivers a file fetched after the tap. The fetch may have outlasted the tap's permission to
 * open the share sheet; then the browser refuses ("again"), and a second tap, with the file
 * already in hand, works. Any other refusal saves the file instead, so Share never dead-ends.
 */
export async function deliverFetched(file: File, text: string) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return "shared" as const;
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotAllowedError") return "again" as const;
      if (error instanceof DOMException && error.name === "AbortError") throw error;
    }
  }
  download(file);
  return "saved" as const;
}

/**
 * The Wrapped, played like a short film: full-screen painted scenes timed to the soundtrack.
 * The build plays the opening, the drop lands on the trade count, and each scene after
 * changes on the bar. Click the right side (or →) to skip ahead, the left (or ←) to go
 * back, Space to pause. The music follows.
 */
export function WrappedStory({ wrapped, amounts, owner, track, timeZone, finale, shareId, shareKind, authHeaders, onClose }: StoryProps) {
  const reduce = useReducedMotion();
  useEffect(() => preloadPaintings(wrapped), [wrapped]);
  const scenes = useMemo(() => buildScenes(wrapped, amounts, owner, timeZone, !!reduce), [wrapped, amounts, owner, timeZone, reduce]);
  const { starts, finale: finaleAt } = useMemo(() => timeline(scenes), [scenes]);
  const total = scenes.length + 1;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const waitingNow = useRef(false);
  const [muted, setMuted] = useState(track.muted);
  const [drops, setDrops] = useState(0);
  const [sharing, setSharing] = useState<"busy" | "shared" | "saved" | "again" | "failed" | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  useDialog(stage);
  const bars = useRef<HTMLDivElement>(null);
  const pulse = useRef<HTMLDivElement>(null);
  const shown = useRef(0);
  const last = index === total - 1;
  const dropIndex = scenes.findIndex((scene) => !scene.build);

  const show = useCallback(
    (slide: number) => {
      shown.current = slide;
      setIndex(slide);
      setSharing(null);
      if (slide === dropIndex) setDrops((count) => count + 1);
      // A swish as each scene arrives; a bell for the trader type and the finale.
      track.cue(slide >= scenes.length || scenes[slide]?.key === "persona" ? "bell" : "swish");
    },
    [dropIndex, track, scenes],
  );

  const go = useCallback(
    (next: number) => {
      const slide = Math.max(0, Math.min(total - 1, next));
      if (slide !== shown.current) track.cue("tick");
      track.seek((slide >= scenes.length ? finaleAt : starts[slide]) + 0.02);
      show(slide);
    },
    [total, track, scenes.length, finaleAt, starts, show],
  );

  // The music is the clock: the scene, the progress and the light all follow it.
  useEffect(() => {
    let frame = 0;
    let before = track.time();
    // The swell starts half a second ahead so it peaks on the drop.
    const riseAt = DROP - 0.55;
    const loop = () => {
      const t = track.time();
      if (before < riseAt && t >= riseAt && t - before < 0.5) track.cue("rise");
      before = t;
      let slide = scenes.length;
      if (t < finaleAt) {
        slide = 0;
        for (let i = 0; i < starts.length; i++) if (t >= starts[i]) slide = i;
      }
      // Once on the last scene, stay there while the music carries on.
      if (shown.current === scenes.length) slide = scenes.length;
      if (slide !== shown.current) show(slide);
      const fills = bars.current?.children;
      if (fills)
        for (let i = 0; i < fills.length; i++) {
          let progress = i < slide || (i === slide && slide === scenes.length) ? 1 : 0;
          if (i === slide && slide < scenes.length) {
            const end = slide + 1 < scenes.length ? starts[slide + 1] : finaleAt;
            progress = Math.min(1, Math.max(0, (t - starts[slide]) / (end - starts[slide])));
          }
          (fills[i].firstElementChild as HTMLElement).style.transform = `scaleX(${progress})`;
        }
      // Only a change re-renders; the frame loop itself never sets state.
      const buffering = track.buffering();
      if (buffering !== waitingNow.current) {
        waitingNow.current = buffering;
        setWaiting(buffering);
      }
      // Set on the one layer that uses it: a property on the stage made every element restyle.
      if (pulse.current && !reduce) pulse.current.style.opacity = (track.level() * 0.06).toFixed(3);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [track, scenes.length, starts, finaleAt, reduce, show]);

  const togglePause = useCallback(() => {
    if (track.playing) {
      track.pause();
      setPaused(true);
    } else {
      void track.play();
      setPaused(false);
    }
  }, [track]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") go(shown.current + 1);
      else if (event.key === "ArrowLeft") go(shown.current - 1);
      else if (event.key === " ") {
        // Space on a focused control presses it; only elsewhere does it pause.
        if (event.target instanceof Element && event.target.closest("button, a, input, textarea, select, [role='button']")) return;
        event.preventDefault();
        togglePause();
      } else if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose, togglePause]);

  const scene = scenes[index];
  const sceneKey: WrappedSceneKey = scene?.key ?? "card";
  // Private scenes are public images only once the owner shares amounts; until then only
  // the owner can save them, signed in.
  const privateScene = PRIVATE_SCENES.includes(sceneKey) && !wrapped.amounts;
  const shareable = !privateScene || (owner && !!authHeaders);
  const painting = scene?.painting ?? "finale";

  const shareLabel = sharing === "failed" ? "Couldn't make the image. Try again" : sharing === "again" ? "Tap again to share" : sharing === "saved" ? "Saved" : "Share this scene";
  const shareText = `My ${wrapped.stats.year} in ${kindWords(wrapped.stats.kind).market}, wrapped by Oren.`;
  const fileName = `oren-wrapped-${wrapped.stats.year}-${sceneKey}.png`;
  // The kind is always in the URL, so a switch between stocks and crypto can't serve the other's image.
  const imageUrl = sceneImagePath(shareId, sceneKey, shareKind ?? wrapped.stats.kind);

  // Fetch this scene's image while it's on screen, so a tap can share it at once.
  // Who's asking is part of the key: the owner's copy of a private scene carries their figures.
  const cacheKey = shareFileKey(owner, imageUrl);
  useEffect(() => {
    if (!shareable || shareFiles.has(cacheKey)) return;
    // Share images are optional; the music isn't. On a slow connection, fetching one ahead
    // would starve the song, so wait until it's fully downloaded (a tap still fetches).
    if (!track.loaded()) return;
    const timer = setTimeout(async () => {
      try {
        // The owner always signs the request: right after a switch of kind, the public copy
        // can still be the other one, and only the owner's request reads past it.
        await loadShareFile(owner, imageUrl, fileName, owner ? await authHeaders?.() : undefined);
      } catch {
        /* The tap falls back to fetching. */
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [cacheKey, imageUrl, fileName, shareable, owner, authHeaders, track]);

  // The owner's end screen shows every card. Each one is rendered on demand, so fetch them
  // one by one while the story plays (once the music is in), and the row is full by the end.
  const warming = useRef<"idle" | "busy" | "stopped">("idle");
  useEffect(() => () => void (warming.current = "stopped"), []);
  useEffect(() => {
    if (!owner || warming.current !== "idle" || !track.loaded()) return;
    warming.current = "busy";
    const { stats } = wrapped;
    const keys = scenesFor(stats, amounts ?? wrapped.amounts, wrapped.ranks);
    void (async () => {
      const headers = await authHeaders?.();
      for (const key of keys) {
        if (warming.current === "stopped") return;
        try {
          await loadShareFile(true, sceneImagePath(wrapped.id, key, stats.kind), `oren-wrapped-${stats.year}-${key}.png`, headers);
        } catch {
          /* The end screen tries again. */
        }
      }
    })();
  }, [index, owner, wrapped, amounts, authHeaders, track]);

  const shareScene = async () => {
    const cached = shareFiles.get(cacheKey);
    if (cached) {
      setSharing(deliverImage(cached, shareText));
      return;
    }
    setSharing("busy");
    try {
      const file = await fetchImage(imageUrl, fileName, owner ? await authHeaders?.() : undefined);
      // Kept, so a second tap (or a replay) shares at once.
      rememberShareFile(cacheKey, file);
      setSharing(await deliverFetched(file, shareText));
    } catch (error) {
      // Closing the share sheet isn't a failure; an image that couldn't be made is.
      setSharing(error instanceof DOMException && error.name === "AbortError" ? null : "failed");
    }
  };

  return (
    <div aria-label="Your Oren Wrapped" aria-modal="true" className="fixed inset-0 z-[60] overflow-hidden bg-[#07060b] font-wrapped text-white" ref={stage} role="dialog">
      {/* Paintings crossfade under everything, with a slow push in. */}
      <AnimatePresence initial={false}>
        <motion.div
          animate={{ opacity: 1, scale: 1 }}
          className="absolute inset-0"
          exit={{ opacity: 0, transition: { duration: 1.1, ease: "easeInOut" } }}
          initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 1.08 }}
          key={`${painting}-${index}`}
          transition={{ opacity: { duration: 1.1, ease: "easeInOut" }, scale: { duration: 2.4, ease: EASE } }}
        >
          <motion.div animate={reduce ? undefined : { scale: 1.06 }} className="absolute inset-0" initial={false} transition={{ duration: 12, ease: "linear" }}>
            <Painting painting={painting} />
          </motion.div>
        </motion.div>
      </AnimatePresence>
      {/* Light that swells with the kick. Only its opacity changes, which the compositor does
          alone: a brightness filter here repainted the whole painting every frame. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[#fff6e2] opacity-0 will-change-[opacity]" ref={pulse} />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgb(7_6_11/.35)_0%,transparent_22%,transparent_40%,rgb(7_6_11/.88)_100%)] md:bg-[linear-gradient(90deg,rgb(7_6_11/.82)_0%,rgb(7_6_11/.55)_38%,rgb(7_6_11/.1)_70%),linear-gradient(180deg,rgb(7_6_11/.5)_0%,transparent_20%,transparent_75%,rgb(7_6_11/.6)_100%)]" />

      {/* The drop: one soft flash of light. */}
      <AnimatePresence>
        {drops > 0 && index === dropIndex && !reduce ? (
          <motion.div animate={{ opacity: 0 }} className="pointer-events-none absolute inset-0 z-[5] bg-[#fff6e2]" initial={{ opacity: 0.85 }} key={drops} transition={{ duration: 0.9, ease: "easeOut" }} />
        ) : null}
      </AnimatePresence>

      {/* Click zones: back on the left, forward on the right. */}
      {!last ? (
        <div className="absolute inset-0 z-10 flex">
          <button aria-label="Previous scene" className="w-[30%] cursor-w-resize focus-visible:outline-2 focus-visible:-outline-offset-8 focus-visible:outline-white/70" onClick={() => go(shown.current - 1)} type="button" />
          <button aria-label="Next scene" className="flex-1 cursor-e-resize focus-visible:outline-2 focus-visible:-outline-offset-8 focus-visible:outline-white/70" onClick={() => go(shown.current + 1)} type="button" />
        </div>
      ) : null}

      <AnimatePresence mode="wait">
        <motion.main
          animate={{ opacity: 1 }}
          aria-live="polite"
          className={`relative z-[11] mx-auto flex h-dvh w-full max-w-[1440px] flex-col px-6 pb-12 pt-28 md:px-16 md:pb-20 lg:px-24 ${scene ? "pointer-events-none" : "overflow-y-auto overscroll-contain"}`}
          exit={{ opacity: 0, y: -12, filter: reduce ? "none" : "blur(6px)", transition: { duration: 0.35, ease: "easeIn" } }}
          initial={{ opacity: 1 }}
          key={index}
        >
          {scene ? (
            <div className="grid flex-1 grid-rows-[1fr_auto] items-end gap-8 md:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)] md:grid-rows-1 md:items-center">
              <div className="order-2 md:order-1">{scene.text()}</div>
              <div className="order-1 flex items-center justify-center self-center md:order-2">{scene.visual?.()}</div>
            </div>
          ) : (
            <div className="flex flex-1">{finale}</div>
          )}
        </motion.main>
      </AnimatePresence>

      <header className="absolute inset-x-0 top-0 z-20 px-5 pt-4 md:px-10 md:pt-6">
        <div aria-busy={waiting} className={`flex gap-1.5 ${waiting ? "animate-pulse motion-reduce:animate-none" : ""}`} ref={bars}>
          {Array.from({ length: total }, (_, slide) => (
            <span className="h-[2px] flex-1 overflow-hidden rounded-full bg-white/22" key={slide}>
              <span className="block h-full origin-left scale-x-0 rounded-full bg-white" />
            </span>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between">
          <p className="flex items-center gap-2.5 text-[13px] font-medium text-white/85">
            <Image alt="" height={22} src="/oren-mark.svg" unoptimized width={22} />
            Wrapped {wrapped.stats.year}
            <span className="text-white/45">{kindWords(wrapped.stats.kind).label}</span>
          </p>
          <div className="flex items-center gap-1.5">
            {shareable ? (
              <IconButton label={shareLabel} onClick={() => {
                track.cue("click");
                void shareScene();
              }} wide>
                {sharing === "busy" ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" size={16} /> : sharing === "saved" || sharing === "shared" ? <Check aria-hidden size={16} /> : sharing === "failed" ? <RotateCcw aria-hidden size={16} /> : <Share aria-hidden size={16} />}
                <span className={sharing === "again" || sharing === "failed" ? "inline" : "hidden sm:inline"}>{sharing === "saved" ? "Saved" : sharing === "again" ? "Tap again to share" : sharing === "failed" ? "Try again" : "Share"}</span>
              </IconButton>
            ) : null}
            <IconButton
              label={muted ? "Turn sound on" : "Turn sound off"}
              onClick={() => {
                track.setMuted(!muted);
                setMuted(!muted);
              }}
            >
              {muted ? <VolumeX aria-hidden size={16} /> : <Volume2 aria-hidden size={16} />}
            </IconButton>
            <IconButton label={paused ? "Play" : "Pause"} onClick={togglePause}>
              {paused ? <Play aria-hidden size={16} /> : <Pause aria-hidden size={16} />}
            </IconButton>
            {onClose ? (
              <IconButton autoFocus label="Close" onClick={onClose}>
                <X aria-hidden size={17} />
              </IconButton>
            ) : null}
          </div>
        </div>
      </header>

      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-20 hidden items-center justify-between px-10 pb-6 text-[12px] text-white/40 md:flex">
        <span className="tabular-nums">
          {String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}
        </span>
        <span className="pointer-events-auto flex items-center gap-2">
          <button aria-label="Previous scene" className="grid size-9 place-items-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30" disabled={index === 0} onClick={() => go(index - 1)} type="button">
            <ChevronLeft aria-hidden size={18} />
          </button>
          <button aria-label="Next scene" className="grid size-9 place-items-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30" disabled={last} onClick={() => go(index + 1)} type="button">
            <ChevronRight aria-hidden size={18} />
          </button>
        </span>
      </footer>

      {paused ? (
        <div className="pointer-events-none absolute inset-0 z-[15] grid place-items-center">
          <button
            aria-label="Play"
            className="pointer-events-auto grid size-16 place-items-center rounded-full bg-black/30 backdrop-blur-md transition-[background-color,transform] duration-200 hover:bg-black/45 focus-visible:outline-2 focus-visible:outline-white active:scale-95"
            onClick={togglePause}
            type="button"
          >
            <Play aria-hidden className="translate-x-px" size={22} />
          </button>
        </div>
      ) : waiting ? (
        <div aria-live="polite" className="pointer-events-none absolute inset-0 z-[15] grid place-items-center">
          <span className="grid size-16 place-items-center rounded-full bg-black/30 backdrop-blur-md">
            <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" size={22} />
            <span className="sr-only">Loading the music</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}

function IconButton({ label, onClick, children, wide, autoFocus }: { label: string; onClick: () => void; children: ReactNode; wide?: boolean; autoFocus?: boolean }) {
  return (
    <button
      aria-label={label}
      data-autofocus={autoFocus ? "" : undefined}
      className={`flex h-10 items-center justify-center gap-2 rounded-full bg-white/10 text-[13px]! font-medium! backdrop-blur-xl transition-[background-color,transform] duration-200 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white active:scale-95 ${wide ? "px-4" : "w-10"}`}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}
