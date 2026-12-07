"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUp, ArrowUpRight, Check, ChevronDown, Loader2, ShieldCheck, Wallet } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { OrenLogo } from "@/components/brand/oren-logo";
import { queryKeys } from "@/lib/query/keys";
import { formatRelativeTime } from "@/components/ui/utils";
import { getLandingSnapshot, getStockAnalysis, getStockCharts } from "@/services/market-service";
import { stockLogos } from "./stock-logos";
import {
  AMOUNTS, DEFAULT_AMOUNT, GREETING, REPLY, SAMPLE_STOCK, STEPS,
  chapterProgress, chatStock, chatTimeline, chatView, money, orderPreview, sparkline, usable,
  type ChatStock, type StockInput,
} from "./agent-chat-script";

const STOCKS = [
  { id: "nvidia", ticker: "NVDA", name: "NVIDIA", logo: stockLogos.NVDA },
  { id: "apple", ticker: "AAPL", name: "Apple", logo: stockLogos.AAPL },
  { id: "tesla", ticker: "TSLA", name: "Tesla", logo: stockLogos.TSLA },
] as const;
const logoFor = (id: string) => STOCKS.find((stock) => stock.id === id)?.logo ?? stockLogos.NVDA;
// Reserve the last stretch for the receipt or wallet review.
const GRANT_DRAFT_AT = 0.78;
const GRANT_RECEIPT_AT = 0.93;
const WALLET_DRAFT_AT = 0.9;
const NEXT_PROMPTS = ["Set a limit buy for Apple", "What moved Tesla today?", "How is my portfolio doing?"];

type Approval = "waiting" | "sheet" | "signing" | "submitted" | "confirmed" | "done" | "rejected";

/** Real data for the three stocks: the landing snapshot plus each stock's chart and analysis. */
async function loadChatStocks(signal: AbortSignal): Promise<ChatStock[]> {
  const others = ["apple", "tesla"];
  const [snapshotResult, chartsResult, ...analysisResults] = await Promise.allSettled([
    getLandingSnapshot(signal),
    getStockCharts(others, "1M", signal, "1D"),
    ...others.map((id) => getStockAnalysis(id, signal)),
  ]);
  const snapshot = snapshotResult.status === "fulfilled" ? snapshotResult.value : undefined;
  const charts = chartsResult.status === "fulfilled" ? chartsResult.value : {};
  const inputs: StockInput[] = [];
  for (const meta of STOCKS) {
    const live = snapshot?.data.stocks.find((stock) => stock.ticker === meta.ticker);
    if (!snapshot || !live) continue;
    const isNvidia = meta.id === "nvidia";
    const analysisResult = isNvidia ? undefined : analysisResults[others.indexOf(meta.id)];
    const analysis = isNvidia ? snapshot.data.analysis : analysisResult?.status === "fulfilled" ? analysisResult.value : undefined;
    const closes = isNvidia
      ? snapshot.data.candles.map((candle) => candle.close)
      : (charts[meta.id]?.candles ?? []).slice(-24).map((candle) => candle.close);
    inputs.push({
      id: meta.id,
      ticker: meta.ticker,
      name: meta.name,
      price: live.price,
      change24h: live.priceChange24h,
      closes,
      source: snapshot.data.source,
      retrievedAt: snapshot.retrievedAt,
      analysis: analysis && {
        opportunityScore: analysis.opportunityScore,
        regime: analysis.technicalBrief?.regime,
        momentum7d: analysis.signals?.momentum7d,
        volatility30d: analysis.signals?.volatility30d,
      },
    });
  }
  const ready = inputs.filter(usable).map((input) => chatStock(input));
  // Any missing piece falls back to the sample stock, so the demo always plays.
  return ready.length ? ready : [chatStock(SAMPLE_STOCK, true)];
}

function useChatStocks() {
  const { data } = useQuery({
    queryKey: queryKeys.landing.chatStocks(),
    queryFn: ({ signal }) => loadChatStocks(signal),
    staleTime: 60_000,
  });
  return data ?? null;
}

/**
 * One conversation with Oren, scrubbed by scroll: typing, research and the drafted trade follow the
 * scroll position. A simulated grant trade completes on scroll. Wallet review takes a click.
 */
export function AgentChatDemo() {
  const sectionRef = useRef<HTMLElement>(null);
  const stocks = useChatStocks();
  const [automatic, setAutomatic] = useState(true);
  const [selected, setSelected] = useState("nvidia");
  const [scroll, setScroll] = useState(0);
  const [staticStep, setStaticStep] = useState(3);
  const [still, setStill] = useState(false);
  const [approval, setApproval] = useState<Approval>("waiting");
  const [amount, setAmount] = useState<number>(DEFAULT_AMOUNT);
  const [amountsOpen, setAmountsOpen] = useState(false);
  const [receiptsOpen, setReceiptsOpen] = useState(false);
  const [promptIndex, setPromptIndex] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const stock = stocks?.find((item) => item.id === selected) ?? stocks?.[0] ?? null;
  const texts = useMemo(() => {
    if (!stock) return { question: "", answer: "", offer: "", reply: "" };
    if (automatic) return {
      question: `Check ${stock.ticker} and buy $25 using my trading grant.`,
      answer: stock.answer,
      offer: `Preparing a $25 USDC market buy of ${stock.ticker} through Jupiter. Checking your grant before signing.`,
      reply: "",
    };
    return { question: stock.question, answer: stock.answer, offer: stock.offerText, reply: REPLY };
  }, [stock, automatic]);
  const line = useMemo(() => chatTimeline(texts), [texts]);
  // With reduced motion, the same chapter buttons select a static scene.
  const end = line.chapterEnds[2];
  const scrubEnd = automatic ? GRANT_DRAFT_AT : WALLET_DRAFT_AT;
  const staticPlayhead = [0, line.chapterEnds[1] - 1, end - 1, end][staticStep];
  const position = still ? staticPlayhead : Math.min(end, (scroll / scrubEnd) * end);
  const playhead = stock ? position : 0;
  const chapter = playhead < line.chapterEnds[0] ? 0 : playhead < line.chapterEnds[1] ? 1 : playhead < end ? 2 : 3;
  const view = chatView(playhead, line, texts);
  const progress = chapterProgress(playhead, line);
  const order = stock && !automatic ? orderPreview(stock, amount) : null;

  // Scroll position through the pinned section drives the conversation.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rect = section.getBoundingClientRect();
      const travel = section.offsetHeight - window.innerHeight;
      const next = travel > 0 ? Math.min(1, Math.max(0, -rect.top / travel)) : 1;
      setScroll((value) => (Math.abs(value - next) > 0.001 || next === 0 || next === 1 ? next : value));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const onMotion = () => { setStill(media.matches); measure(); };
    onMotion();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    media.addEventListener("change", onMotion);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      media.removeEventListener("change", onMotion);
    };
  }, []);

  // After approval, the composer suggests what to ask next.
  useEffect(() => {
    if (approval !== "done" || still) return;
    const timer = setInterval(() => setPromptIndex((value) => (value + 1) % NEXT_PROMPTS.length), 2600);
    return () => clearInterval(timer);
  }, [approval, still]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (delay: number, fn: () => void) => timers.current.push(setTimeout(fn, delay));

  const choose = (id: string) => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setSelected(id);
    setApproval("waiting");
    setAmount(DEFAULT_AMOUNT);
    setAmountsOpen(false);
    setReceiptsOpen(false);
  };
  const sign = () => {
    setApproval("signing");
    later(1000, () => setApproval("submitted"));
    later(2200, () => setApproval("confirmed"));
    later(3600, () => setApproval("done"));
  };
  const reject = () => {
    setApproval("rejected");
    later(1800, () => setApproval("waiting"));
  };
  const jumpTo = (index: number) => {
    if (still) {
      setStaticStep(index);
      return;
    }
    const section = sectionRef.current;
    if (!section) return;
    const travel = section.offsetHeight - window.innerHeight;
    const at = [0, line.chapterEnds[0] + 1, line.chapterEnds[1] + 1, end][index];
    const fraction = automatic && index === 3 ? GRANT_RECEIPT_AT : (at / end) * scrubEnd;
    window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY + travel * fraction + 2, behavior: "smooth" });
  };

  const executed = automatic && view.draft && (still ? staticStep === 3 : scroll >= GRANT_RECEIPT_AT);
  const shown: Approval = automatic ? (executed ? "done" : "waiting") : view.draft ? approval : "waiting";
  const stepDone = (index: number) => (index === 3 ? shown === "done" : progress[index] >= 1);
  const firstOpen = [0, 1, 2, 3].find((index) => !stepDone(index)) ?? 3;
  const activeStep = Math.min(chapter, firstOpen);
  const walletOpen = shown === "sheet" || shown === "signing" || shown === "submitted" || shown === "confirmed";
  const mood = view.thinking ? "thinking" : shown === "confirmed" || shown === "done" ? "success" : "idle";
  const source = stock && !stock.sample ? `${stock.source} · ${formatRelativeTime(stock.retrievedAt, "en")}` : "Sample data";
  const down = (stock?.change24h ?? 0) < 0;
  const limit = stock?.offer.kind === "limit" ? stock.offer : null;

  return (
    <section aria-labelledby="chat-heading" className="chat-section" id="product" data-still={still ? "true" : "false"} ref={sectionRef}>
      <div className="chat-sticky">
        <div className="chat-intro">
          <h2 className="text-[clamp(2rem,3.4vw,3.1rem)] font-medium leading-[1.02] tracking-[-.05em] text-balance" id="chat-heading">
            From a question<span className="block text-valley-muted">to a trade.</span>
          </h2>
          <p className="mt-4 max-w-[32ch] text-sm leading-relaxed text-valley-muted at-most-767:hidden">
            Follow a connected agent trading within your limits, or try signing the order yourself.
          </p>
          <ol aria-label="How it works" className="chat-steps">
            {STEPS.map((item, index) => (
              <li data-state={stepDone(index) ? "done" : index === activeStep ? "active" : "next"} key={item.title}>
                <button onClick={() => jumpTo(index)} type="button">
                  <span aria-hidden className="chat-step-mark">{stepDone(index) ? <Check className="size-[12px]" strokeWidth={2.6} /> : index + 1}</span>
                  <span className="min-w-0">
                    <strong>{index === 3 && !automatic ? "Approve" : item.title}</strong>
                    <span className="chat-step-text">{index === 3 && !automatic ? "Review the draft in your wallet." : item.text}</span>
                    <span aria-hidden className="chat-step-bar"><span style={{ width: `${Math.round((index === 3 ? (shown === "done" ? 1 : 0) : progress[index]) * 100)}%` }} /></span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>

        <div className="chat-frame">
          <Image alt="" className="object-cover object-center" fill sizes="(max-width: 767px) 100vw, 780px" src="/landing/valley-watergate.webp" />
          <div className="chat-panel">
            <div className="chat-head">
              <OrenLogo className="size-[28px]!" size={28} state={mood} />
              <strong>Oren</strong>
              <div aria-label="Demo trading mode" role="group" className="ml-auto flex gap-0.5 rounded-full border border-valley-line bg-valley-ground p-0.5">
                {["Agent grant", "Wallet review"].map((label, index) => (
                  <button aria-pressed={automatic === (index === 0)} className="rounded-full px-2.5 py-1.5 text-[11px] font-medium text-valley-muted aria-pressed:bg-white aria-pressed:text-valley-ink aria-pressed:shadow-sm focus-visible:outline-brand" key={label}
                    onClick={() => { if (automatic !== (index === 0)) { choose(selected); setAutomatic(index === 0); } }} type="button">{label}</button>
                ))}
              </div>
            </div>

            <div className="chat-log" data-welcome={view.welcome ? "true" : "false"}>
              {view.welcome ? (
                <div className="chat-welcome chat-in">
                  <OrenLogo className="size-[52px]!" interactive size={52} />
                  <p className="mt-[12px] text-[16px] font-medium tracking-[-.02em] text-valley-ink">{GREETING}</p>
                  <p className="mt-1 text-xs text-valley-muted">{automatic ? "Demo grant · $25 per buy · expires in 1 hour" : "Demo wallet · you sign each order"}</p>
                  <div aria-label="Pick a stock" className="mt-[14px] flex flex-wrap justify-center gap-[6px]" role="group">
                    {STOCKS.map((meta) => {
                      const data = stocks?.find((item) => item.id === meta.id);
                      return (
                        <button aria-pressed={stock?.id === meta.id} className="chat-pick" disabled={!data} key={meta.id} onClick={() => choose(meta.id)} type="button">
                          <Image alt="" className="rounded-full" height={18} src={meta.logo} width={18} />
                          {meta.ticker}
                          {data && !data.sample ? <span className={`font-money tabular-nums ${data.change24h < 0 ? "text-negative" : "text-positive"}`}>{data.change24h < 0 ? "−" : "+"}{Math.abs(data.change24h).toFixed(2)}%</span> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {view.asked && stock ? <p className="chat-user">{texts.question}</p> : null}

              {view.asked && stock && view.receipts[0].shown ? (
                view.receiptsFolded && !receiptsOpen ? (
                  <button className="chat-receipts-fold" onClick={() => setReceiptsOpen(true)} type="button">
                    <Check aria-hidden className="size-[12px]" strokeWidth={2.6} />2 checks · {source}<ChevronDown aria-hidden className="size-[13px]" strokeWidth={2} />
                  </button>
                ) : (
                  <ul className="chat-receipts">
                    <Receipt done={view.receipts[0].done} label={`Read ${stock.closes.length} daily closes · ${stock.sample ? "Sample" : stock.source}`} />
                    {view.receipts[1].shown ? <Receipt done={view.receipts[1].done} label="Checked trend, momentum and volatility" /> : null}
                  </ul>
                )
              ) : null}

              {stock && view.answerChars > 0 ? (
                <div className="chat-oren">
                  <p>{stock.answer.slice(0, view.answerChars)}</p>
                  {view.chart ? (
                    <div className="chat-card chat-in">
                      <div className="flex items-center gap-[8px]">
                        <Image alt="" className="rounded-full" height={20} src={logoFor(stock.id)} width={20} />
                        <span className="text-[12.5px] font-medium text-valley-ink">{stock.ticker}</span>
                        <span className="ml-auto font-money text-[13px] tabular-nums text-valley-ink">{money(stock.price)}</span>
                        <span className={`font-money text-[12px] tabular-nums ${down ? "text-negative" : "text-positive"}`}>{down ? "−" : "+"}{Math.abs(stock.change24h).toFixed(2)}%</span>
                      </div>
                      <svg aria-label={`${stock.name} daily closes`} className="mt-[8px] h-[50px] w-full" preserveAspectRatio="none" role="img" viewBox="0 0 240 64">
                        <path className="chat-spark" d={sparkline(stock.closes)} />
                      </svg>
                      <p className="mt-[4px] text-[10.5px] text-paper-400">Daily closes · {source}</p>
                    </div>
                  ) : null}
                  {view.chips ? (
                    <div className="mt-[8px] flex flex-wrap gap-[6px] chat-in">
                      {stock.chips.map((chip) => <span className="chat-chip" key={chip}>{chip}</span>)}
                    </div>
                  ) : null}
                  {view.offerChars > 0 ? <p className="mt-[10px]">{texts.offer.slice(0, view.offerChars)}</p> : null}
                </div>
              ) : null}

              {view.replied && texts.reply ? <p className="chat-user chat-in">{texts.reply}</p> : null}

              {automatic && stock && view.draft ? (
                <div className="chat-card chat-in" aria-live="polite">
                  <div className="flex items-center gap-2 text-xs text-brand-text"><ShieldCheck aria-hidden size={16} />Demo · active agent grant</div>
                  <div className="my-3 flex items-center gap-2">
                    <Image alt="" className="rounded-full" height={24} width={24} src={logoFor(stock.id)} />
                    <strong className="font-medium">{executed ? "Bought" : "Buying"} $25 of {stock.ticker}</strong>
                  </div>
                  <dl className="grid gap-1 border-y border-valley-line py-2 text-xs">
                    <div className="flex justify-between"><dt>Buy limit</dt><dd>$25 per trade</dd></div>
                    <div className="flex justify-between"><dt>Route</dt><dd>Jupiter · Solana</dd></div>
                    <div className="flex justify-between"><dt>Grant expires</dt><dd>In 1 hour</dd></div>
                  </dl>
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-brand-text"><Check aria-hidden size={14} />{executed ? "Simulated trade confirmed" : "Within your grant limits"}</p>
                </div>
              ) : null}
              {!automatic && stock && order && view.draft ? (
                <div className="chat-card chat-draft chat-in" data-approval={shown}>
                  <div className="flex items-center gap-[8px]">
                    <Image alt="" className="rounded-full" height={22} src={logoFor(stock.id)} width={22} />
                    <span className="text-[14px] font-medium text-valley-ink">{limit ? `Limit buy ${stock.name}` : `Buy ${stock.name}`}</span>
                    <span className="chat-needs">{shown === "done" ? "Approved" : "Needs your OK"}</span>
                  </div>
                  <dl className="mt-[10px] grid gap-[5px] text-[12.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-paper-500">You pay</dt>
                      <dd className="flex items-center gap-[8px]">
                        <span className="font-money tabular-nums">${amount} USDC</span>
                        {shown === "waiting" ? <button className="chat-link" onClick={() => setAmountsOpen((value) => !value)} type="button">Change</button> : null}
                      </dd>
                    </div>
                    {amountsOpen && shown === "waiting" ? (
                      <div aria-label="Amount" className="flex justify-end gap-[4px]" role="group">
                        {AMOUNTS.map((value) => (
                          <button aria-pressed={amount === value} className="chat-amount" key={value} onClick={() => { setAmount(value); setAmountsOpen(false); }} type="button">${value}</button>
                        ))}
                      </div>
                    ) : null}
                    <div className="flex justify-between"><dt className="text-paper-500">You get</dt><dd className="font-money tabular-nums">≈ {order.shares.toFixed(4)} {stock.ticker}</dd></div>
                    {limit ? <div className="flex justify-between"><dt className="text-paper-500">Fills at</dt><dd className="font-money tabular-nums">{money(limit.price)} or lower</dd></div> : null}
                    <div className="flex justify-between"><dt className="text-paper-500">Network</dt><dd>Solana</dd></div>
                  </dl>
                  {shown === "waiting" || shown === "rejected" ? (
                    <>
                      <p className="mt-[10px] text-[11.5px] text-paper-500">{shown === "rejected" ? "Rejected. Nothing moved." : "Review this draft in the demo wallet."}</p>
                      <button className="chat-approve" disabled={shown === "rejected"} onClick={() => setApproval("sheet")} type="button">
                        <Wallet aria-hidden className="size-[14px]" strokeWidth={1.5} />Approve in wallet
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}

              {!automatic && shown === "done" && stock ? (
                <p className="chat-oren chat-in">{limit ? "Your order is set. It only fills at your price." : "Your demo buy is confirmed."}</p>
              ) : null}

              {view.drafting ? <p className="chat-status"><span aria-hidden className="chat-status-dot" />Drafting the trade</p> : null}
            </div>

            {!automatic && stock && order ? (
              <div aria-hidden={!walletOpen} className="chat-wallet" data-open={walletOpen ? "true" : "false"} inert={!walletOpen}>
                <div className="flex items-center gap-[8px] text-[13px] font-medium text-valley-ink">
                  <Wallet aria-hidden className="size-[16px]" strokeWidth={1.5} />Your wallet
                  <span className="ml-auto text-[11px] font-normal text-paper-500">Demo · nothing is sent</span>
                </div>
                <dl className="mt-[12px] grid gap-[6px] text-[12.5px]">
                  <div className="flex justify-between"><dt className="text-paper-500">{limit ? "Sets aside" : "You pay"}</dt><dd className="font-money tabular-nums">{amount} USDC</dd></div>
                  <div className="flex justify-between"><dt className="text-paper-500">You get</dt><dd className="font-money tabular-nums">≈ {order.shares.toFixed(4)} {stock.ticker}</dd></div>
                  <div className="flex justify-between"><dt className="text-paper-500">Network</dt><dd>Solana</dd></div>
                </dl>
                {shown === "sheet" ? (
                  <div className="mt-[14px] grid grid-cols-2 gap-[8px]">
                    <button className="chat-reject" onClick={reject} type="button">Reject</button>
                    <button className="chat-sign" onClick={sign} type="button">Sign</button>
                  </div>
                ) : (
                  <ol className="mt-[14px] grid gap-[6px] text-[12.5px]">
                    <WalletStep done={approval !== "signing"} label={shown === "signing" ? "Signing in your wallet" : "Signed"} />
                    <WalletStep done={shown === "confirmed"} label={shown === "confirmed" ? (limit ? "Order placed on Solana" : "Confirmed on Solana") : "Submitted · confirming"} waiting={shown === "signing"} />
                  </ol>
                )}
              </div>
            ) : null}

            <div className="chat-composer" data-live={shown === "done" ? "true" : "false"}>
              <span className={view.composer ? "text-valley-ink" : "text-paper-400"}>
                {shown === "done" ? (automatic ? "Ask about another stock" : NEXT_PROMPTS[promptIndex]) : view.composer || "Ask Oren about any stock"}
                {view.composer ? <span aria-hidden className="chat-caret" /> : null}
              </span>
              {shown === "done" ? (
                <Link className="chat-ask" href="/app">Ask for real<ArrowUpRight aria-hidden className="size-[14px]" strokeWidth={2} /></Link>
              ) : (
                <span aria-hidden className="chat-send" data-ready={view.composer ? "true" : "false"}><ArrowUp className="size-[15px]" strokeWidth={2.2} /></span>
              )}
            </div>
            {shown === "done" && stocks && stocks.length > 1 ? (
              <div className="chat-try">
                Try another:
                {STOCKS.filter((meta) => meta.id !== stock?.id && stocks?.some((item) => item.id === meta.id)).map((meta) => (
                  <button key={meta.id} onClick={() => { choose(meta.id); jumpTo(0); }} type="button">{meta.ticker}</button>
                ))}
              </div>
            ) : null}
            <p aria-live="polite" className="sr-only">
              {shown === "sheet" ? "Wallet open. Review, then sign or reject." : shown === "confirmed" ? "Confirmed. This was a preview; nothing was sent." : shown === "rejected" ? "Rejected. Nothing moved." : ""}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Receipt({ label, done }: { label: string; done: boolean }) {
  return (
    <li className="flex items-center gap-[8px] chat-in">
      <span className={`grid size-[16px] place-items-center rounded-full ${done ? "bg-brand-soft text-brand-text" : "text-brand"}`}>
        {done ? <Check aria-hidden className="size-[10px]" strokeWidth={2.8} /> : <Loader2 aria-hidden className="size-[12px] animate-spin" strokeWidth={2.2} />}
      </span>
      <span className={done ? "text-paper-700" : "text-brand-text"}>{label}</span>
    </li>
  );
}

function WalletStep({ label, done, waiting = false }: { label: string; done: boolean; waiting?: boolean }) {
  return (
    <li className="flex items-center gap-[8px]">
      <span className={`grid size-[17px] place-items-center rounded-full ${done ? "bg-valley-ink text-white" : "bg-paper-200 text-paper-500"}`}>
        {done ? <Check aria-hidden className="size-[10px]" strokeWidth={2.8} /> : waiting ? null : <Loader2 aria-hidden className="size-[10px] animate-spin" strokeWidth={2.4} />}
      </span>
      <span className={done ? "text-valley-ink" : "text-paper-500"}>{label}</span>
    </li>
  );
}
