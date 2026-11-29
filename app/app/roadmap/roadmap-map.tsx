"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { OrenLogo } from "@/components/brand/oren-logo";
import { cn } from "@/components/ui";
import { LEVELS, STAGES, type Level, type Stage } from "./roadmap-data";

/** Each stage starts on the center line and swings out, like a level map. */
const SWING = [0, 0.6, 0.95, 0.6, 0, -0.6, -0.95, -0.6];
const TOP = 48;
const MARKER = 118;
const STEP = 112;
const BOTTOM = 96;

type Placed = { level: Level; x: number; y: number };
type Marker = { stage: (typeof STAGES)[number]; index: number; count: number; y: number };

function layout() {
  const nodes: Placed[] = [];
  const markers: Marker[] = [];
  let y = TOP;
  STAGES.forEach((stage, index) => {
    const levels = LEVELS.filter((level) => level.stage === stage.id);
    markers.push({ stage, index, count: levels.length, y });
    y += MARKER;
    levels.forEach((level, step) => {
      nodes.push({ level, x: SWING[step % SWING.length], y });
      y += STEP;
    });
  });
  return { nodes, markers, height: y - STEP + BOTTOM };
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

/** Labels sit on the open side of each level, away from the swing. */
const labelOnLeft = (node: Placed) => node.x > 0;

const NODE_STYLES: Record<Stage, string> = {
  shipped: "size-[56px] bg-white text-brand-text shadow-[0_0_0_1px_rgb(40_30_60/.08),0_10px_22px_-12px_rgb(40_30_60/.5)] hover:-translate-y-px hover:shadow-[0_0_0_1px_var(--brand-line),0_14px_26px_-12px_rgb(40_30_60/.5)]",
  now: "size-[64px] bg-valley-ink text-white shadow-[0_0_0_6px_rgb(255_255_255/.8),0_16px_32px_-12px_rgb(18_15_11/.6)] hover:-translate-y-px",
  next: "size-[56px] bg-white/55 text-[#8f877b] backdrop-blur-sm shadow-[inset_0_0_0_1.5px_rgb(255_255_255/.9),0_8px_18px_-14px_rgb(40_30_60/.4)] hover:-translate-y-px hover:bg-white/80",
  later: "size-[56px] bg-white/45 text-[#9d958a] backdrop-blur-sm shadow-[inset_0_0_0_1.5px_rgb(255_255_255/.85),0_8px_18px_-14px_rgb(40_30_60/.35)] hover:-translate-y-px hover:bg-white/75",
};

const STATUS_DOT: Record<Stage, string> = {
  shipped: "bg-brand",
  now: "bg-valley-ink",
  next: "bg-[#b9b1a5]",
  later: "bg-[#cbc4b9]",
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

  return <div
    aria-labelledby={`${id}-title`}
    className={cn("roadmap-card absolute z-20 w-[300px] max-w-[calc(100%-24px)] rounded-[18px] bg-white p-[18px] shadow-[0_0_0_1px_rgb(40_30_60/.08),0_24px_50px_-20px_rgb(40_30_60/.45)]", place ? "visible" : "invisible")}
    id={id}
    ref={card}
    role="region"
    style={{ left: place?.left ?? 0, top: node.y + (level.stage === "now" ? 50 : 44) }}
  >
    <span aria-hidden className="absolute -top-[6px] size-[12px] rotate-45 rounded-[2px] bg-white shadow-[-1px_-1px_0_rgb(40_30_60/.06)]" style={{ left: (place?.arrow ?? 150) - 6 }} />
    <div className="flex items-start justify-between gap-[12px]">
      <span className="inline-flex items-center gap-[6px] text-[12px] font-medium text-valley-muted">
        <span aria-hidden className={cn("size-[7px] rounded-full", STATUS_DOT[level.stage])} />
        {level.status}
      </span>
      <button aria-label="Close" className="-m-[6px] grid size-[30px] place-items-center rounded-full text-[#a49c8f] hover:bg-[#f3f0ea] hover:text-valley-ink focus-visible:outline-2 focus-visible:outline-(--focus)" onClick={onClose} type="button"><X aria-hidden size={15} /></button>
    </div>
    <h3 className="mt-[8px] text-[17px] font-medium tracking-[-.02em] text-valley-ink" id={`${id}-title`}>{level.title}</h3>
    <p className="mt-[6px] text-pretty text-[13.5px] leading-[1.6] text-valley-muted">{level.description}</p>
    {level.details?.length ? <ul className="mt-[12px] grid gap-[7px] border-t border-valley-line pt-[12px]">
      {level.details.map((detail) => <li className="flex gap-[9px] text-[13px] leading-[1.55] text-[#4a443b]" key={detail}><Check aria-hidden className="mt-[3px] shrink-0 text-brand-text" size={13} strokeWidth={2.4} />{detail}</li>)}
    </ul> : null}
    {level.link ? (level.stage === "now"
      ? <Link className="mt-[16px] inline-flex h-[38px] items-center gap-[6px] rounded-full bg-valley-ink px-[15px] text-[13.5px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus)" href={level.link.href}>{level.link.label}<ArrowRight aria-hidden size={14} /></Link>
      : <Link className="mt-[12px] inline-flex min-h-[32px] items-center gap-[5px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline" href={level.link.href}>{level.link.label}<ArrowRight aria-hidden size={14} /></Link>) : null}
  </div>;
}

/** The roadmap as a level map: shipped levels are done, the current one is highlighted, the rest are ahead. */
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

  // Levels fade in as the map scrolls into view.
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

  return <div className="roadmap-map relative isolate overflow-hidden rounded-[28px] bg-[#f4f1e8] [--amp:150px] [--center:50%] at-most-767:rounded-[22px] at-most-767:[--amp:24vw] at-most-767:[--center:42%]" ref={mapRef} style={{ height: MAP.height }}>
    <Image alt="" aria-hidden className="pointer-events-none -z-2 object-cover object-top" fill sizes="(max-width: 767px) 100vw, 1184px" src="/landing/roadmap-valley.webp" />
    <span aria-hidden className="roadmap-veil pointer-events-none absolute inset-0 -z-1" />

    <svg aria-hidden className="pointer-events-none absolute top-0 left-[calc(var(--center)-var(--amp))] w-[calc(2*var(--amp))] overflow-visible" height={MAP.height} preserveAspectRatio="none" viewBox={`-1 0 2 ${MAP.height}`}>
      <path d={trail(MAP.nodes)} fill="none" stroke="rgb(255 255 255 / .95)" strokeDasharray="1 8" strokeLinecap="round" strokeWidth="3" vectorEffect="non-scaling-stroke" />
      <path className="roadmap-trail-done" d={trail(done)} fill="none" stroke="var(--brand)" strokeLinecap="round" strokeWidth="3" vectorEffect="non-scaling-stroke" />
    </svg>

    {MAP.markers.map(({ stage, index, count, y }) => <div className="absolute left-1/2 z-10 -translate-x-1/2" data-pop="" key={stage.id} style={{ top: y }}>
      <h2 className="flex items-center gap-[10px] whitespace-nowrap rounded-full bg-white/85 py-[7px] pl-[8px] pr-[14px] text-[13.5px] font-medium text-valley-ink shadow-[0_0_0_1px_rgb(40_30_60/.06),0_12px_26px_-16px_rgb(40_30_60/.5)] backdrop-blur-md">
        <span className={cn("grid h-[24px] min-w-[24px] place-items-center rounded-full px-[6px] font-mono text-[10.5px] tracking-[.04em]", stage.id === "now" ? "bg-valley-ink text-white" : stage.id === "shipped" ? "bg-brand-soft text-brand-text" : "bg-[#f1eee8] text-valley-muted")}>{String(index + 1).padStart(2, "0")}</span>
        {stage.title}
        <span className="font-normal text-[#a49c8f]">{count} {count === 1 ? "level" : "levels"}</span>
      </h2>
    </div>)}

    <ol aria-label="Roadmap levels" className="contents">
      {MAP.nodes.map((node) => {
        const { level } = node;
        const Icon = level.icon;
        const expanded = open === level.id;
        const isNow = level.stage === "now";
        const left = labelOnLeft(node);
        return <li className="absolute z-10 -translate-x-1/2 -translate-y-1/2" data-pop="" key={level.id} style={{ left: `calc(var(--center) + var(--amp) * ${node.x})`, top: node.y }}>
          <button
            aria-controls={expanded ? `${id}-card` : undefined}
            aria-expanded={expanded}
            aria-label={`${level.title}, ${level.status}`}
            className={cn("roadmap-node relative grid place-items-center rounded-full transition-[translate,box-shadow,background-color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)", NODE_STYLES[level.stage], isNow && "roadmap-now", expanded && "-translate-y-px")}
            data-level={level.id}
            onClick={() => setOpen(expanded ? null : level.id)}
            type="button"
          >
            <Icon aria-hidden size={isNow ? 24 : 21} strokeWidth={1.8} />
            {level.stage === "shipped" ? <span aria-hidden className="absolute -right-[3px] -top-[3px] grid size-[19px] place-items-center rounded-full bg-brand text-white shadow-[0_0_0_2px_white]"><Check size={11} strokeWidth={3} /></span> : null}
          </button>
          <span className={cn("pointer-events-none absolute top-1/2 grid -translate-y-1/2 whitespace-nowrap rounded-[11px] bg-white/75 px-[10px] py-[6px] backdrop-blur-sm", left ? "right-[calc(100%+12px)] text-right" : "left-[calc(100%+12px)]")}>
            <span className={cn("text-[13.5px] font-medium leading-[1.25] tracking-[-.01em]", level.stage === "shipped" || isNow ? "text-valley-ink" : "text-[#5f584e]")}>{level.title}</span>
            <span className={cn("mt-[2px] flex items-center gap-[5px] text-[11.5px] leading-[1.3] text-valley-muted", left && "justify-end")}><span aria-hidden className={cn("size-[6px] rounded-full", STATUS_DOT[level.stage])} />{level.status}</span>
          </span>
        </li>;
      })}
    </ol>

    {current ? <div aria-hidden className="roadmap-mascot absolute z-10 -translate-x-1/2 -translate-y-1/2" style={{ left: `calc(var(--center) + var(--amp) * ${current.x} ${labelOnLeft(current) ? "+" : "-"} 64px)`, top: current.y }}>
      <OrenLogo className="size-[40px]!" interactive size={40} />
    </div> : null}

    {openNode ? <LevelCard id={`${id}-card`} key={openNode.level.id} mapRef={mapRef} node={openNode} onClose={close} /> : null}
  </div>;
}
