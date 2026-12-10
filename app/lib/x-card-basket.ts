import { ApiError } from "@/services/api-client";
import type { BasketAllocation, BasketResponse, MarketSession, UsMarketSessionState } from "@/types";
import type { CreateXCardBasketResponse, XCard, XCardBasketDropped, XCardPick } from "@/types/x-card";

/**
 * The X card basket sheet's decisions as plain functions: the split to show, the
 * preview amounts, what blocks the order, and how the API's answer is read. The
 * preview is only a guide: the server computes the real split and amounts.
 */

/** Each stock needs at least this much, as the API's `MIN_BASKET_LEG_USD`. */
export const MIN_BASKET_LEG_USD = 1;
export const BASKET_AMOUNT_PRESETS = [10, 25, 50, 100] as const;
export const DEFAULT_BASKET_AMOUNT = "25";

export interface BasketPlanRow {
  pick: XCardPick;
  /** The card's weight for this stock, in percent of the whole card. */
  weightPercent: number;
  reason?: string;
}

export interface BasketPlanView {
  /** "ai" when the weights come from the card's posts; "equal" for an even split. */
  source: "ai" | "equal";
  rows: BasketPlanRow[];
}

/** The card's stored split, or an even one when the card has none (made before baskets) or it doesn't cover every stock. */
export function basketPlan(card: Pick<XCard, "picks" | "basket">): BasketPlanView {
  const weights = new Map(card.basket?.weights.map((weight) => [weight.assetId, weight]));
  if (card.basket && card.picks.length > 0 && card.picks.every((pick) => weights.has(pick.assetId))) {
    return {
      source: card.basket.source,
      rows: card.picks.map((pick) => {
        const weight = weights.get(pick.assetId);
        return { pick, weightPercent: weight?.weightPercent ?? 0, ...(weight?.reason ? { reason: weight.reason } : {}) };
      }),
    };
  }
  return { source: "equal", rows: card.picks.map((pick) => ({ pick, weightPercent: 100 / Math.max(1, card.picks.length) })) };
}

/** Splits `total` whole units in proportion to `weights`, largest remainder first, so the parts add up to `total` exactly. */
export function apportion(weights: readonly number[], total: number): number[] {
  const sum = weights.reduce((acc, weight) => acc + Math.max(0, weight), 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const exact = weights.map((weight) => (Math.max(0, weight) / sum) * total);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((acc, part) => acc + part, 0);
  const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    parts[index] += 1;
    left -= 1;
  }
  return parts;
}

export interface BasketPreviewRow {
  assetId: string;
  kept: boolean;
  /** Whole percent of the kept stocks; undefined when the stock is left out. */
  weightPercent?: number;
  /** A guide in USD; undefined when the stock is left out or the amount isn't valid. */
  amountUsd?: number;
}

/**
 * The client-side preview: weights renormalised over the kept stocks, and the amount
 * split in cents. The server computes the real split (and the $1 floor per stock).
 */
export function previewSplit(rows: readonly BasketPlanRow[], kept: ReadonlySet<string>, amountUsd: number | undefined): BasketPreviewRow[] {
  const keptRows = rows.filter((row) => kept.has(row.pick.assetId));
  const percents = apportion(keptRows.map((row) => row.weightPercent), 100);
  const cents = amountUsd !== undefined && amountUsd > 0 ? apportion(keptRows.map((row) => row.weightPercent), Math.round(amountUsd * 100)) : undefined;
  const byAsset = new Map(keptRows.map((row, index) => [row.pick.assetId, { weightPercent: percents[index], amountUsd: cents ? cents[index] / 100 : undefined }]));
  return rows.map((row) => {
    const split = byAsset.get(row.pick.assetId);
    return split ? { assetId: row.pick.assetId, kept: true, ...split } : { assetId: row.pick.assetId, kept: false };
  });
}

export function minimumBasketUsd(keptCount: number) {
  return keptCount * MIN_BASKET_LEG_USD;
}

export type AmountReading = { ok: true; usd: number } | { ok: false; reason: "empty" | "invalid" | "ambiguous" };

/**
 * Reads a typed amount in USD, rounded to cents. A dot is the decimal point; a comma is
 * one only when 1-2 digits follow it at the end ("12,5"). Commas or dots between groups
 * of three are thousands ("1,000.50", "1.000,50"). A lone dot group ("10.000") and anything
 * else with a comma, such as "1,0000", are ambiguous and refused rather than guessed.
 */
export function readBasketAmount(text: string): AmountReading {
  const typed = text.trim().replace(/[$\s]/g, "");
  if (typed === "") return { ok: false, reason: "empty" };
  let normal: string;
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(typed)) normal = typed.replace(/,/g, "");
  else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(typed)) normal = typed.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3}){2,}$/.test(typed)) normal = typed.replace(/\./g, "");
  else if (/^\d*,\d{1,2}$/.test(typed)) normal = typed.replace(",", ".");
  // "10.000" is ten thousand in much of Europe and ten in English: ask instead of guessing.
  else if (/^\d{1,3}\.\d{3}$/.test(typed)) return { ok: false, reason: "ambiguous" };
  else if (typed.includes(",")) return { ok: false, reason: "ambiguous" };
  else normal = typed;
  if (!/^\d*\.?\d*$/.test(normal) || normal === ".") return { ok: false, reason: "invalid" };
  const value = Number(normal);
  return Number.isFinite(value) && value > 0 ? { ok: true, usd: Math.round(value * 100) / 100 } : { ok: false, reason: "invalid" };
}

/** A typed amount in USD, or undefined when it isn't a positive amount `readBasketAmount` accepts. */
export function parseBasketAmount(text: string): number | undefined {
  const reading = readBasketAmount(text);
  return reading.ok ? reading.usd : undefined;
}

export type BasketProblem = "noStocks" | "invalidAmount" | "belowMinimum";

/** Why the sheet can't continue as typed, or undefined when it can. */
export function basketProblem(amountUsd: number | undefined, keptCount: number): BasketProblem | undefined {
  if (keptCount === 0) return "noStocks";
  if (amountUsd === undefined) return "invalidAmount";
  if (amountUsd < minimumBasketUsd(keptCount)) return "belowMinimum";
  return undefined;
}

/** The request body: `assetIds` only when some stocks were left out. */
export function basketRequest(rows: readonly BasketPlanRow[], kept: ReadonlySet<string>, amountUsd: number) {
  const assetIds = rows.map((row) => row.pick.assetId).filter((id) => kept.has(id));
  return assetIds.length === rows.length ? { amountUsd } : { amountUsd, assetIds };
}

/** Refusals the sheet explains in the visitor's language. */
export type BasketRefusal = "tooSmall" | "notOnCard" | "noneTradable" | "keepOne" | "signIn" | "rateLimited" | "cardGone";

export type BasketFailure =
  | { kind: "preview" }
  | { kind: "refused"; reason: BasketRefusal }
  | { kind: "server"; message: string }
  | { kind: "failed" };

/** The API's English 400 messages for `POST /x-card/:id/basket`, by refusal. */
const REFUSALS: readonly [RegExp, BasketRefusal][] = [
  [/^Enter at least /, "tooSmall"],
  [/^Only stocks on this card /, "notOnCard"],
  [/can be traded right now/, "noneTradable"],
  [/^Keep at least one /, "keepOne"],
];

/**
 * How a failed build reads: previews are switched off, a known refusal, or it just failed.
 * The server's own message is kept only for a refusal the app doesn't know.
 */
export function basketFailure(error: unknown): BasketFailure {
  if (error instanceof ApiError) {
    const details = error.details;
    const code = typeof details === "object" && details !== null && "code" in details ? details.code : undefined;
    if (code === "PREVIEW_EXECUTION_DISABLED") return { kind: "preview" };
    if (error.status === 401) return { kind: "refused", reason: "signIn" };
    if (error.status === 404) return { kind: "refused", reason: "cardGone" };
    if (error.status === 429) return { kind: "refused", reason: "rateLimited" };
    const known = REFUSALS.find(([pattern]) => pattern.test(error.message));
    if (error.status === 400 && known) return { kind: "refused", reason: known[1] };
    if (error.status >= 400 && error.status < 500 && error.message) return { kind: "server", message: error.message };
  }
  return { kind: "failed" };
}

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isAmount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

const SESSION_STATES: readonly UsMarketSessionState[] = ["regular", "pre_market", "after_hours", "overnight", "closed", "early_close"];

function parseMarketSession(value: unknown): MarketSession | undefined {
  if (!isObject(value)) return undefined;
  const state = SESSION_STATES.find((known) => known === value.state);
  if (!state || typeof value.regular !== "boolean" || typeof value.summary !== "string" || typeof value.observedAt !== "string") return undefined;
  return { state, regular: value.regular, summary: value.summary, observedAt: value.observedAt, ...(typeof value.thinBook === "boolean" ? { thinBook: value.thinBook } : {}) };
}

function parseAllocation(value: unknown): BasketAllocation | undefined {
  if (!isObject(value)) return undefined;
  const { assetId, ticker, amountUsd, weightPercent } = value;
  if (typeof assetId !== "string" || typeof ticker !== "string" || !isAmount(amountUsd) || !isAmount(weightPercent)) return undefined;
  const name = text(value.name);
  const rationale = text(value.rationale);
  return { assetId, ticker, amountUsd, weightPercent, ...(name ? { name } : {}), ...(rationale ? { rationale } : {}), ...(isAmount(value.opportunityScore) ? { opportunityScore: value.opportunityScore } : {}) };
}

/** The same basket as `POST /execution/basket`. Throws on a malformed answer. */
function parseBasket(value: unknown): BasketResponse {
  if (!isObject(value) || typeof value.id !== "string" || !isAmount(value.totalAmountUsd) || typeof value.createdAt !== "string" || !Array.isArray(value.allocations)) {
    throw new Error("Unexpected basket response");
  }
  const allocations = value.allocations.map(parseAllocation);
  if (allocations.length === 0 || !allocations.every((allocation): allocation is BasketAllocation => allocation !== undefined)) throw new Error("Unexpected basket response");
  const thesis = text(value.thesis);
  const riskLabel = text(value.riskLabel);
  const marketSession = parseMarketSession(value.marketSession);
  return {
    id: value.id,
    totalAmountUsd: value.totalAmountUsd,
    allocations,
    createdAt: value.createdAt,
    ...(thesis ? { thesis } : {}),
    ...(riskLabel ? { riskLabel } : {}),
    ...(marketSession ? { marketSession } : {}),
  };
}

function parseDropped(value: unknown): XCardBasketDropped | undefined {
  if (!isObject(value) || typeof value.assetId !== "string" || typeof value.ticker !== "string" || typeof value.name !== "string") return undefined;
  return { assetId: value.assetId, ticker: value.ticker, name: value.name };
}

/** `POST /x-card/:id/basket`: the basket to review and the kept stocks it had to leave out. Throws on a malformed answer. */
export function parseXCardBasketResponse(value: unknown): CreateXCardBasketResponse {
  if (!isObject(value)) throw new Error("Unexpected basket response");
  const dropped = Array.isArray(value.dropped) ? value.dropped.map(parseDropped) : [];
  if (!dropped.every((item): item is XCardBasketDropped => item !== undefined)) throw new Error("Unexpected basket response");
  return { basket: parseBasket(value.basket), dropped };
}

/**
 * What the visitor set up before signing in, kept in session storage so the sheet
 * reopens as they left it on this card. Storage is optional: every read and write
 * falls back to "nothing remembered".
 */
const INTENT_KEY = "oren.card.basket";
const INTENT_MS = 15 * 60_000;

export interface BasketSheetIntent {
  cardId: string;
  amount: string;
  /** Stocks the visitor left out. */
  unticked: string[];
}

export function writeBasketIntent(intent: BasketSheetIntent) {
  try {
    window.sessionStorage.setItem(INTENT_KEY, JSON.stringify({ ...intent, at: Date.now() }));
  } catch {
    // Documented fallback: without storage the visitor opens the sheet again.
  }
}

/** Forgets the saved sheet, such as when sign-in is closed without signing in. */
export function clearBasketIntent() {
  try {
    window.sessionStorage.removeItem(INTENT_KEY);
  } catch {
    // Nothing remembered without storage.
  }
}

/** Reads the intent for this card. Any read clears it, so another card's never lingers. */
export function takeBasketIntent(cardId: string, now = Date.now()): BasketSheetIntent | undefined {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(INTENT_KEY) ?? "null");
    window.sessionStorage.removeItem(INTENT_KEY);
    if (!isObject(value) || value.cardId !== cardId) return undefined;
    const { amount, unticked, at } = value;
    if (typeof at !== "number" || now - at >= INTENT_MS || typeof amount !== "string" || !Array.isArray(unticked)) return undefined;
    return { cardId, amount, unticked: unticked.filter((id): id is string => typeof id === "string") };
  } catch {
    clearBasketIntent();
    return undefined;
  }
}
