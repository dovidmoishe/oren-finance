"use client";

import { NVIDIA_GUIDE_PATH } from "@/lib/seo";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Check, Lock, PenLine, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { OrenLogo } from "@/components/brand/oren-logo";
import { cn } from "@/components/ui";
import { stockLogos } from "./stock-logos";
import { useLandingReveal } from "./use-landing-reveal";

type Mode = "wallet" | "grant";

/** Diagram units. The path and every stop share them, so the drawing scales as one. */
const MAP = { width: 1184, height: 600, y: 352, grant: 236, wallet: 462 } as const;
const X = { ask: 116, prepare: 344, sign: 604, settle: 852, receipt: 1068 } as const;

const lane = (y: number) => `C${X.prepare + 104} ${MAP.y} ${X.sign - 118} ${y} ${X.sign} ${y}C${X.sign + 118} ${y} ${X.settle - 104} ${MAP.y} ${X.settle} ${MAP.y}`;
const ROUTES: Record<Mode, string> = {
  wallet: `M${X.ask} ${MAP.y}H${X.prepare}${lane(MAP.wallet)}H${X.receipt}`,
  grant: `M${X.ask} ${MAP.y}H${X.prepare}${lane(MAP.grant)}H${X.receipt}`,
};

const MODES: { id: Mode; label: string }[] = [
  { id: "grant", label: "Agent grant" },
  { id: "wallet", label: "Wallet review" },
];

type Stop = { id: string; stage: number; x: number; y: number; number: string; title: string; copy: string; mode?: Mode };

const STOPS: Stop[] = [
  { id: "ask", stage: 0, x: X.ask, y: MAP.y, number: "01", title: "Ask", copy: "About any stock, in plain words." },
  { id: "prepare", stage: 1, x: X.prepare, y: MAP.y, number: "02", title: "Prepare", copy: "Oren drafts the order." },
  { id: "grant", stage: 2, x: X.sign, y: MAP.grant, number: "03", title: "Your agent trades", copy: "Oren checks your limits, then signs.", mode: "grant" },
  { id: "wallet", stage: 2, x: X.sign, y: MAP.wallet, number: "03", title: "Or you sign", copy: "Review the order in your wallet.", mode: "wallet" },
  { id: "settle", stage: 3, x: X.settle, y: MAP.y, number: "04", title: "Settle", copy: "It confirms on Solana." },
  { id: "receipt", stage: 4, x: X.receipt, y: MAP.y, number: "05", title: "Receipt", copy: "See it in Activity." },
];

const GRANT_CHECKS = ["Per trade", "24h", "Active"];

const MOVE_MS = 1150;
const REST_MS = 900;
const END_MS = 2600;
const ease = (t: number) => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const pct = (value: number, total: number) => `${(value / total) * 100}%`;

/** What the order says about itself at each stage. */
function ticketStatus(stage: number, mode: Mode) {
  if (stage <= 0) return { label: "Drafting", tone: "idle" as const };
  if (stage === 1) return { label: "Ready", tone: "idle" as const };
  if (stage === 2) return { label: mode === "grant" ? "Signed by your agent" : "Signed by you", tone: "done" as const };
  if (stage === 3) return { label: "Confirming", tone: "busy" as const };
  return { label: "Confirmed", tone: "done" as const };
}

/** The demo order that travels the path: limits stamped for a grant, a signature for wallet review. */
function OrderTicket({ mode, stage, className }: { mode: Mode; stage: number; className?: string }) {
  const status = ticketStatus(stage, mode);
  return <div className={cn("order-ticket w-[216px] rounded-[18px] bg-white p-[12px] text-left", className)} data-mode={mode} data-signed={stage >= 2} data-stage={stage}>
    <div className="flex items-center gap-[8px]">
      <Image alt="" className="rounded-full" height={26} src={stockLogos.NVDA} width={26} />
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-medium leading-[1.2] tracking-[-.02em] text-valley-ink">Buy <span className="font-money tabular-nums">$25</span> NVDA</span>
        <span className="block text-[11px] text-paper-500">via Jupiter</span>
      </span>
      <span className="self-start rounded-full bg-paper-100 px-[6px] py-[1px] font-mono text-[9.5px] uppercase tracking-[.08em] text-paper-400">Demo</span>
    </div>

    <div className="mt-[10px] flex min-h-[24px] items-center border-t border-dashed border-valley-line pt-[9px]">
      {mode === "grant" ? <div className="flex gap-[4px]">
        {GRANT_CHECKS.map((label, index) => <span className="ticket-stamp inline-flex items-center gap-[3px] whitespace-nowrap rounded-full border px-[6px] py-[2px] text-[11px] font-medium" key={label} style={{ "--index": index } as CSSProperties}>
          <Check aria-hidden size={10} strokeWidth={2.8} />{label}
        </span>)}
      </div> : <svg aria-label="Signature" className="ticket-signature h-[24px] w-[120px] overflow-visible" fill="none" role="img" viewBox="0 0 118 26">
        <path d="M3 18c6-9 9-14 12-12s-6 15-3 16 9-15 13-15-3 12 1 12 6-8 9-8 1 8 4 8 6-6 8-6 0 6 3 6c4 0 9-5 13-6 5-1 2 5 6 5 6 0 15-4 22-5 5-1 10-1 14 0" pathLength="1" stroke="#3d3471" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
      </svg>}
    </div>

    <div className="mt-[9px] flex items-center gap-[7px] rounded-[10px] bg-valley-ground px-[9px] py-[6px]" data-tone={status.tone}>
      <span aria-hidden className="ticket-status-dot size-[7px] shrink-0 rounded-full" />
      <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-paper-800">{status.label}</span>
      {status.tone === "busy" ? <span aria-hidden className="ticket-progress h-[3px] w-[38px] overflow-hidden rounded-full bg-black/[.07]"><span className="block h-full w-1/2 rounded-full bg-brand" /></span> : null}
      {stage >= 4 ? <Check aria-hidden className="text-brand-text" size={13} strokeWidth={2.4} /> : null}
    </div>
  </div>;
}

/** How a trade moves: one order in, two ways to sign, one receipt. */
export function TradePath() {
  const root = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const routeRef = useRef<SVGPathElement>(null);
  const agentRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>("grant");
    const [stage, setStage] = useState(0);
  const [run, setRun] = useState(0);
  const [inView, setInView] = useState(false);
  useLandingReveal(root);

  useEffect(() => {
    // Watch the whole panel: on phones the ticket sits above the step list and is what people read.
    const node = panelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: .25 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Carry the order along the chosen route, resting at each stop.
  useEffect(() => {
    const path = routeRef.current;
    if (!path) return;
    const total = path.getTotalLength();
    const signY = mode === "wallet" ? MAP.wallet : MAP.grant;
    // Length along the route at which each stop sits (x only grows along the route).
    const marks = [X.ask, X.prepare, X.sign, X.settle, X.receipt].map((x) => {
      let low = 0;
      let high = total;
      for (let i = 0; i < 22; i++) {
        const mid = (low + high) / 2;
        if (path.getPointAtLength(mid).x < x) low = mid; else high = mid;
      }
      return (low + high) / 2;
    });
    const look = (index: number) => {
      const logo = agentRef.current?.querySelector<HTMLElement>(".oren-logo");
      const stage = stageRef.current;
      if (!logo || !stage) return;
      const next = [X.ask, X.prepare, X.sign, X.settle, X.receipt][index];
      const rect = stage.getBoundingClientRect();
      const y = index === 2 ? signY : MAP.y;
      logo.dispatchEvent(new CustomEvent("oren-look", { detail: next === undefined ? null : { x: rect.left + (next / MAP.width) * rect.width, y: rect.top + (y / MAP.height) * rect.height } }));
    };
    const place = (length: number) => {
      const point = path.getPointAtLength(length);
      path.style.strokeDasharray = `${length} ${total}`;
      const agent = agentRef.current;
      if (agent) {
        agent.style.left = pct(point.x, MAP.width);
        agent.style.top = pct(point.y, MAP.height);
      }
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      place(total);
      const done = setTimeout(() => setStage(4), 0);
      return () => clearTimeout(done);
    }
    if (!inView) return;

    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let leg = 0;
    let start = 0;
    const reset = setTimeout(() => setStage(0), 0);
    place(0);
    const tick = (time: number) => {
      if (!start) start = time;
      const t = Math.min(1, (time - start) / MOVE_MS);
      place(marks[leg] + (marks[leg + 1] - marks[leg]) * ease(t));
      if (t < 1) { frame = requestAnimationFrame(tick); return; }
      leg += 1;
      setStage(leg);
      look(leg + 1);
      start = 0;
      // Signing and confirming are the moments worth reading, so the order rests there longer.
      const rest = leg === 2 || leg === 3 ? REST_MS + 700 : REST_MS;
      if (leg < marks.length - 1) timer = setTimeout(() => { frame = requestAnimationFrame(tick); }, rest);
      else timer = setTimeout(() => setRun((value) => value + 1), END_MS);
    };
    look(1);
    timer = setTimeout(() => { frame = requestAnimationFrame(tick); }, REST_MS);
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); clearTimeout(reset); };
  }, [mode, run, inView]);

  const choose = (next: Mode) => { setMode(next); setRun((value) => value + 1); };

  return <section ref={root} className="reveal-group mx-auto max-w-[1280px] scroll-mt-[96px] px-[48px] pb-[120px] pt-[20px] at-most-1023:px-[32px] at-most-1023:pb-[85px] at-most-700:px-[20px] at-most-700:pb-[65px]" id="how-it-works" aria-labelledby="trade-path-heading">
    <div className="mb-[36px] flex items-end justify-between gap-[30px] at-most-700:mb-[24px] at-most-700:block">
      <div>
        <p className="mb-[16px] font-mono text-[10px] uppercase tracking-[.1em] text-paper-500 at-most-700:mb-[13px] at-most-700:text-[9px]">How it works</p>
        <h2 className="reveal-focus text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" data-reveal="ready" id="trade-path-heading">Your agent trades.<br /><span className="text-paper-500">Within your limits.</span></h2>
      </div>
      <div aria-label="Choose who signs the trade" className="ridge-picker w-fit flex-wrap at-most-700:mt-[20px]" role="group">
        {MODES.map((item) => <button aria-pressed={mode === item.id} className="ridge-chip px-[15px]! py-[8px]! text-[13px]!" key={item.id} onClick={() => choose(item.id)} type="button">{item.id === "grant" ? <ShieldCheck aria-hidden size={13} strokeWidth={2} /> : null}{item.label}</button>)}
        <Link className="ridge-chip px-[13px]! py-[8px]! text-[13px]! text-paper-500!" href="/autonomous"><Lock aria-hidden size={12} strokeWidth={2} />Autonomous<span className="rounded-full bg-brand-soft px-[6px] py-[1px] text-[10.5px] text-brand-text">Waitlist</span></Link>
      </div>
    </div>

    <div className="trade-path reveal-surface relative isolate overflow-hidden rounded-[28px] bg-paper-50 at-most-700:rounded-[22px]" data-mode={mode} data-reveal="ready" ref={panelRef}>
      <Image alt="" aria-hidden className="pointer-events-none -z-2 object-cover at-most-1100:object-[62%_center]" fill sizes="(max-width: 1100px) 220vw, 1184px" src="/landing/valley-fork.webp" />
      <span aria-hidden className="trade-path-veil pointer-events-none absolute inset-0 -z-1" />

      {/* Stacked layout: the order sits on top and updates as the list below plays. */}
      <div className="hidden justify-center px-[20px] pt-[26px] at-most-1100:flex">
        <OrderTicket mode={mode} stage={stage} />
      </div>

      <div className="relative aspect-[1184/600] at-most-1100:aspect-auto at-most-1100:px-[26px] at-most-1100:py-[26px] at-most-700:px-[20px] at-most-700:py-[22px]" ref={stageRef}>
        <svg aria-hidden className="absolute inset-0 size-full at-most-1100:hidden" fill="none" viewBox={`0 0 ${MAP.width} ${MAP.height}`}>
          <defs>
            <linearGradient gradientUnits="userSpaceOnUse" id="trade-path-ink" x1={X.ask} x2={X.receipt} y1="0" y2="0">
              <stop offset="0" stopColor="#afa7ca" /><stop offset=".55" stopColor="#6e5c9c" /><stop offset="1" stopColor="#5d4b89" />
            </linearGradient>
          </defs>
          {MODES.map((item) => <path d={ROUTES[item.id]} key={item.id} stroke="#cfc6dc" strokeDasharray="2 9" strokeLinecap="round" strokeWidth="2" />)}
          <path d={ROUTES[mode]} ref={routeRef} stroke="url(#trade-path-ink)" strokeLinecap="round" strokeWidth="3" />
        </svg>

        <span aria-hidden className="absolute bottom-[50px] left-[31px] top-[50px] hidden w-px bg-lilac-200 at-most-1100:block at-most-700:left-[25px]" />
        <ol className="contents at-most-1100:relative at-most-1100:grid at-most-1100:gap-[12px]">
          {STOPS.map((stop) => {
            const chosen = !stop.mode || stop.mode === mode;
            const reached = chosen && stage >= stop.stage;
            const ModeIcon = stop.mode === "grant" ? ShieldCheck : PenLine;
            const body = <>
              <span className="flex items-center gap-[6px] font-mono text-[10px] tracking-[.06em] text-paper-400">
                {stop.mode ? <ModeIcon aria-hidden className="text-brand-text" size={12} strokeWidth={1.5} /> : null}{stop.number}
              </span>
              <strong className="mt-[1px] block text-[14.5px] font-medium tracking-[-.02em] text-valley-ink">{stop.title}</strong>
              <span className="mt-[2px] block text-pretty text-[12px] leading-[1.5] text-valley-muted">{stop.copy}</span>
            </>;
            // Every label hangs below its dot, clear of the ticket riding above the line.
            const card = cn(
              "trade-path-card absolute block rounded-[14px] px-[12px] py-[9px] transition-[background-color,box-shadow,opacity] duration-500",
              stop.mode ? "left-[14px] top-[12px] w-[200px]" : "left-0 top-[20px] w-[176px] -translate-x-1/2 text-center [&>span:first-child]:justify-center",
              "at-most-1100:static at-most-1100:w-auto at-most-1100:translate-x-0 at-most-1100:translate-y-0 at-most-1100:text-left at-most-1100:[&>span:first-child]:justify-start",
            );
            return <li className="absolute left-(--x) top-(--y) size-0 at-most-1100:relative at-most-1100:left-auto at-most-1100:top-auto at-most-1100:size-auto at-most-1100:pl-[30px]" data-chosen={chosen} data-current={chosen && stage === stop.stage} data-reached={reached} key={stop.id} style={{ "--x": pct(stop.x, MAP.width), "--y": pct(stop.y, MAP.height) } as CSSProperties}>
              <span aria-hidden className="trade-path-dot absolute left-0 top-0 size-[13px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors duration-500 at-most-1100:left-[-1px] at-most-1100:top-[22px] at-most-1100:translate-x-0 at-most-1100:translate-y-0" />
              {stop.mode
                ? <button aria-pressed={stop.mode === mode} className={cn(card, "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) at-most-1100:w-full")} onClick={() => choose(stop.mode!)} type="button">{body}</button>
                : <div className={card}>{body}</div>}
            </li>;
          })}
        </ol>

        {/* The mascot carries the order: it walks the line and the ticket rides above it. */}
        <div className="trade-path-agent pointer-events-none absolute z-2 at-most-1100:hidden" ref={agentRef} style={{ left: pct(X.ask, MAP.width), top: pct(MAP.y, MAP.height) }}>
          <div className="absolute bottom-[30px] left-1/2 -translate-x-1/2">
            <OrderTicket mode={mode} stage={stage} />
            <span aria-hidden className="absolute -bottom-[10px] left-1/2 h-[16px] w-px -translate-x-1/2 bg-[linear-gradient(to_bottom,rgb(110_92_156/.55),rgb(110_92_156/0))]" />
          </div>
          <span aria-hidden className="absolute left-1/2 top-[30px] h-[7px] w-[34px] -translate-x-1/2 rounded-[50%] bg-[#3a3045] opacity-[.18] blur-[3px]" />
          <OrenLogo className="size-[42px]!" interactive size={42} />
        </div>
      </div>
    </div>

    <div className="mt-[26px] flex flex-wrap items-center justify-between gap-x-[32px] gap-y-[10px]">
      <p className="max-w-[560px] text-pretty text-[13px] leading-[1.6] text-valley-muted">{mode === "grant" ? "Your grant sets a per-trade and a 24-hour limit. Revoke it anytime." : "Without a grant, nothing is signed until you approve it."}</p>
      <Link className="text-sm text-brand-text underline underline-offset-4" href={NVIDIA_GUIDE_PATH}>Walk through a Nvidia trade</Link>
      <Link className="inline-flex min-h-[40px] items-center gap-[7px] text-[13px] font-medium text-brand-text underline-offset-4 hover:underline focus-visible:rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)" href="/agents">Set up your agent <ArrowUpRight aria-hidden size={15} strokeWidth={1.5} /></Link>
    </div>
  </section>;
}
