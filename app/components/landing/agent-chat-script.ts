// Shared scroll timeline for research and order preparation in both demo modes.

export const GREETING = "Which stock should we look at?";
export const REPLY = "Yes, draft it";
export const AMOUNTS = [50, 100, 250] as const;
export const DEFAULT_AMOUNT = 100;

export const STEPS = [
  { title: "Ask", text: "About any stock, in plain words." },
  { title: "Research", text: "Oren reads the chart and its signals." },
  { title: "Prepare", text: "See the amount and the order details." },
  { title: "Execute", text: "Follow the trade through to a receipt." },
] as const;

const TYPE_CPS = 32;
const STREAM_CPS = 75;
const ms = (chars: number, cps: number) => Math.round((chars / cps) * 1000);

export type ChatTexts = { question: string; answer: string; offer: string; reply?: string };

/** Moments on the timeline, in ms. Each chapter ends at the next chapter's start. */
export function chatTimeline({ question, answer, offer, reply = REPLY }: ChatTexts) {
  const typeQuestion = 500;
  const sendQuestion = typeQuestion + ms(question.length, TYPE_CPS) + 250;
  const askEnd = sendQuestion + 200;
  const receipt1 = askEnd + 150;
  const receipt2 = receipt1 + 600;
  const answerStart = receipt2 + 650;
  const answerEnd = answerStart + ms(answer.length, STREAM_CPS);
  const chart = answerStart + Math.round((answerEnd - answerStart) * 0.55);
  const chips = answerEnd + 150;
  const researchEnd = chips + 450;
  const offerStart = researchEnd + 250;
  const offerEnd = offerStart + ms(offer.length, STREAM_CPS);
  const typeReply = offerEnd + 450;
  const sendReply = reply ? typeReply + ms(reply.length, TYPE_CPS) + 250 : offerEnd;
  const draft = sendReply + 900;
  const proposeEnd = draft + 300;
  return {
    typeQuestion, sendQuestion, receipt1, receipt2, answerStart, answerEnd, chart, chips,
    offerStart, offerEnd, typeReply, sendReply, draft,
    chapterEnds: [askEnd, researchEnd, proposeEnd, proposeEnd] as const,
  };
}

export type ChatTimeline = ReturnType<typeof chatTimeline>;

const share = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / Math.max(1, to - from)));
const typed = (text: string, part: number) => text.slice(0, Math.round(text.length * part));

/** Everything visible at playhead `t`. */
export function chatView(t: number, line: ChatTimeline, texts: ChatTexts) {
  const asked = t >= line.sendQuestion;
  const replied = t >= line.sendReply;
  const receipts = [
    { label: "receipt1", shown: t >= line.receipt1, done: t >= line.receipt1 + 550 },
    { label: "receipt2", shown: t >= line.receipt2, done: t >= line.receipt2 + 550 },
  ];
  return {
    welcome: !asked,
    composer: !asked
      ? typed(texts.question, share(t, line.typeQuestion, line.sendQuestion - 250))
      : t >= line.offerEnd && !replied ? typed(texts.reply ?? REPLY, share(t, line.typeReply, line.sendReply - 250)) : "",
    asked,
    receipts,
    receiptsFolded: t >= line.chips + 300,
    answerChars: Math.round(texts.answer.length * share(t, line.answerStart, line.answerEnd)),
    chart: t >= line.chart,
    chips: t >= line.chips,
    offerChars: Math.round(texts.offer.length * share(t, line.offerStart, line.offerEnd)),
    replied,
    drafting: replied && t < line.draft,
    draft: t >= line.draft,
    thinking: (asked && t < line.answerStart) || (replied && t < line.draft),
  };
}

/** How far through each chapter the playhead is, for the step list's progress bars. */
export function chapterProgress(t: number, line: ChatTimeline) {
  const starts = [0, ...line.chapterEnds.slice(0, 3)];
  return line.chapterEnds.map((end, i) => (i === 3 ? (t >= end ? 1 : 0) : share(t, starts[i], end)));
}

// ── Data ──────────────────────────────────────────────────────────────────────────────────────────

export type StockInput = {
  id: string;
  ticker: string;
  name: string;
  price: number;
  change24h: number;
  closes: number[];
  source: string;
  retrievedAt: string;
  analysis?: {
    opportunityScore?: number;
    regime?: "uptrend" | "downtrend" | "range";
    momentum7d?: number;
    volatility30d?: number;
  };
};

export type Offer = { kind: "market" } | { kind: "limit"; price: number; days: number };

export type ChatStock = StockInput & {
  sample: boolean;
  question: string;
  answer: string;
  offer: Offer;
  offerText: string;
  chips: string[];
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const pct = (value: number, signed = true) => `${signed && value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}%`;
export const money = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const TREND = { uptrend: "an uptrend", downtrend: "a downtrend", range: "a sideways range" } as const;

/** True when a stock has enough real data to talk about. */
export function usable(input: StockInput) {
  return finite(input.price) && input.price > 0 && finite(input.change24h) && input.closes.length >= 2 && input.closes.every(finite);
}

/**
 * The answer, chips and offer for one stock, from its real data only. In a downtrend Oren offers a
 * limit buy at the period's lowest close (unless it already trades there); otherwise a plain buy.
 */
export function chatStock(input: StockInput, sample = false): ChatStock {
  const { analysis } = input;
  const regime = analysis?.regime;
  const parts = [`${input.name} is ${input.change24h >= 0 ? "up" : "down"} ${pct(Math.abs(input.change24h), false)} over 24 hours.`];
  if (regime && regime in TREND) parts.push(`On the daily chart it's in ${TREND[regime]}.`);
  if (finite(analysis?.volatility30d)) parts.push(`Daily-return volatility over 30 days is ${pct(analysis.volatility30d, false)}.`);
  const chips = [
    finite(analysis?.opportunityScore) ? `Oren score ${Math.round(analysis.opportunityScore)}/100` : null,
    regime ? `Trend: ${regime === "range" ? "sideways" : regime.replace("trend", "")}` : null,
    finite(analysis?.momentum7d) ? `7-day momentum ${pct(analysis.momentum7d)}` : null,
  ].filter((chip): chip is string => Boolean(chip));
  if (sample) chips.unshift("Sample data");

  const low = Math.min(...input.closes);
  const offer: Offer = regime === "downtrend" && input.closes.length >= 10 && low < input.price * 0.99
    ? { kind: "limit", price: low, days: input.closes.length }
    : { kind: "market" };
  const offerText = offer.kind === "limit"
    ? `Want me to draft a limit buy at ${money(offer.price)}, its lowest close in ${offer.days} trading days? You'd review it first.`
    : `Want me to draft a $${DEFAULT_AMOUNT} buy for your review?`;

  const answer = (sample ? `In this sample, ${parts.join(" ")}` : parts.join(" ")).trim();
  return { ...input, sample, question: `What's happening with ${input.name}?`, answer, offer, offerText, chips };
}

/** The order the wallet sees: what you pay, what you get (estimated), and at what price. */
export function orderPreview(stock: ChatStock, amount: number) {
  const price = stock.offer.kind === "limit" ? stock.offer.price : stock.price;
  return { price, shares: amount / price, limit: stock.offer.kind === "limit" };
}

// Fixed sample values, labelled as a sample wherever they show.
export const SAMPLE_STOCK: StockInput = {
  id: "nvidia",
  ticker: "NVDA",
  name: "NVIDIA",
  price: 186.42,
  change24h: 3.28,
  closes: [169.8, 171.2, 170.6, 172.4, 173.8, 172.9, 171.6, 169.2, 170.4, 172.5, 174.8, 175.7, 176.3, 178.6, 180.2, 179.5, 181.2, 183.4, 184.5, 182.9, 184.6, 186.42],
  source: "Sample",
  retrievedAt: "",
  analysis: { regime: "uptrend" },
};

/** A sparkline path in a 240 x 64 box, scaled to the prices' own range. */
export function sparkline(prices: readonly number[], width = 240, height = 64) {
  const values = prices.filter(Number.isFinite);
  if (values.length < 2) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  return values.map((value, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * width).toFixed(1)} ${(height - 4 - ((value - min) / range) * (height - 8)).toFixed(1)}`).join("");
}
