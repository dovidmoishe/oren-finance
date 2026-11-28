"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { OrenLogo } from "@/components/brand/oren-logo";
import { LANDING_STOCKS as STOCKS, loadLandingCloses } from "./landing-closes";
import { PAINTING, RIDGE, SKYLINE_MASK, blendHeights, ridgeFillPath, ridgeHeights, ridgePeriod, ridgePoints, ridgeRimPath } from "./ridgeline";

/** The mascot stands on the peninsula that reaches into the lake (painting pixels). */
const AGENT = { x: 840, y: 490 };
const MORPH_MS = 1400;
const ADVANCE_MS = 7500;

type Series = { heights: number[]; from: string; to: string };
type Status = "loading" | "ready" | "error";

const pct = (value: number, total: number) => `${(value / total) * 100}%`;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * The landing painting with its far range redrawn from a real stock's daily closes. Choosing a
 * stock rolls mist through and repaints the ridge; the mascot reads it left to right.
 */
export function RidgelineHero() {
  const windowRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);
  const agentRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<SVGPathElement>(null);
  const rimRef = useRef<SVGPathElement>(null);
  const glowRef = useRef<SVGPathElement>(null);
  const shownRef = useRef<number[] | null>(null);
  const [series, setSeries] = useState<Record<string, Series>>({});
  const [status, setStatus] = useState<Status>("loading");
  const [selected, setSelected] = useState(0);
  const [pinned, setPinned] = useState(false);
  const [morphing, setMorphing] = useState(false);
  const [sweep, setSweep] = useState(0);

  // Real daily closes for the four stocks, in one request shared with the feature tiles.
  useEffect(() => {
    let cancelled = false;
    loadLandingCloses()
      .then((closes) => {
        if (cancelled) return;
        const next: Record<string, Series> = {};
        for (const stock of STOCKS) {
          const entry = closes[stock.id];
          const heights = entry ? ridgeHeights(entry.closes) : [];
          if (entry && heights.length) next[stock.id] = { heights, from: entry.from, to: entry.to };
        }
        setSeries(next);
        // Start on the first stock that has closes, so one missing chart never stalls the hero.
        setSelected(Math.max(0, STOCKS.findIndex((item) => next[item.id])));
        setStatus(Object.keys(next).length ? "ready" : "error");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => { cancelled = true; };
  }, []);

  const stock = STOCKS[selected];
  const target = series[stock.id];

  // Raise or repaint the ridge, then let the mascot read it.
  useEffect(() => {
    if (!target) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = shownRef.current;
    const draw = (heights: number[], presence: number) => {
      const points = ridgePoints(heights, presence);
      const rim = ridgeRimPath(points);
      fillRef.current?.setAttribute("d", ridgeFillPath(points));
      rimRef.current?.setAttribute("d", rim);
      glowRef.current?.setAttribute("d", rim);
    };
    const timers: ReturnType<typeof setTimeout>[] = [];
    const readRidge = () => {
      const scene = sceneRef.current;
      const logo = agentRef.current?.querySelector<HTMLElement>(".oren-logo");
      if (!scene || !logo) return;
      const steps = 10;
      for (let step = 0; step <= steps + 1; step++) {
        timers.push(setTimeout(() => {
          if (step > steps) {
            logo.dispatchEvent(new CustomEvent("oren-look", { detail: null }));
            return;
          }
          const index = Math.round((step / steps) * (target.heights.length - 1));
          const point = ridgePoints(target.heights)[index];
          const rect = scene.getBoundingClientRect();
          logo.dispatchEvent(new CustomEvent("oren-look", {
            detail: { x: rect.left + (point.x / PAINTING.width) * rect.width, y: rect.top + (point.y / PAINTING.height) * rect.height },
          }));
        }, 160 * step));
      }
    };

    if (reducedMotion) {
      draw(target.heights, 1);
      shownRef.current = target.heights;
      return;
    }

    let frame = 0;
    let start = 0;
    const tick = (time: number) => {
      if (!start) {
        start = time;
        setMorphing(true);
        setSweep((value) => value + 1);
      }
      const t = ease(Math.min(1, (time - start) / MORPH_MS));
      if (from) draw(blendHeights(from, target.heights, t), 1);
      else draw(target.heights, t);
      if (t < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        shownRef.current = target.heights;
        setMorphing(false);
        readRidge();
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, [target]);

  // Visit each stock in turn until someone picks one.
  useEffect(() => {
    const node = windowRef.current;
    if (status !== "ready" || pinned || !node || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !timer) timer = setInterval(() => setSelected((value) => {
        // Skip stocks whose closes did not load.
        for (let step = 1; step <= STOCKS.length; step++) {
          const next = (value + step) % STOCKS.length;
          if (series[STOCKS[next].id]) return next;
        }
        return value;
      }), ADVANCE_MS);
      else if (!entry.isIntersecting && timer) {
        clearInterval(timer);
        timer = undefined;
      }
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      if (timer) clearInterval(timer);
    };
  }, [status, pinned, series]);

  const ready = status === "ready" && Boolean(target);

  return (
    <div className="ridge" data-ready={ready ? "true" : "false"}>
      <div className="ridge-window" ref={windowRef}>
        <div className="ridge-scene" ref={sceneRef}>
          <Image
            alt=""
            className="object-cover"
            fill
            priority
            sizes="(max-width: 767px) 190vw, 1184px"
            src="/oren-editorial-landscape-hero.webp"
          />
          <svg
            aria-label={ready ? `${stock.name} daily closes, ${ridgePeriod(target.from, target.to)}, drawn as the mountain ridge` : undefined}
            aria-hidden={ready ? undefined : true}
            className="ridge-art"
            data-morphing={morphing ? "true" : "false"}
            role={ready ? "img" : undefined}
            viewBox={`0 0 ${PAINTING.width} ${PAINTING.height}`}
          >
            <defs>
              {/* Far range in the haze: paler and pinker than the painted mountains in front. */}
              <linearGradient gradientUnits="userSpaceOnUse" id="ridge-fill" x1="0" x2="0" y1={RIDGE.base - RIDGE.amp} y2={RIDGE.foot}>
                <stop offset="0" stopColor="#b3a2cc" />
                <stop offset=".55" stopColor="#c9b5d4" />
                <stop offset="1" stopColor="#e6c9cf" />
              </linearGradient>
              <mask height={PAINTING.height} id="ridge-sky" maskUnits="userSpaceOnUse" width={PAINTING.width} x="0" y="0">
                <image height={PAINTING.height} href={SKYLINE_MASK} preserveAspectRatio="none" width={PAINTING.width} />
              </mask>
              <linearGradient gradientUnits="userSpaceOnUse" id="ridge-rim" x1={RIDGE.x0} x2={RIDGE.x1} y1="0" y2="0">
                <stop offset="0" stopColor="#ffe0bd" />
                <stop offset=".6" stopColor="#f9cdb2" />
                <stop offset="1" stopColor="#efc3c0" stopOpacity=".55" />
              </linearGradient>
              <clipPath id="ridge-inside"><use href="#ridge-shape" /></clipPath>
              {/* Gouache: a wavering edge and a fine pigment grain. */}
              <filter height="140%" id="ridge-paint" width="106%" x="-3%" y="-20%">
                <feTurbulence baseFrequency=".03 .08" numOctaves="2" result="warp" seed="7" type="fractalNoise" />
                <feDisplacementMap in="SourceGraphic" in2="warp" result="edge" scale="9" xChannelSelector="R" yChannelSelector="G" />
                <feTurbulence baseFrequency=".75" numOctaves="2" result="grain" seed="3" type="fractalNoise" />
                <feColorMatrix in="grain" result="tint" type="matrix" values="0 0 0 0 .45  0 0 0 0 .38  0 0 0 0 .55  0 0 0 .34 -.04" />
                <feComposite in="tint" in2="edge" operator="in" result="grainIn" />
                <feMerge><feMergeNode in="edge" /><feMergeNode in="grainIn" /></feMerge>
              </filter>
              <filter height="300%" id="ridge-soft" width="120%" x="-10%" y="-100%"><feGaussianBlur stdDeviation="10" /></filter>
            </defs>
            <g mask="url(#ridge-sky)">
              <g className="ridge-body">
                <path fill="url(#ridge-fill)" id="ridge-shape" ref={fillRef} />
                {/* Sunlit faces: warm light that falls down the slopes facing the sun, kept inside the range. */}
                <g clipPath="url(#ridge-inside)">
                  <path className="ridge-glow" filter="url(#ridge-soft)" ref={glowRef} />
                </g>
              </g>
              <path className="ridge-rim" ref={rimRef} />
            </g>
          </svg>
          <span className="ridge-mist left-[24%] top-[39%] w-[34%] [animation-duration:52s]" />
          <span className="ridge-mist left-[52%] top-[40.5%] w-[40%] [animation-delay:-18s]" />
          <span className="ridge-sweep" key={sweep} />
          <div className="ridge-agent" ref={agentRef} style={{ left: pct(AGENT.x, PAINTING.width), top: pct(AGENT.y, PAINTING.height) }}>
            <span className="ridge-agent-shadow" />
            <OrenLogo className="size-[64px]! at-most-767:size-[44px]!" interactive size={64} />
          </div>
        </div>
      </div>

      {status !== "error" ? (
        <div className="ridge-caption">
          <div className="min-w-0">
            <p className="text-[15px] leading-[1.45] tracking-[-.01em] text-[#2b2722] at-most-767:text-[14px]">
              {ready ? <>The ridge is <span className="font-medium text-valley-ink">{stock.name}</span>, {ridgePeriod(target.from, target.to)}.</> : "Drawing the ridge from real closes…"}
            </p>
            <p className="mt-[3px] text-[12px] text-valley-muted">Drawn from daily closes. Shape only, not a forecast.</p>
          </div>
          <div className="flex flex-wrap items-center gap-[14px] at-most-767:gap-[10px]">
            <div aria-label="Choose a stock for the ridge" className="ridge-picker" role="group">
              {STOCKS.map((item, index) => (
                <button
                  aria-pressed={index === selected}
                  className="ridge-chip"
                  disabled={!series[item.id]}
                  key={item.id}
                  onClick={() => { setPinned(true); setSelected(index); }}
                  type="button"
                >
                  <Image alt="" className="rounded-full" height={16} src={item.logo} width={16} />
                  {item.ticker}
                </button>
              ))}
            </div>
            <Link className="ridge-research" href={`/app/stocks/${stock.id}`}>
              Research {stock.name} with Oren <ArrowUpRight aria-hidden className="size-[15px]" strokeWidth={1.6} />
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
