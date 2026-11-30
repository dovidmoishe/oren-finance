"use client";

import Image from "next/image";
import { useReducedMotion } from "motion/react";
import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/components/ui/utils";
import { cardNumber, cardRarity, displayName, RARITY_FOIL, type Rarity } from "@/lib/x-card";
import type { XCard, XCardPick } from "@/types/x-card";
import { XLogo } from "./x-logo";

export type TradingCardData = Pick<XCard, "id" | "number" | "username" | "name" | "avatarUrl" | "label" | "picks"> & { source?: XCard["source"] };

const INK = "#15110d";

function foilStyle(rarity: Rarity): CSSProperties {
  const foil = RARITY_FOIL[rarity];
  return { backgroundImage: `linear-gradient(135deg, ${foil.from} 0%, ${foil.via} 45%, ${foil.to} 100%)` };
}

/**
 * Follows the pointer: tilts the card and moves the foil sheen and glare. Touch and
 * reduced motion keep the card flat with a slow sheen instead.
 */
function TiltFrame({ children, className, rarity }: { children: ReactNode; className?: string; rarity: Rarity }) {
  const frame = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const set = (values: Record<string, string>) => {
    for (const [key, value] of Object.entries(values)) frame.current?.style.setProperty(key, value);
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || reduceMotion || !frame.current) return;
    const box = frame.current.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    set({ "--rx": `${(0.5 - y) * 14}deg`, "--ry": `${(x - 0.5) * 18}deg`, "--gx": `${x * 100}%`, "--gy": `${y * 100}%`, "--lit": "1" });
  };
  const onLeave = () => set({ "--rx": "0deg", "--ry": "0deg", "--lit": "0" });
  return (
    <div className={cn("[perspective:1400px]", className)} onPointerLeave={onLeave} onPointerMove={onMove}>
      <div
        className="group/tilt relative w-full rounded-[30px] p-[9px] shadow-[0_2px_0_rgb(255_255_255/.35)_inset,0_40px_80px_-34px_rgb(30_20_50/.75),0_14px_30px_-18px_rgb(30_20_50/.5)] transition-transform duration-300 ease-out [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))] [transform-style:preserve-3d] motion-reduce:transition-none"
        ref={frame}
        style={foilStyle(rarity)}
      >
        {/* Foil sheen on the frame (the card face sits on top): drifts on its own, follows the pointer when there is one. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[30px] bg-[linear-gradient(115deg,transparent_22%,rgb(253_215_147/.55)_36%,rgb(244_191_174/.5)_44%,rgb(175_167_202/.6)_52%,rgb(233_228_251/.45)_58%,transparent_72%)] bg-[length:260%_260%] opacity-[calc(.45+var(--lit,0)*.45)] mix-blend-color-dodge transition-opacity duration-300 [background-position:var(--gx,50%)_var(--gy,40%)] animate-[card-sheen_7s_ease-in-out_infinite] group-hover/tilt:animate-none motion-reduce:animate-none"
        />
        {children}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[30px] bg-[radial-gradient(circle_at_var(--gx,50%)_var(--gy,0%),rgb(255_255_255/.18),transparent_45%)] opacity-[var(--lit,0)] mix-blend-overlay transition-opacity duration-300"
        />
      </div>
    </div>
  );
}

/** The collectible card: the person's X picture as the art, rarity, number and their top stocks. */
export function TradingCard({ card, className, rarity: forcedRarity }: { card: TradingCardData; className?: string; rarity?: Rarity }) {
  const rarity = forcedRarity ?? cardRarity(card.id);
  const foil = RARITY_FOIL[rarity];
  const name = displayName(card);
  return (
    <TiltFrame className={cn("w-full max-w-[380px]", className)} rarity={rarity}>
      <article
        aria-label={`${name}'s ${rarity} card. Timeline in stocks: ${card.picks.map((pick) => pick.ticker).join(", ")}`}
        className="relative flex flex-col overflow-hidden rounded-[22px] px-[12px] pb-[11px] pt-[10px] text-white"
        style={{ backgroundColor: INK }}
      >
        <header className="flex h-[22px] items-center justify-between">
          <span className="flex items-center gap-[6px] text-[11px] font-semibold tracking-[.18em]">
            <Image alt="" height={16} src="/oren-mark.svg" unoptimized width={16} />
            OREN
          </span>
          <span className="font-mono text-[11px] tracking-[.06em] text-[#a59d91]">{cardNumber(card.number)}</span>
        </header>

        <div className="relative mt-[8px] aspect-[4/3] overflow-hidden rounded-[16px] bg-[#2a221a]">
          <Image alt="" aria-hidden className="object-cover" fill sizes="380px" src="/card/meadow.jpg" />
          {card.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- X profile pictures come from pbs.twimg.com at their own size.
            <img alt="" className="absolute inset-0 size-full object-cover object-[center_35%]" decoding="async" src={card.avatarUrl} />
          ) : (
            <span className="absolute inset-0 grid place-items-center">
              <Image alt="" className="drop-shadow-[0_18px_30px_rgb(40_25_60/.45)]" height={120} src="/oren-mark.svg" unoptimized width={120} />
            </span>
          )}
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-[38%] bg-linear-to-t from-[#15110d]/55 to-transparent" />
          <span className="absolute left-1/2 top-0 -translate-x-1/2 rounded-b-[12px] px-[16px] pb-[5px] pt-[3px] text-[11.5px] font-semibold tracking-[.02em]" style={{ ...foilStyle(rarity), color: foil.ink }}>
            {rarity}
          </span>
          <span className="absolute right-0 top-[38px] grid size-[30px] place-items-center rounded-l-[10px]" style={{ backgroundColor: INK }}>
            <XLogo className="size-[12px]" />
          </span>
          <span className="absolute bottom-0 left-1/2 max-w-[78%] -translate-x-1/2 truncate rounded-t-[14px] px-[16px] pb-[3px] pt-[6px] text-[13px] font-semibold" style={{ backgroundColor: INK }}>
            @{card.username}
          </span>
        </div>

        <div className="mt-[11px] px-[2px]">
          <p className="truncate text-[22px] font-semibold leading-[1.15] tracking-[-.03em]">{name}</p>
          {card.label ? (
            <p className="mt-[3px] flex items-center gap-[6px] text-[12.5px] text-[#c9c1b5]">
              <span aria-hidden className="size-[6px] shrink-0 rounded-full" style={foilStyle(rarity)} />
              <span className="truncate">{card.label}</span>
            </p>
          ) : null}
        </div>

        <div className="mt-[10px] rounded-[16px] bg-[#221c16] px-[10px] pb-[8px] pt-[8px]">
          <p className="flex justify-between px-[2px] text-[9.5px] font-medium uppercase tracking-[.14em] text-[#8f877b]">
            <span>{card.source === "interests" ? "Interests in stocks" : "Timeline in stocks"}</span>
            {card.source === "interests" ? null : <span>Posts</span>}
          </p>
          <ol className="mt-[6px] grid gap-[5px]">
            {card.picks.map((pick) => (
              <StatRow key={pick.ticker} pick={pick} />
            ))}
          </ol>
        </div>

        <p className="mt-[8px] text-center text-[9.5px] text-[#7d756a]">oren.finance/card · For fun, not a recommendation</p>
      </article>
    </TiltFrame>
  );
}

function StatRow({ pick }: { pick: XCardPick }) {
  return (
    <li className="flex items-center gap-[9px] rounded-[10px] px-[2px] py-[2px]">
      {pick.logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- Stock logos come from the token catalog's hosts.
        <img alt="" className="size-[26px] shrink-0 rounded-full bg-white object-contain p-[4px]" decoding="async" loading="lazy" src={pick.logo} />
      ) : (
        <span aria-hidden className="grid size-[26px] shrink-0 place-items-center rounded-full bg-[#f4f1fd] text-[12px] font-bold text-[#5d4b89]">
          {pick.name.trim().charAt(0).toUpperCase() || pick.ticker.charAt(0)}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold leading-[1.2] tracking-[-.01em]">
          {pick.ticker} <span className="font-normal text-[#a59d91]">{pick.name}</span>
        </span>
        {pick.theme ? <span className="block truncate text-[11px] leading-[1.3] text-[#a59d91]">{pick.theme}</span> : null}
      </span>
      {pick.posts > 0 ? <span className="font-money text-[18px] font-semibold tabular-nums leading-none">{pick.posts}</span> : null}
    </li>
  );
}

/** The card's back: shown while the card is being made, then it flips to the face. */
export function TradingCardBack({ className, busy = false }: { className?: string; busy?: boolean }) {
  return (
    <TiltFrame className={cn("w-full max-w-[380px]", className)} rarity="Rare">
      <div className="relative grid aspect-[362/514] place-items-center overflow-hidden rounded-[22px]" style={{ backgroundColor: INK }}>
        <Image alt="" aria-hidden className="object-cover opacity-35" fill sizes="380px" src="/card/meadow.jpg" />
        <span aria-hidden className="absolute inset-[14px] rounded-[14px] border border-white/15" />
        <span className="relative flex flex-col items-center gap-[14px]">
          <Image alt="" className={cn("drop-shadow-[0_20px_36px_rgb(40_25_60/.6)]", busy && "animate-pulse motion-reduce:animate-none")} height={96} src="/oren-mark.svg" unoptimized width={96} />
          <span className="text-[15px] font-semibold tracking-[.28em] text-white">OREN</span>
          <span className="text-[11px] uppercase tracking-[.18em] text-white/60">Timeline in stocks</span>
        </span>
      </div>
    </TiltFrame>
  );
}
