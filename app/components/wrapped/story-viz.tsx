"use client";

import { motion, useReducedMotion } from "motion/react";
import { MONTHS } from "@/lib/wrapped";
import { PERSONA_ICON, WEEKDAY_LETTERS, crowd, feeDots, galaxy, gridColumns, monthBars } from "@/lib/wrapped-viz";
import type { WrappedFees, WrappedPersona, WrappedStats } from "@/types/wrapped";
import { EASE } from "./story-parts";

// The data art on story scenes, drawn from the same geometry as the share images
// (lib/wrapped-viz) so a scene and its saved card show the same picture.

/** Square art that fits above the words on a phone and beside them on wide screens. */
const SQUARE = "aspect-square w-[min(78vw,36svh,460px)] max-md:[@media(max-height:700px)]:w-[22svh] md:w-[min(34vw,60svh,520px)]";

/** One dot per trade, buys gold and sells white, appearing from the middle out. */
export function Galaxy({ stats, seed, legend = true }: { stats: Pick<WrappedStats, "trades" | "buys" | "sells">; seed: string; legend?: boolean }) {
  const reduce = useReducedMotion();
  const { dots, perDot } = galaxy(stats, seed);
  return (
    <figure className="flex flex-col items-center">
      <svg aria-hidden className={`${SQUARE} overflow-visible`} viewBox="-1 -1 2 2">
        {dots.map((dot, index) => (
          <motion.circle
            animate={{ opacity: dot.buy ? 0.95 : 0.6, scale: 1 }}
            cx={dot.x}
            cy={dot.y}
            fill={dot.buy ? "#fdd793" : "#fff"}
            initial={reduce ? false : { opacity: 0, scale: 0 }}
            key={index}
            r={Math.max(0.008, dot.r)}
            style={{ transformBox: "fill-box", transformOrigin: "center" }}
            transition={{ delay: 0.2 + (index / dots.length) * 1.4, duration: 0.5, ease: EASE }}
          />
        ))}
      </svg>
      {legend ? <figcaption className="mt-4 flex gap-5 text-[13px] text-white/65">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-[#fdd793]" />
          {stats.buys.toLocaleString("en-US")} buys
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-white/70" />
          {stats.sells.toLocaleString("en-US")} sells
        </span>
        {perDot > 1 ? <span className="text-white/45">1 dot = {perDot} trades</span> : null}
      </figcaption> : null}
    </figure>
  );
}

/** Twelve months from the real counts, the busiest lit with its number. */
export function MonthBars({ stats }: { stats: Pick<WrappedStats, "monthly" | "busiestMonth"> }) {
  const reduce = useReducedMotion();
  const bars = monthBars(stats);
  return (
    <div aria-hidden className="flex h-[clamp(150px,26svh,300px)] w-[min(86vw,480px)] items-end gap-[clamp(4px,.7vw,9px)]">
      {bars.map((bar, index) => (
        <div className="flex h-full flex-1 flex-col items-center justify-end gap-2" key={MONTHS[index]}>
          {bar.lit && bar.count != null ? <span className="text-[13px] font-semibold tabular-nums text-[#fdd793]">{bar.count}</span> : null}
          <motion.span
            animate={{ height: `${Math.max(3, bar.height * 100)}%` }}
            className={`w-full rounded-full ${bar.lit ? "bg-[linear-gradient(180deg,#fff6e2,#fdd793)] shadow-[0_0_40px_rgb(253_215_147/.6)]" : "bg-white/18"}`}
            initial={reduce ? false : { height: "0%" }}
            transition={{ delay: bar.lit ? 0.7 : 0.15 + index * 0.035, duration: bar.lit ? 1.1 : 0.6, ease: EASE }}
          />
          <span className={`text-[11px] font-medium ${bar.lit ? "text-[#fdd793]" : "text-white/40"}`}>{MONTHS[index][0]}</span>
        </div>
      ))}
    </div>
  );
}

/** Bars for each day of the week, the weekend lit. */
export function WeekBars({ weekly }: { weekly: number[] }) {
  const reduce = useReducedMotion();
  const max = Math.max(1, ...weekly);
  return (
    <div aria-hidden className="flex h-[clamp(150px,26svh,300px)] w-[min(78vw,400px)] items-end gap-[clamp(8px,1.4vw,16px)]">
      {weekly.map((count, index) => {
        const lit = index >= 5;
        return (
          <div className="flex h-full flex-1 flex-col items-center justify-end gap-2" key={index}>
            {lit ? <span className="text-[13px] font-semibold tabular-nums text-[#9fe7de]">{count}</span> : null}
            <motion.span
              animate={{ height: `${Math.max(4, (count / max) * 100)}%` }}
              className={`w-full rounded-full ${lit ? "bg-[linear-gradient(180deg,#e8fffb,#9fe7de)] shadow-[0_0_40px_rgb(159_231_222/.55)]" : "bg-white/18"}`}
              initial={reduce ? false : { height: "0%" }}
              transition={{ delay: lit ? 0.7 : 0.15 + index * 0.05, duration: lit ? 1.1 : 0.6, ease: EASE }}
            />
            <span className={`text-[11px] font-medium ${lit ? "text-[#9fe7de]" : "text-white/40"}`}>{WEEKDAY_LETTERS[index]}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A 24-hour dial: a bar per hour, the hours after midnight lit. */
export function Dial({ hourly }: { hourly: number[] }) {
  const reduce = useReducedMotion();
  const max = Math.max(1, ...hourly);
  const at = (hour: number, r: number) => {
    const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
  };
  return (
    <div aria-hidden className={`relative ${SQUARE}`}>
      <svg className="size-full overflow-visible" viewBox="-1.15 -1.15 2.3 2.3">
        <circle className="stroke-white/12" fill="none" r={1} strokeWidth={0.008} />
        <motion.path
          animate={{ pathLength: 1 }}
          className="stroke-[#9fe7de]"
          d={`M 0 -1 A 1 1 0 0 1 1 0`}
          fill="none"
          initial={reduce ? false : { pathLength: 0 }}
          strokeLinecap="round"
          strokeWidth={0.028}
          transition={{ delay: 0.4, duration: 1.2, ease: EASE }}
        />
        {hourly.map((count, hour) => {
          const outer = at(hour + 0.5, 0.89);
          const inner = at(hour + 0.5, 0.89 - 0.05 - (count / max) * 0.58);
          return (
            <motion.line
              animate={{ opacity: 1 }}
              className={hour < 6 ? "stroke-[#9fe7de]" : "stroke-white/30"}
              initial={reduce ? false : { opacity: 0 }}
              key={hour}
              strokeLinecap="round"
              strokeWidth={0.065}
              transition={{ delay: 0.2 + hour * 0.04, duration: 0.4 }}
              x1={outer.x}
              x2={inner.x}
              y1={outer.y}
              y2={inner.y}
            />
          );
        })}
      </svg>
      {[0, 6, 12, 18].map((hour) => {
        const spot = at(hour, 1.08);
        return (
          <span className="absolute -translate-x-1/2 -translate-y-1/2 text-[12px] font-medium tabular-nums text-white/50" key={hour} style={{ left: `${50 + (spot.x / 2.3) * 100}%`, top: `${50 + (spot.y / 2.3) * 100}%` }}>
            {String(hour).padStart(2, "0")}
          </span>
        );
      })}
      <span className="absolute inset-0 grid place-items-center text-[clamp(1.2rem,2.4vw,1.8rem)] font-semibold tabular-nums text-[#9fe7de]">00–06</span>
    </div>
  );
}

/** One dot per transaction paid for, the failed ones rose. */
export function FeeGrid({ fees }: { fees: WrappedFees }) {
  const reduce = useReducedMotion();
  const { dots, perDot } = feeDots(fees);
  const columns = gridColumns(dots.length);
  return (
    <figure className="flex flex-col items-center">
      <div aria-hidden className="grid w-[min(80vw,34svh,420px)] gap-[clamp(2px,.5vw,6px)] md:w-[min(32vw,56svh,460px)]" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {dots.map((dot, index) => (
          <motion.span
            animate={{ opacity: 1, scale: 1 }}
            className={`aspect-square rounded-full ${dot.failed ? "bg-[#f4bfae]" : "bg-[#9fe7de]/85"}`}
            initial={reduce ? false : { opacity: 0, scale: 0 }}
            key={index}
            transition={{ delay: 0.2 + (index / dots.length) * 1.2, duration: 0.35, ease: EASE }}
          />
        ))}
      </div>
      <figcaption className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1 text-[13px] text-white/65">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-[#9fe7de]" />
          went through
        </span>
        {fees.failed ? (
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#f4bfae]" />
            failed
          </span>
        ) : null}
        {perDot > 1 ? <span className="text-white/45">1 dot = {perDot} transactions</span> : null}
      </figcaption>
    </figure>
  );
}

/** A crowd of 100 with the top X% lit and this wallet ringed. */
export function Crowd({ pct }: { pct: number }) {
  const reduce = useReducedMotion();
  const people = crowd(pct);
  return (
    <figure className="flex flex-col items-center">
      <div aria-hidden className="grid w-[min(76vw,34svh,400px)] grid-cols-10 gap-[clamp(5px,1vw,10px)] md:w-[min(30vw,56svh,440px)]">
        {people.map((person, index) => (
          <motion.span
            animate={{ opacity: 1, scale: 1 }}
            className={`aspect-square rounded-full ${person.lit ? "bg-[#c7bde7]" : "bg-white/14"} ${person.me ? "shadow-[0_0_0_3px_rgb(255_255_255/.92),0_0_30px_#c7bde7]" : ""}`}
            initial={reduce ? false : { opacity: 0, scale: 0.4 }}
            key={index}
            transition={{ delay: person.lit ? 0.9 + index * 0.03 : 0.1 + index * 0.006, duration: 0.4, ease: EASE }}
          />
        ))}
      </div>
      <figcaption className="mt-4 text-[13px] text-white/65">You, among 100 traders</figcaption>
    </figure>
  );
}

/** The persona's emblem, large and glowing. */
export function PersonaEmblem({ persona }: { persona: WrappedPersona }) {
  const reduce = useReducedMotion();
  const Icon = PERSONA_ICON[persona];
  return (
    <div aria-hidden className="relative grid place-items-center">
      <span className="absolute size-[150%] rounded-full bg-[radial-gradient(closest-side,rgb(199_189_231/.45),transparent)] blur-2xl" />
      <motion.div animate={{ opacity: 1, scale: 1 }} initial={reduce ? false : { opacity: 0, scale: 0.7 }} transition={{ delay: 0.2, duration: 1.2, ease: EASE }}>
        <Icon className="size-[min(46vw,24svh,260px)] text-[#c7bde7] md:size-[min(24vw,40svh,300px)]" strokeWidth={0.9} />
      </motion.div>
    </div>
  );
}
