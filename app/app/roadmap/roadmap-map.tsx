"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Lock, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { OrenLogo } from "@/components/brand/oren-logo";
import { cn } from "@/components/ui";
import { LEVELS, STAGES, type Level, type Stage } from "./roadmap-data";

/** Each stage starts on the center line and swings out, like a level map. */
const SWING = [0, 0.6, 0.95, 0.6, 0, -0.6, -0.95, -0.6];
const TOP = 56;
const BANNER = 172;
const STEP = 124;
const BOTTOM = 120;

type Placed = { level: Level; x: number; y: number };
type Banner = { stage: (typeof STAGES)[number]; y: number };

function layout() {
  const nodes: Placed[] = [];
  const banners: Banner[] = [];
  let y = TOP;
  for (const stage of STAGES) {
    banners.push({ stage, y });
    // The current level carries a bubble above it, so give it more room under its banner.
    y += BANNER + (stage.id === "now" ? 34 : 0);
    LEVELS.filter((level) => level.stage === stage.id).forEach((level, index) => {
      nodes.push({ level, x: SWING[index % SWING.length], y });
      y += STEP;
    });
  }
  return { nodes, banners, height: y - STEP + BOTTOM };
}

const MAP = layout();
const CURRENT = MAP.nodes.findIndex((node) => node.level.stage === "now");

/** A smooth trail through the node centers. x is in swing units (-1..1), y in px. */
function trail(points: Placed[]) {
  return points.map((point, index) => {
    if (index === 0) return `M${point.x} ${point.y}`;
    const previous = points[index - 1];
    const middle = (point.y - previous.y) / 2;
    return `C${previous.x} ${previous.y + middle} ${point.x} ${point.y - middle} ${point.x} ${point.y}`;
  }).join(" ");
}

const NODE_STYLES: Record<Stage, string> = {
  shipped: "size-[68px] bg-brand text-white shadow-[0_6px_0_#4f4175,0_14px_24px_-12px_rgb(70_50_90/.6)] hover:brightness-110 active:translate-y-[4px] active:shadow-[0_2px_0_#4f4175]",
  now: "size-[84px] bg-white text-brand-text shadow-[0_0_0_7px_var(--brand-soft),0_7px_0_7px_#d9d1ee,0_18px_30px_-12px_rgb(70_50_90/.55)] active:translate-y-[4px]",
  next: "size-[68px] bg-[#f3f0ea] text-[#a49c8f] shadow-[0_6px_0_#ddd6ca,0_14px_24px_-14px_rgb(70_50_90/.35)] hover:bg-white active:translate-y-[4px] active:shadow-[0_2px_0_#ddd6ca]",
  later: "size-[68px] bg-[#f3f0ea] text-[#a49c8f] shadow-[0_6px_0_#ddd6ca,0_14px_24px_-14px_rgb(70_50_90/.35)] hover:bg-white active:translate-y-[4px] active:shadow-[0_2px_0_#ddd6ca]",
};

const BANNER_STYLES: Record<Stage, string> = {
  shipped: "bg-brand text-white [&_p]:text-white/80",
  now: "bg-valley-ink text-white [&_p]:text-white/70",
  next: "bg-white/85 text-valley-ink backdrop-blur-md [&_p]:text-valley-muted",
  later: "bg-white/85 text-valley-ink backdrop-blur-md [&_p]:text-valley-muted",
};

function LevelCard({ node, onClose, id, mapRef }: { node: Placed; onClose: () => void; id: string; mapRef: React.RefObject<HTMLDivElement | null> }) {
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; arrow: number } | null>(null);
  const { level } = node;

  // Keep the card inside the map and point its arrow at the level.
  useLayoutEffect(() => {
    const measure = () => {
      const map = mapRef.current;
      const button = map?.querySelector<HTMLElement>(`[data-level="${level.id}"]`);
      if (!map || !button) return;
      const box = button.getBoundingClientRect();
      const center = box.left + box.width / 2 - map.getBoundingClientRect().left;
      const width = card.current?.offsetWidth ?? 300;
      const left = Math.min(Math.max(center - width / 2, 12), map.clientWidth - width - 12);
      setPlace({ left, arrow: center - left });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [level.id, mapRef]);

  const locked = level.stage === "next" || level.stage === "later";
  return <div
    aria-labelledby={`${id}-title`}
    className={cn("roadmap-card absolute z-20 w-[300px] max-w-[calc(100%-24px)] rounded-[20px] bg-white p-[18px] shadow-[0_0_0_1px_rgb(40_30_60/.08),0_24px_50px_-20px_rgb(40_30_60/.45)]", place ? "visible" : "invisible")}
    id={id}
    ref={card}
    role="region"
    style={{ left: place?.left ?? 0, top: node.y + (level.stage === "now" ? 96 : 86) }}
  >
    <span aria-hidden className="absolute -top-[7px] size-[14px] rotate-45 rounded-[3px] bg-white shadow-[-1px_-1px_0_rgb(40_30_60/.06)]" style={{ left: (place?.arrow ?? 150) - 7 }} />
    <div className="flex items-start justify-between gap-[12px]">
      <span className={cn("inline-flex items-center gap-[5px] rounded-full px-[9px] py-[3px] text-[11.5px] font-medium",
        level.stage === "shipped" ? "bg-brand-soft text-brand-text" : level.stage === "now" ? "bg-valley-ink text-white" : "bg-[#f3f0ea] text-valley-muted")}>
        {level.stage === "shipped" ? <Check aria-hidden size={12} strokeWidth={2.6} /> : locked ? <Lock aria-hidden size={11} strokeWidth={2.2} /> : <span aria-hidden className="size-[6px] rounded-full bg-[#b5a8dc]" />}
        {level.status}
      </span>
      <button aria-label="Close" className="-m-[6px] grid size-[30px] place-items-center rounded-full text-[#a49c8f] hover:bg-[#f3f0ea] hover:text-valley-ink focus-visible:outline-2 focus-visible:outline-(--focus)" onClick={onClose} type="button"><X aria-hidden size={15} /></button>
    </div>
    <h3 className="mt-[10px] text-[17px] font-medium tracking-[-.02em] text-valley-ink" id={`${id}-title`}>{level.title}</h3>
    <p className="mt-[6px] text-pretty text-[13.5px] leading-[1.6] text-valley-muted">{level.description}</p>
    {level.details?.length ? <ul className="mt-[10px] grid gap-[6px]">
      {level.details.map((detail) => <li className="flex gap-[8px] text-[13px] leading-[1.55] text-[#4a443b]" key={detail}><span aria-hidden className="mt-[8px] size-[4px] shrink-0 rounded-full bg-[#b5a8dc]" />{detail}</li>)}
    </ul> : null}
    {level.link ? (level.stage === "now"
      ? <Link className="mt-[14px] inline-flex h-[38px] items-center gap-[6px] rounded-full bg-valley-ink px-[15px] text-[13.5px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus)" href={level.link.href}>{level.link.label}<ArrowRight aria-hidden size={14} /></Link>
      : <Link className="mt-[12px] inline-flex min-h-[32px] items-center gap-[5px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline" href={level.link.href}>{level.link.label}<ArrowRight aria-hidden size={14} /></Link>) : null}
  </div>;
}

/** The roadmap as a level map: shipped levels are done, the current one glows, the rest are locked. */
export function RoadmapMap() {
  const id = useId();
  const mapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const openNode = MAP.nodes.find((node) => node.level.id === open);

  const close = useCallback(() => {
    if (!open) return;
    setOpen(null);
    mapRef.current?.querySelector<HTMLElement>(`[data-level="${open}"]`)?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest(".roadmap-card") && !target.closest("[data-level]")) setOpen(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, close]);

  // Levels pop in as the map scrolls into view.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const items = map.querySelectorAll<HTMLElement>("[data-pop]");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      items.forEach((item) => { item.dataset.pop = "in"; });
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) {
        (entry.target as HTMLElement).dataset.pop = "in";
        observer.unobserve(entry.target);
      }
    }, { rootMargin: "0px 0px -8% 0px" });
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, []);

  const done = MAP.nodes.slice(0, CURRENT + 1);
  const current = MAP.nodes[CURRENT];

  return <div className="roadmap-map relative isolate overflow-hidden rounded-[28px] bg-[#f4f1e8] [--amp:150px] at-most-767:rounded-[22px] at-most-767:[--amp:24vw]" ref={mapRef} style={{ height: MAP.height }}>
    <Image alt="" aria-hidden className="pointer-events-none -z-2 object-cover object-top" fill sizes="(max-width: 767px) 100vw, 1184px" src="/landing/roadmap-valley.webp" />
    <span aria-hidden className="roadmap-veil pointer-events-none absolute inset-0 -z-1" />

    <svg aria-hidden className="pointer-events-none absolute top-0 left-[calc(50%-var(--amp))] w-[calc(2*var(--amp))] overflow-visible" height={MAP.height} preserveAspectRatio="none" viewBox={`-1 0 2 ${MAP.height}`}>
      <path d={trail(MAP.nodes)} fill="none" stroke="rgb(255 255 255 / .9)" strokeDasharray="0 15" strokeLinecap="round" strokeWidth="9" vectorEffect="non-scaling-stroke" />
      <path className="roadmap-trail-done" d={trail(done)} fill="none" stroke="var(--brand)" strokeLinecap="round" strokeWidth="7" vectorEffect="non-scaling-stroke" />
    </svg>

    {MAP.banners.map(({ stage, y }) => <div className={cn("absolute left-1/2 z-10 flex w-[min(440px,calc(100%-32px))] -translate-x-1/2 items-center justify-between gap-[14px] rounded-[20px] px-[20px] py-[14px] shadow-[0_16px_34px_-22px_rgb(40_30_60/.6)]", BANNER_STYLES[stage.id])} data-pop="" key={stage.id} style={{ top: y }}>
      <div>
        <h2 className="text-[17px] font-medium tracking-[-.02em]">{stage.title}</h2>
        <p className="mt-[2px] text-[12.5px] leading-[1.45]">{stage.note}</p>
      </div>
      <span className="shrink-0 font-mono text-[10.5px] tracking-[.06em] opacity-70">{LEVELS.filter((level) => level.stage === stage.id).length} {LEVELS.filter((level) => level.stage === stage.id).length === 1 ? "level" : "levels"}</span>
    </div>)}

    <ol aria-label="Roadmap levels" className="contents">
      {MAP.nodes.map((node) => {
        const { level } = node;
        const Icon = level.icon;
        const expanded = open === level.id;
        const isNow = level.stage === "now";
        return <li className="absolute z-10 -translate-x-1/2 -translate-y-1/2" data-pop="" key={level.id} style={{ left: `calc(50% + var(--amp) * ${node.x})`, top: node.y }}>
          {isNow ? <span aria-hidden className="roadmap-bob absolute bottom-[calc(100%+16px)] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-[12px] bg-white px-[11px] py-[6px] text-[12px] font-medium text-brand-text shadow-[0_10px_24px_-12px_rgb(40_30_60/.5)] after:absolute after:-bottom-[5px] after:left-1/2 after:size-[10px] after:-translate-x-1/2 after:rotate-45 after:bg-white">We are here</span> : null}
          <button
            aria-controls={expanded ? `${id}-card` : undefined}
            aria-expanded={expanded}
            aria-label={`${level.title}, ${level.status}`}
            className={cn("roadmap-node relative grid place-items-center rounded-full transition-[transform,box-shadow,filter,background-color] duration-150 focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-(--focus)", NODE_STYLES[level.stage], isNow && "roadmap-now")}
            data-level={level.id}
            onClick={() => setOpen(expanded ? null : level.id)}
            type="button"
          >
            <Icon aria-hidden size={isNow ? 32 : 26} strokeWidth={isNow ? 1.9 : 2} />
            {level.stage === "shipped" ? <span aria-hidden className="absolute -right-[2px] -bottom-[2px] grid size-[22px] place-items-center rounded-full bg-white text-brand-text shadow-[0_2px_6px_rgb(40_30_60/.25)]"><Check size={13} strokeWidth={3} /></span> : null}
            {level.stage === "next" || level.stage === "later" ? <span aria-hidden className="absolute -right-[2px] -bottom-[2px] grid size-[22px] place-items-center rounded-full bg-white text-[#a49c8f] shadow-[0_2px_6px_rgb(40_30_60/.2)]"><Lock size={11} strokeWidth={2.4} /></span> : null}
          </button>
          <span className={cn("pointer-events-none absolute left-1/2 top-[calc(100%+14px)] -translate-x-1/2 whitespace-nowrap rounded-full px-[10px] py-[3px] text-[12.5px] font-medium backdrop-blur-sm",
            level.stage === "shipped" || isNow ? "bg-white/85 text-valley-ink" : "bg-white/70 text-valley-muted")}>{level.title}</span>
        </li>;
      })}
    </ol>

    {current ? <div aria-hidden className="roadmap-mascot absolute z-10 -translate-x-1/2 -translate-y-1/2" style={{ left: `calc(50% + var(--amp) * ${current.x} ${current.x > 0 ? "-" : "+"} 96px)`, top: current.y + 4 }}>
      <OrenLogo className="size-[56px]!" interactive size={56} />
    </div> : null}

    {openNode ? <LevelCard id={`${id}-card`} key={openNode.level.id} mapRef={mapRef} node={openNode} onClose={close} /> : null}
  </div>;
}
