"use client";

import { motion, useReducedMotion } from "motion/react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/components/ui/utils";
import { logoOf, SOL_LOGO } from "@/lib/wrapped";
import type { WrappedStock } from "@/types/wrapped";

export const EASE = [0.22, 1, 0.36, 1] as const;

/** Headline words rise out of a mask, one after another. */
export function Kinetic({ text, className, delay = 0, as: Tag = "h2" }: { text: string; className?: string; delay?: number; as?: "h2" | "p" | "span" }) {
  const reduce = useReducedMotion();
  const words = text.split(" ");
  return (
    <Tag aria-label={text} className={className}>
      {words.map((word, index) => (
        <span aria-hidden className="inline-block overflow-hidden pb-[.08em] align-bottom" key={`${word}-${index}`}>
          <motion.span
            animate={{ y: "0%" }}
            className="inline-block whitespace-pre"
            initial={reduce ? false : { y: "110%" }}
            transition={{ delay: delay + index * 0.05, duration: 0.9, ease: EASE }}
          >
            {word}
            {index < words.length - 1 ? " " : ""}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

export function FadeUp({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      className={className}
      initial={reduce ? false : { opacity: 0, y: 16 }}
      transition={{ delay, duration: 0.9, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/**
 * A number on rolling drums, like a slot machine: each digit spins down into place, the
 * last digit last. Commas stay still.
 */
export function Odometer({ value, className, delay = 0 }: { value: number; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  const text = value.toLocaleString("en-US");
  const digits = [...text];
  let digitIndex = 0;
  return (
    <span aria-label={text} className={cn("inline-flex tabular-nums", className)} role="img">
      {digits.map((char, index) => {
        if (!/\d/.test(char))
          return (
            <span aria-hidden key={index}>
              {char}
            </span>
          );
        const position = digitIndex++;
        return <Drum delay={delay + position * 0.08} duration={1.5 + position * 0.18} key={index} reduce={!!reduce} target={Number(char)} />;
      })}
    </span>
  );
}

/**
 * One digit's drum. It spins with the Web Animations API on transform, which the browser
 * runs off the main thread, so it stays smooth while the scene's other art draws in.
 */
function Drum({ target, delay, duration, reduce }: { target: number; delay: number; duration: number; reduce: boolean }) {
  const strip = useRef<HTMLSpanElement>(null);
  // Two full turns plus the target, so every drum visibly spins.
  const spins = 20 + target;
  // Before paint, so the drum never flashes its final digit first.
  useLayoutEffect(() => {
    const element = strip.current;
    if (!element || reduce || !element.animate) return;
    const animation = element.animate([{ transform: "translateY(0)" }, { transform: `translateY(-${spins}em)` }], {
      delay: delay * 1000,
      duration: duration * 1000,
      easing: "cubic-bezier(.12,.9,.18,1)",
      fill: "backwards",
    });
    return () => animation.cancel();
  }, [spins, delay, duration, reduce]);
  return (
    <span aria-hidden className="relative inline-block h-[1em] overflow-hidden leading-none">
      {/* The resting place is the end of the spin; the animation plays from the top to it. */}
      <span className="flex flex-col will-change-transform" ref={strip} style={{ transform: `translateY(-${spins}em)` }}>
        {Array.from({ length: spins + 1 }, (_, n) => (
          <span className="h-[1em] leading-none" key={n}>
            {n % 10}
          </span>
        ))}
      </span>
    </span>
  );
}

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ#%&$*+";

/** Letters cycle through random glyphs and lock in left to right. */
export function Decode({ text, className, delay = 0, duration = 1.1 }: { text: string; className?: string; delay?: number; duration?: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? text : text.replace(/\S/g, " "));
  useEffect(() => {
    if (reduce) return;
    let frame = 0;
    let last = 0;
    const startAt = performance.now() + delay * 1000;
    const tick = (now: number) => {
      const t = (now - startAt) / (duration * 1000);
      if (t < 0) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const locked = Math.floor(Math.min(1, t) * text.length);
      // New glyphs about 20 times a second: a scramble reads the same, at a third of the renders.
      if (t < 1 && now - last < 50) {
        frame = requestAnimationFrame(tick);
        return;
      }
      last = now;
      setShown(
        [...text]
          .map((char, index) => (index < locked || char === " " ? char : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]))
          .join(""),
      );
      if (t < 1) frame = requestAnimationFrame(tick);
      else setShown(text);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, delay, duration, reduce]);
  // Each letter keeps the width of its final letter, and the scrambled glyph is drawn over
  // it, so the line never reflows while it decodes. Words stay together for wrapping.
  const words = text.split(" ");
  const starts = words.map((_, index) => words.slice(0, index).reduce((sum, word) => sum + word.length + 1, 0));
  return (
    <span aria-label={text} className={className}>
      {words.map((word, wordIndex) => {
        const start = starts[wordIndex];
        return (
          <Fragment key={wordIndex}>
            <span aria-hidden className="inline-block whitespace-nowrap">
              {[...word].map((char, charIndex) => {
                const glyph = shown[start + charIndex] ?? char;
                const settled = glyph === char;
                return (
                  <span className="relative inline-block" key={charIndex}>
                    <span className={settled ? "" : "invisible"}>{char}</span>
                    {settled ? null : <span className="absolute inset-0 flex justify-center opacity-70">{glyph}</span>}
                  </span>
                );
              })}
            </span>
            {wordIndex < words.length - 1 ? " " : null}
          </Fragment>
        );
      })}
    </span>
  );
}

export function Kicker({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("font-mono text-[11px] font-medium uppercase tracking-[.22em]", className)}>{children}</p>;
}

/**
 * Where the browser loads a logo from. Remote ones come from token metadata anyone can set,
 * so they go through Oren's logo route: the logo's host never sees who's watching.
 */
export function logoSrc(logo: string) {
  return logo.startsWith("/") ? logo : `/wrapped/logo?u=${encodeURIComponent(logo)}`;
}

export function StockLogo({ stock, size = 44, className }: { stock: Pick<WrappedStock, "logo" | "name" | "ticker"> & { assetId?: string }; size?: number; className?: string }) {
  // A logo the route can't serve (an SVG, a dead host) falls back to the letter.
  const [failed, setFailed] = useState<string | null>(null);
  const logo = logoOf(stock);
  if (logo && failed !== logo)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- Logos come from the token catalog's hosts.
      <img alt="" className={cn("shrink-0 rounded-full bg-white object-contain", className)} decoding="async" height={size} onError={() => setFailed(logo)} src={logoSrc(logo)} style={{ width: size, height: size, padding: logo === SOL_LOGO ? 0 : size * 0.14 }} width={size} />
    );
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-[#f4f1fd] font-semibold text-[#5d4b89]", className)} style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {(stock.ticker.trim()[0] ?? stock.name[0] ?? "?").toUpperCase()}
    </span>
  );
}
