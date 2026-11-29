"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Check, PenLine, ShieldCheck } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { AGENT_CLIENTS } from "@/app/agents/agent-client-data";
import { OrenLogo } from "@/components/brand/oren-logo";
import { cn } from "@/components/ui";
import { LANDING_STOCKS, loadLandingCloses, type LandingCloses } from "./landing-closes";
import { ridgeHeights, ridgePeriod } from "./ridgeline";
import { stockLogos } from "./stock-logos";
import { useLandingReveal } from "./use-landing-reveal";

const integrations = [
  { name: "Solana", src: "/integrations/solana.svg", href: "https://solana.com" },
  { name: "tokens.xyz", src: "/integrations/tokens.svg", href: "https://tokens.xyz" },
  { name: "Titan", src: "/integrations/titan.svg", href: "https://titan.exchange", wordmark: true },
  { name: "Jupiter", src: "/integrations/jupiter.svg", href: "https://jup.ag" },
  { name: "OpenAI", href: "https://openai.com" },
  { name: "Privy", src: "/integrations/privy.svg", href: "https://privy.io", wordmark: true },
  { name: "Alchemy", src: "/integrations/alchemy.svg", href: "https://alchemy.com" },
  { name: "gloam.trade", src: "/integrations/gloam.svg", href: "https://gloam.trade" },
  { name: "Helius", src: "/integrations/helius.svg", href: "https://www.helius.dev" },
];

type Status = "loading" | "ready" | "error";

const tileClass = "desk-tile reveal-rise relative isolate flex min-w-0 flex-col overflow-hidden rounded-[24px] bg-[#fdfcfa] at-most-700:rounded-[20px]";
const usd = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function TileText({ title, copy, href, label, className }: { title: string; copy: string; href: string; label: string; className?: string }) {
  return <div className={cn("px-[28px] at-most-700:px-[22px]", className)}>
    <h3 className="text-[19px] font-medium leading-[1.3] tracking-[-.03em] text-valley-ink">{title}</h3>
    <p className="mt-[8px] max-w-[400px] text-pretty text-[14px] leading-[1.6] text-valley-muted">{copy}</p>
    <Link href={href} className="mt-[12px] inline-flex min-h-[32px] items-center gap-[4px] text-[13px] font-medium text-brand-text underline-offset-4 hover:underline focus-visible:rounded-[4px] focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)">{label}<ArrowUpRight size={14} aria-hidden /></Link>
  </div>;
}

/* Markets: four real stocks as a mountain range, one ridge behind the next. */

const RANGE = { width: 640, height: 400, base: 190, step: 44, amp: 100, fade: 66 } as const;
const RANGE_TONES = ["#ead8e2", "#dccde4", "#cabddf", "#b8aad6"];

function rangeLayer(closes: readonly number[], slot: number) {
  const heights = ridgeHeights(closes, 110);
  if (!heights.length) return null;
  const base = RANGE.base + slot * RANGE.step;
  const points = heights.map((h, i) => ({ x: (i / (heights.length - 1)) * RANGE.width, y: base - h * RANGE.amp }));
  const line = points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");
  const peak = points.reduce((best, p) => (p.y < best.y ? p : best), points[0]);
  // The fill runs past both sides so the painted edge never shows a gap.
  const fill = `M-16 ${points[0].y.toFixed(1)}${line.replace("M", "L")}L${RANGE.width + 16} ${points.at(-1)!.y.toFixed(1)}L${RANGE.width + 16} ${RANGE.height}L-16 ${RANGE.height}Z`;
  return { line, fill, base, peak, points };
}

function MarketsTile({ closes, status, selected, onSelect }: { closes: LandingCloses; status: Status; selected: number; onSelect: (index: number) => void }) {
  const layers = useMemo(() => LANDING_STOCKS.map((stock, slot) => {
    const entry = closes[stock.id];
    return entry ? rangeLayer(entry.closes, slot) : null;
  }), [closes]);
  const stock = LANDING_STOCKS[selected];
  const entry = closes[stock.id];
  const peak = layers[selected]?.peak;
  const [scrub, setScrub] = useState<number | null>(null);
  const change = entry ? (entry.closes.at(-1)! / entry.closes[0] - 1) * 100 : 0;
  // Scrubbing reads the real close nearest the pointer; the dot rides the drawn ridge.
  const reading = useMemo(() => {
    const layer = layers[selected];
    if (scrub === null || !entry || !layer) return null;
    const index = Math.round(scrub * (entry.closes.length - 1));
    const point = layer.points[Math.round(scrub * (layer.points.length - 1))];
    const date = new Date(entry.times[index]).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    return { x: (point.x / RANGE.width) * 100, y: (point.y / RANGE.height) * 100, close: entry.closes[index], date };
  }, [scrub, entry, layers, selected]);
  const track = (event: ReactPointerEvent<HTMLDivElement>) => {
    // The caption and stock picker sit inside the range; pointing at them is not reading the ridge.
    if (event.target instanceof Element && event.target.closest("[data-range-caption]")) { setScrub(null); return; }
    const rect = event.currentTarget.getBoundingClientRect();
    setScrub(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)));
  };

  return <article className={cn(tileClass, "col-span-7 min-h-[520px] at-most-1023:col-span-12 at-most-700:min-h-[500px]")} data-reveal="ready">
    <TileText className="relative z-1 pt-[28px] at-most-700:pt-[24px]" title="Read the market." copy="Compare price history, market signals and the latest headlines for a stock before you trade it." href="/app/markets" label="Markets" />
    <div className="desk-sky absolute inset-x-0 bottom-0 h-[400px] cursor-crosshair touch-pan-y at-most-700:h-[340px]" onPointerLeave={() => setScrub(null)} onPointerMove={track}>
      <span aria-hidden className="pointer-events-none absolute right-[9%] top-[5%] size-[230px] rounded-full bg-[radial-gradient(closest-side,rgb(255_236_190/.95),rgb(253_215_147/.55)_38%,rgb(253_215_147/0))]" />
      {status !== "error" ? <svg
        aria-hidden={entry ? undefined : true}
        aria-label={entry ? `Daily closes for NVIDIA, Apple, Microsoft and Tesla drawn as mountain ridges. ${stock.name} is highlighted.` : undefined}
        className="absolute inset-0 size-full"
        preserveAspectRatio="none"
        role={entry ? "img" : undefined}
        viewBox={`0 0 ${RANGE.width} ${RANGE.height}`}
      >
        <defs>
          {LANDING_STOCKS.map((item, slot) => {
            const base = RANGE.base + slot * RANGE.step;
            return [false, true].map((lit) => <linearGradient gradientUnits="userSpaceOnUse" id={`desk-range-${slot}-${lit ? "lit" : "rest"}`} key={`${item.id}-${lit}`} x1="0" x2="0" y1={base - RANGE.amp} y2={base + RANGE.fade}>
              <stop offset="0" stopColor={lit ? "#8b79ba" : RANGE_TONES[slot]} />
              <stop offset=".55" stopColor={lit ? "#b3a4d3" : RANGE_TONES[slot]} stopOpacity={lit ? 1 : .92} />
              <stop offset="1" stopColor="#fefbf5" />
            </linearGradient>);
          })}
          {/* Gouache: a wavering edge and a fine pigment grain. */}
          <filter height="130%" id="desk-range-paint" width="104%" x="-2%" y="-15%">
            <feTurbulence baseFrequency=".02 .06" numOctaves="2" result="warp" seed="11" type="fractalNoise" />
            <feDisplacementMap in="SourceGraphic" in2="warp" result="edge" scale="5" xChannelSelector="R" yChannelSelector="G" />
            <feTurbulence baseFrequency=".8" numOctaves="2" result="grain" seed="4" type="fractalNoise" />
            <feColorMatrix in="grain" result="tint" type="matrix" values="0 0 0 0 .42  0 0 0 0 .35  0 0 0 0 .55  0 0 0 .3 -.05" />
            <feComposite in="tint" in2="edge" operator="in" result="grainIn" />
            <feMerge><feMergeNode in="edge" /><feMergeNode in="grainIn" /></feMerge>
          </filter>
          <linearGradient id="desk-range-rim" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#ffe6c4" /><stop offset=".6" stopColor="#fdd793" /><stop offset="1" stopColor="#f4bfae" />
          </linearGradient>
        </defs>
        {layers.map((layer, slot) => layer ? <g className="desk-range-layer foundations-animated" key={LANDING_STOCKS[slot].id} onClick={() => onSelect(slot)} style={{ "--index": slot } as CSSProperties}>
          <g filter="url(#desk-range-paint)">
            <path d={layer.fill} fill={`url(#desk-range-${slot}-rest)`} />
            <path className="transition-opacity duration-500" d={layer.fill} fill={`url(#desk-range-${slot}-lit)`} opacity={slot === selected ? 1 : 0} />
          </g>
          <path className="transition-opacity duration-500" d={layer.line} fill="none" opacity={slot === selected ? 1 : 0} stroke="url(#desk-range-rim)" strokeLinejoin="round" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        </g> : null)}
      </svg> : null}
      {reading ? <span aria-hidden className="pointer-events-none absolute inset-y-0 z-1 w-px bg-[linear-gradient(to_bottom,rgb(18_15_11/0),rgb(18_15_11/.28)_30%,rgb(18_15_11/0))]" style={{ left: `${reading.x}%` }}>
        <span className="absolute left-0 size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_3px_var(--brand)]" style={{ top: `${reading.y}%` }} />
        <span className={cn("absolute top-[14px] whitespace-nowrap rounded-[12px] bg-valley-ink px-[10px] py-[6px] text-white shadow-[0_10px_24px_-10px_rgb(18_15_11/.6)]", reading.x > 70 ? "right-[10px]" : "left-[10px]")}>
          <span className="block text-[11px] text-white/65">{reading.date}</span>
          <span className="block font-money text-[13px] font-medium tabular-nums">{usd(reading.close)}</span>
        </span>
      </span> : null}
      {peak && !reading ? <span aria-hidden className="desk-peak pointer-events-none absolute z-1 flex items-center gap-[6px] rounded-full bg-white/90 py-[4px] pl-[4px] pr-[10px] text-[12px] font-medium text-valley-ink shadow-[0_0_0_1px_rgb(40_30_60/.07),0_8px_20px_-10px_rgb(40_30_60/.35)] backdrop-blur-sm" key={stock.id} style={{ left: `${Math.min(86, Math.max(12, (peak.x / RANGE.width) * 100))}%`, top: `${(peak.y / RANGE.height) * 100}%` }}>
        <Image alt="" className="rounded-full" height={18} src={stock.logo} width={18} />{stock.ticker}
      </span> : null}
      <div data-range-caption className="absolute inset-x-0 bottom-0 flex cursor-default flex-wrap items-end justify-between gap-x-[20px] gap-y-[10px] bg-[linear-gradient(to_top,#fefbf5_30%,rgb(254_251_245/.7)_70%,rgb(254_251_245/0))] px-[28px] pb-[22px] pt-[48px] at-most-700:px-[22px] at-most-700:pb-[18px]">
        <p className="min-h-[18px] text-[12px] leading-[1.5] text-valley-muted">
          {entry ? <><span className="font-medium text-[#2b2722]">{stock.name}</span>, {ridgePeriod(entry.from, entry.to)}{" "}<span className={cn("font-money font-medium tabular-nums", change >= 0 ? "text-positive" : "text-negative")}>{change >= 0 ? "+" : "\u2212"}{Math.abs(change).toFixed(1)}%</span></> : status === "loading" ? "Drawing the range from daily closes…" : "Price history is unavailable right now."}
        </p>
        {status === "ready" ? <div aria-label="Highlight a stock in the range" className="ridge-picker" role="group">
          {LANDING_STOCKS.map((item, index) => <button aria-pressed={index === selected} className="ridge-chip" disabled={!closes[item.id]} key={item.id} onClick={() => onSelect(index)} type="button">
            <Image alt="" className="rounded-full" height={16} src={item.logo} width={16} />{item.ticker}
          </button>)}
        </div> : null}
      </div>
    </div>
  </article>;
}

/* Agent budget: drag the per-trade limit and see which example orders the agent may place alone. */

const ORDERS = [
  { ticker: "AAPL", name: "Apple", amount: 5 },
  { ticker: "NVDA", name: "NVIDIA", amount: 15 },
  { ticker: "MSFT", name: "Microsoft", amount: 25 },
] as const;
const LIMIT = { min: 5, max: 25, daily: 50 } as const;

function BudgetTile() {
  const id = useId();
  const [limit, setLimit] = useState(15);
  const [active, setActive] = useState(true);
  const allowed = ORDERS.map((order) => active && order.amount <= limit);
  const used = ORDERS.reduce((sum, order, index) => sum + (allowed[index] ? order.amount : 0), 0);
  const count = allowed.filter(Boolean).length;

  return <article className={cn(tileClass, "col-span-5 min-h-[520px] at-most-1023:col-span-12 at-most-1023:min-h-0", "[--reveal-delay:90ms]")} data-reveal="ready">
    <TileText className="pt-[28px] at-most-700:pt-[24px]" title="Give your agent a budget." copy="Set how much it can trade at once and over 24 hours. Revoke access anytime." href="/agents" label="Agents" />
    <div className="mt-auto px-[20px] pb-[20px] pt-[22px] at-most-700:px-[14px] at-most-700:pb-[14px]">
      <div className="rounded-[18px] bg-white p-[18px] shadow-[0_0_0_1px_rgb(40_30_60/.08),0_18px_40px_-28px_rgb(70_50_90/.45)] at-most-700:p-[15px]" data-active={active}>
        <div className="flex items-center justify-between gap-[12px]">
          <p className="flex items-center gap-[7px] text-[12.5px] font-medium text-brand-text"><ShieldCheck aria-hidden size={15} strokeWidth={1.8} />Example agent grant</p>
          <button aria-checked={active} className="desk-switch group/switch flex items-center gap-[8px] rounded-full py-[2px] pl-[2px] text-[12px] text-valley-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)" onClick={() => setActive((value) => !value)} role="switch" type="button">
            <span className="text-[12px]">{active ? "Active" : "Revoked"}</span>
            <span aria-hidden className="relative h-[20px] w-[34px] rounded-full bg-[#d9d3c9] transition-colors duration-200 group-aria-checked/switch:bg-brand"><span className="absolute left-[2px] top-[2px] size-[16px] rounded-full bg-white shadow-[0_1px_3px_rgb(40_30_60/.3)] transition-transform duration-200 group-aria-checked/switch:translate-x-[14px]" /></span>
          </button>
        </div>

        <div className="mt-[16px] flex items-baseline justify-between">
          <label className="text-[13px] text-[#4d463d]" htmlFor={`${id}-limit`}>Per trade</label>
          <output className="font-money text-[22px] font-medium tracking-[-.03em] tabular-nums text-valley-ink transition-opacity data-[active=false]:opacity-35" data-active={active} htmlFor={`${id}-limit`}>${limit}</output>
        </div>
        <div className="relative mt-[6px] h-[24px]">
          <span aria-hidden className="absolute inset-x-0 top-[9px] h-[6px] rounded-full bg-black/[.07]"><span className="block h-full rounded-full bg-brand transition-opacity" style={{ width: `${((limit - LIMIT.min) / (LIMIT.max - LIMIT.min)) * 100}%`, opacity: active ? 1 : .3 }} /></span>
          <input aria-valuetext={`$${limit} per trade`} className="desk-range" disabled={!active} id={`${id}-limit`} max={LIMIT.max} min={LIMIT.min} onChange={(event) => setLimit(Number(event.target.value))} step={1} type="range" value={limit} />
        </div>

        <ul aria-live="polite" className="mt-[14px] grid gap-[2px] border-t border-[#efeae2] pt-[10px]">
          {ORDERS.map((order, index) => <li className="flex items-center justify-between gap-[10px] py-[6px]" key={order.ticker}>
            <span className="flex min-w-0 items-center gap-[9px] text-[13.5px] text-[#2b2722]"><Image alt="" className="shrink-0 rounded-full" height={22} src={stockLogos[order.ticker]} width={22} /><span className="truncate">Buy ${order.amount} of {order.name}</span></span>
            <span className={cn("flex shrink-0 items-center gap-[5px] rounded-full border px-[9px] py-[4px] text-[11.5px] font-medium transition-colors duration-300", allowed[index] ? "border-brand-line bg-brand-soft text-brand-text" : "border-valley-line bg-valley-ground text-valley-muted")}>
              {allowed[index] ? <Check aria-hidden size={12} strokeWidth={2.4} /> : <PenLine aria-hidden size={12} strokeWidth={2} />}
              {allowed[index] ? "Agent can trade" : "You sign"}
            </span>
          </li>)}
        </ul>

        <div className="mt-[10px] border-t border-[#efeae2] pt-[13px]">
          <div className="flex items-baseline justify-between text-[12.5px] text-valley-muted"><span>24-hour limit</span><span className="font-money tabular-nums text-[#2b2722]">${used} of ${LIMIT.daily}</span></div>
          <span aria-hidden className="mt-[8px] block h-[6px] overflow-hidden rounded-full bg-black/[.07]"><span className="block h-full rounded-full bg-[#afa7ca] transition-[width] duration-500 ease-out" style={{ width: `${(used / LIMIT.daily) * 100}%` }} /></span>
        </div>
      </div>
      <p className="mt-[12px] px-[8px] text-[12px] leading-[1.5] text-[#8a8378]">{active ? `${count} of 3 example orders fit this limit.` : "With no grant, every order waits for your signature."} You choose the real limits when you approve a grant.</p>
    </div>
  </article>;
}

/* Limit orders: the highlighted stock's recent closes with a price level you can move. */

const LIMIT_CHART = { width: 320, height: 150, days: 60 } as const;

function LimitTile({ closes, status, selected }: { closes: LandingCloses; status: Status; selected: number }) {
  const id = useId();
  const [below, setBelow] = useState(5);
  const stock = LANDING_STOCKS[selected];
  const entry = closes[stock.id];
  const chart = useMemo(() => {
    const values = entry?.closes.slice(-LIMIT_CHART.days) ?? [];
    if (values.length < 2) return null;
    const last = values.at(-1)!;
    const low = Math.min(...values, last * .85);
    const high = Math.max(...values);
    const y = (value: number) => 8 + (1 - (value - low) / (high - low || 1)) * (LIMIT_CHART.height - 16);
    const line = values.map((value, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * LIMIT_CHART.width).toFixed(1)} ${y(value).toFixed(1)}`).join("");
    return { last, y, line, area: `${line}L${LIMIT_CHART.width} ${LIMIT_CHART.height}L0 ${LIMIT_CHART.height}Z` };
  }, [entry]);
  const price = chart ? chart.last * (1 - below / 100) : 0;
  const top = (value: number) => `${(value / LIMIT_CHART.height) * 100}%`;

  return <article className={cn(tileClass, "col-span-4 min-h-[420px] at-most-1023:col-span-6 at-most-700:col-span-12", "[--reveal-delay:120ms]")} data-reveal="ready">
    <div className="px-[20px] pt-[20px] at-most-700:px-[14px] at-most-700:pt-[14px]">
      <div className="rounded-[18px] bg-white px-[16px] pb-[14px] pt-[14px] shadow-[0_0_0_1px_rgb(40_30_60/.08),0_18px_40px_-28px_rgb(70_50_90/.45)]">
        <div className="flex items-center justify-between gap-[10px] text-[12.5px]">
          <span className="flex items-center gap-[7px] font-medium text-valley-ink"><Image alt="" className="rounded-full" height={20} src={stock.logo} width={20} />{stock.ticker}</span>
          <span className="font-money tabular-nums text-valley-muted">{chart ? `Last close ${usd(chart.last)}` : status === "loading" ? "Loading closes…" : "Closes unavailable"}</span>
        </div>
        <div className="relative mt-[10px] h-[150px]">
          {chart ? <>
            <svg aria-hidden className="absolute inset-0 size-full overflow-visible" preserveAspectRatio="none" viewBox={`0 0 ${LIMIT_CHART.width} ${LIMIT_CHART.height}`}>
              <defs><linearGradient id="desk-limit-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#afa7ca" stopOpacity=".34" /><stop offset="1" stopColor="#afa7ca" stopOpacity="0" /></linearGradient></defs>
              <path d={chart.area} fill="url(#desk-limit-area)" />
              <path d={chart.line} fill="none" stroke="#6e5c9c" strokeLinejoin="round" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
            </svg>
            <span aria-hidden className="absolute right-0 size-[9px] translate-x-1/2 -translate-y-1/2 rounded-full bg-brand shadow-[0_0_0_3px_white]" style={{ top: top(chart.y(chart.last)) }} />
            <span aria-hidden className="absolute inset-x-0 border-t border-dashed border-valley-ink/55 transition-[top] duration-200 ease-out" style={{ top: top(chart.y(price)) }}>
              <span className="absolute left-0 top-0 -translate-y-1/2 rounded-full bg-valley-ink px-[9px] py-[3px] font-money text-[11.5px] font-medium tabular-nums text-white">Limit {usd(price)}</span>
            </span>
          </> : <span aria-hidden className="absolute inset-x-0 top-1/2 border-t border-dashed border-[#d9d3c9]" />}
        </div>
        <div className="mt-[8px] flex items-center justify-between text-[12.5px] text-[#4d463d]">
          <label htmlFor={`${id}-below`}>Below last close</label>
          <output className="font-money font-medium tabular-nums text-valley-ink" htmlFor={`${id}-below`}>{below}%</output>
        </div>
        <div className="relative mt-[2px] h-[24px]">
          <span aria-hidden className="absolute inset-x-0 top-[9px] h-[6px] rounded-full bg-black/[.07]"><span className="block h-full rounded-full bg-brand" style={{ width: `${((below - 1) / 14) * 100}%` }} /></span>
          <input aria-valuetext={chart ? `${below}% below the last close, ${usd(price)}` : `${below}% below the last close`} className="desk-range" id={`${id}-below`} max={15} min={1} onChange={(event) => setBelow(Number(event.target.value))} step={1} type="range" value={below} />
        </div>
      </div>
    </div>
    <TileText className="mt-auto pb-[24px] pt-[22px]" title="Name your price." copy="Place a limit order through Jupiter. It waits until the stock reaches the price you set." href="/app/markets" label="Markets" />
  </article>;
}

/* Portfolio: a sample set of holdings by weight. */

const HOLDINGS = [
  { ticker: "NVDA", name: "NVIDIA", weight: 45, tone: "#afa7ca" },
  { ticker: "MSFT", name: "Microsoft", weight: 35, tone: "#f4bfae" },
  { ticker: "AAPL", name: "Apple", weight: 20, tone: "#fdd793" },
] as const;

function PortfolioTile() {
  const [focus, setFocus] = useState<number | null>(null);
  return <article className={cn(tileClass, "col-span-4 min-h-[420px] at-most-1023:col-span-6 at-most-700:col-span-12", "[--reveal-delay:210ms]")} data-reveal="ready">
    <div className="px-[20px] pt-[20px] at-most-700:px-[14px] at-most-700:pt-[14px]">
      <div className="rounded-[18px] bg-white p-[16px] shadow-[0_0_0_1px_rgb(40_30_60/.08),0_18px_40px_-28px_rgb(70_50_90/.45)]" onPointerLeave={() => setFocus(null)}>
        <p className="text-[12.5px] font-medium text-valley-muted">Sample portfolio</p>
        <div aria-hidden className="mt-[12px] flex h-[58px] gap-[4px]">
          {HOLDINGS.map((holding, index) => <span className="desk-holding foundations-animated grid place-items-center rounded-[12px] transition-[flex-grow,opacity] duration-500 ease-[cubic-bezier(.22,1,.36,1)]" key={holding.ticker} onPointerEnter={() => setFocus(index)} style={{ "--index": index, background: holding.tone, flexGrow: holding.weight + (focus === index ? 14 : 0), flexBasis: 0, opacity: focus === null || focus === index ? 1 : .45 } as CSSProperties}>
            <Image alt="" className="rounded-full outline-2 outline-white/70" height={24} src={stockLogos[holding.ticker]} width={24} />
          </span>)}
        </div>
        <ul className="mt-[12px] grid">
          {HOLDINGS.map((holding, index) => <li className="flex items-center justify-between gap-[10px] border-t border-[#efeae2] py-[9px] text-[13.5px] transition-opacity duration-300 first:border-t-0" key={holding.ticker} onPointerEnter={() => setFocus(index)} style={{ opacity: focus === null || focus === index ? 1 : .45 }}>
            <span className="flex items-center gap-[9px] text-[#2b2722]"><span aria-hidden className="size-[9px] rounded-[3px]" style={{ background: holding.tone }} />{holding.name}</span>
            <span className="font-money tabular-nums text-valley-ink">{holding.weight}%</span>
          </li>)}
        </ul>
      </div>
    </div>
    <TileText className="mt-auto pb-[24px] pt-[22px]" title="Track what you own." copy="See how much each stock weighs in your portfolio and how your holdings change." href="/app/portfolio" label="Portfolio" />
  </article>;
}

/* Bring your own agent: the apps Oren connects to. */

const CLIENT_SPOTS = [{ x: 19, y: 22 }, { x: 80, y: 18 }, { x: 20, y: 80 }, { x: 81, y: 78 }];

function ClientsTile() {
  return <article className={cn(tileClass, "col-span-4 min-h-[420px] at-most-1023:col-span-12 at-most-1023:min-h-[380px]", "[--reveal-delay:300ms]")} data-reveal="ready">
    <div aria-hidden className="relative mx-auto mt-[20px] h-[236px] w-full max-w-[400px]">
      <span className="absolute left-1/2 top-1/2 size-[230px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(233_228_251/.9),rgb(233_228_251/0))]" />
      <svg className="absolute inset-0 size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 100 100">
        {CLIENT_SPOTS.map((spot, index) => <path className="desk-route foundations-animated" d={`M50 50C${50 + (spot.x - 50) * .2} ${spot.y} ${50 + (spot.x - 50) * .6} ${spot.y} ${spot.x} ${spot.y}`} key={index} stroke="#b7aad4" strokeDasharray="2 6" strokeLinecap="round" strokeWidth="1.4" style={{ "--index": index } as CSSProperties} vectorEffect="non-scaling-stroke" />)}
      </svg>
      {AGENT_CLIENTS.map((client, index) => <span className="absolute -translate-x-1/2 -translate-y-1/2" key={client.id} style={{ left: `${CLIENT_SPOTS[index].x}%`, top: `${CLIENT_SPOTS[index].y}%` }}>
        <span className="desk-client foundations-animated flex items-center gap-[7px] rounded-full bg-white py-[7px] pl-[8px] pr-[12px] text-[12.5px] font-medium text-[#2b2722] shadow-[0_0_0_1px_rgb(40_30_60/.08),0_10px_24px_-14px_rgb(70_50_90/.5)]" style={{ "--index": index } as CSSProperties}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" className="size-[18px] object-contain" height={18} src={client.logo} width={18} />{client.label}
        </span>
      </span>)}
      <span className="absolute left-1/2 top-1/2 grid size-[96px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white shadow-[0_0_0_1px_rgb(40_30_60/.06),0_18px_40px_-20px_rgb(70_50_90/.5)]"><OrenLogo className="size-[66px]!" size={66} /></span>
    </div>
    <TileText className="mt-auto pb-[24px] pt-[14px]" title="Bring your own agent." copy="Connect Oren to Claude, Cursor, Codex or Grok and trade from the chat you already use." href="/agents" label="Connect an agent" />
  </article>;
}

export function ProductFoundations() {
  const root = useRef<HTMLElement>(null);
  const [closes, setCloses] = useState<LandingCloses>({});
  const [status, setStatus] = useState<Status>("loading");
  const [selected, setSelected] = useState(0);
  useLandingReveal(root);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    let visible = false;
    const sync = () => { node.dataset.animate = String(visible && !document.hidden); };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }, { threshold: .08 });
    observer.observe(node);
    document.addEventListener("visibilitychange", sync);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", sync); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadLandingCloses()
      .then((next) => {
        if (cancelled) return;
        const first = LANDING_STOCKS.findIndex((stock) => next[stock.id]);
        setCloses(next);
        setSelected(Math.max(0, first));
        setStatus(first < 0 ? "error" : "ready");
      })
      .catch(() => { if (!cancelled) setStatus("error"); });
    return () => { cancelled = true; };
  }, []);

  return <section className="foundations-section reveal-group" ref={root} data-animate="false" aria-labelledby="foundations-heading" id="features">
    <div className="foundations-integrations reveal-rise" data-reveal="ready" aria-label="Oren integrations">
      <p className="mb-[25px] text-center text-[10px] uppercase tracking-[.16em] text-[#949087] at-most-640:mb-[18px] at-most-640:text-[9px]">Powered by</p>
      <div className="foundations-marquee">
        <div className="foundations-track foundations-animated">
          {[0, 1].map((copy) => <ul className="foundations-logo-group" key={copy} aria-hidden={copy === 1 ? true : undefined} inert={copy === 1 ? true : undefined}>
            {integrations.map((integration) => <li key={integration.name}>
              <a href={integration.href} aria-label={integration.name} className="foundations-logo" target="_blank" rel="noreferrer">
                {integration.src && <Image src={integration.src} alt={integration.wordmark ? integration.name : ""} width={integration.wordmark ? 140 : 28} height={28} className={integration.wordmark ? `foundations-wordmark ${integration.name === "Privy" ? "foundations-privy" : ""}` : "w-[25px] h-[25px] object-contain [filter:grayscale(1)] at-most-640:w-[23px] at-most-640:h-[23px]"} unoptimized />}
                {!integration.wordmark && <span className={integration.name === "OpenAI" ? "foundations-openai" : undefined}>{integration.name}</span>}
              </a>
            </li>)}
          </ul>)}
        </div>
      </div>
    </div>

    <div className="flex items-end justify-between gap-[40px] at-most-700:block">
      <h2 id="foundations-heading" className="foundations-statement reveal-focus" data-reveal="ready">Your stock desk.<br /><span>From research to holdings.</span></h2>
      <p className="reveal-focus max-w-[300px] pb-[6px] text-pretty text-[14px] leading-[1.6] text-valley-muted at-most-700:mt-[14px] at-most-700:max-w-none [--reveal-delay:120ms]" data-reveal="ready">Each card works. Pick a stock, move a limit, set a budget.</p>
    </div>
    <div className="mt-[44px] grid grid-cols-12 gap-[16px] at-most-1023:mt-[36px] at-most-700:mt-[28px] at-most-700:gap-[12px]">
      <MarketsTile closes={closes} status={status} selected={selected} onSelect={setSelected} />
      <BudgetTile />
      <LimitTile closes={closes} status={status} selected={selected} />
      <PortfolioTile />
      <ClientsTile />
    </div>
  </section>;
}
