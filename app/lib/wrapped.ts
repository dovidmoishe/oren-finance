import type { Wrapped, WrappedKind, WrappedPersona, WrappedPrivateStats, WrappedRanks, WrappedStats } from "@/types/wrapped";
import { absoluteUrl } from "./seo";

const WRAPPED_ID = /^[A-Za-z0-9_-]{12}$/;

export function isWrappedId(id: string) {
  return WRAPPED_ID.test(id);
}

export const wrappedPath = (id: string) => `/wrapped/${id}`;
export const wrappedImagePath = (id: string) => `/wrapped/${id}/image`;
export const wrappedVideoPath = (id: string) => `/wrapped/${id}/video`;

/** Every scene of the story, in order. Each one can be shared as its own image. */
export const SCENE_KEYS = ["intro", "first", "trades", "range", "top", "month", "clock", "fees", "volume", "plays", "rank", "persona", "card"] as const;
export type WrappedSceneKey = (typeof SCENE_KEYS)[number];

export function isSceneKey(value: string): value is WrappedSceneKey {
  return (SCENE_KEYS as readonly string[]).includes(value);
}

/** Scenes with dollar figures or profit: shown to the owner, public only when they share amounts. */
export const PRIVATE_SCENES: readonly WrappedSceneKey[] = ["volume", "plays"];

/** The scenes this Wrapped has, given the figures that can be shown. */
export function scenesFor(stats: WrappedStats, amounts?: WrappedPrivateStats | null, ranks?: WrappedRanks | null): WrappedSceneKey[] {
  return SCENE_KEYS.filter((key) => {
    if (key === "first") return !!stats.firstTrade;
    if (key === "fees") return (stats.fees?.transactions ?? 0) > 0;
    if (key === "top") return stats.topStocks.length > 0;
    if (key === "month") return !!stats.busiestMonth;
    // No profit-and-loss scene: the volume stands in, and stays the owner's to share.
    if (key === "volume") return amounts?.volumeUsd != null;
    if (key === "plays") return !!amounts?.plays?.length;
    if (key === "rank") return ranks?.tradesTopPct != null || (ranks?.topAssetTopPct != null && (ranks?.topAssetFans ?? 0) >= 10);
    return true;
  });
}

/** One scene as a 1080 × 1920 image, for the given kind. */
export function sceneImagePath(id: string, key: WrappedSceneKey, kind?: WrappedKind) {
  return `/wrapped/${id}/scene/${key}${kind ? `?kind=${kind}` : ""}`;
}

export function wrappedKindParam(value: string | string[] | undefined | null): WrappedKind | undefined {
  const kind = Array.isArray(value) ? value[0] : value;
  return kind === "stocks" || kind === "crypto" ? kind : undefined;
}

/** Public share link. `kind` keeps a lookup's stocks-or-crypto choice on the page and its images. */
export function wrappedShareUrl(id: string, kind?: WrappedKind) {
  const url = new URL(absoluteUrl(wrappedPath(id)));
  if (kind) url.searchParams.set("kind", kind);
  url.searchParams.set("utm_source", "x");
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set("utm_campaign", "wrapped_2026");
  return url.href;
}

/** The words a Wrapped uses for what was traded. */
export function kindWords(kind: WrappedKind = "stocks") {
  return kind === "crypto"
    ? { one: "token", many: "tokens", market: "crypto", label: "Crypto" }
    : { one: "stock", many: "stocks", market: "stocks", label: "Stocks" };
}

/** "9 stocks", "1 token". */
export function countOf(count: number, kind: WrappedKind = "stocks") {
  const words = kindWords(kind);
  return `${count.toLocaleString("en-US")} ${count === 1 ? words.one : words.many}`;
}

/** "6 hours", "3 days", "2 months": a median hold, readable. */
export function holdText(days: number | null | undefined) {
  if (days == null) return null;
  if (days < 1) return `${Math.max(1, Math.round(days * 24))} hours`;
  if (days < 45) return `${Math.round(days)} ${Math.round(days) === 1 ? "day" : "days"}`;
  return `${Math.round(days / 30)} months`;
}

/** "0.042 SOL" or "1.84 SOL". */
export function formatSol(value: number) {
  return `${value.toLocaleString("en-US", { maximumFractionDigits: value < 1 ? 3 : 2 })} SOL`;
}

/** "+$1,240" or "−$310". */
export function formatSignedUsd(value: number) {
  return `${value < 0 ? "−" : "+"}${formatUsd(Math.abs(value))}`;
}

/** "+42%" or "−18%". */
export function formatPct(value: number) {
  const rounded = Math.round(value * 100);
  return `${rounded < 0 ? "−" : "+"}${Math.abs(rounded).toLocaleString("en-US")}%`;
}

/** Persona titles and lines. They describe how someone traded, never how it went. */
export function personaCopy(stats: WrappedStats): { title: string; line: string } {
  const top = stats.topStocks[0];
  const words = kindWords(stats.kind);
  const hold = holdText(stats.medianHoldDays);
  const share = top && stats.trades ? Math.round((top.trades / stats.trades) * 100) : 0;
  const copy: Record<WrappedPersona, { title: string; line: string }> = {
    diamond_hands: { title: "Diamond Hands", line: stats.sells ? `You bought and you held. ${stats.sells} ${stats.sells === 1 ? "sell" : "sells"} all year.` : "You bought, and you never sold." },
    day_trader: { title: "Day Trader", line: `In and out, again and again. Your typical hold: ${hold ?? "under a day"}.` },
    swing_trader: { title: "Swing Trader", line: hold ? `You rode the moves, then moved on. Your typical hold: ${hold}.` : "You rode the moves, then moved on." },
    conviction: { title: "High Conviction", line: `${top?.name ?? `One ${words.one}`} was ${share}% of your trades. You picked your lane.` },
    degen: { title: "Certified Degen", line: `${countOf(stats.stocks, stats.kind)}, ${hold ? `held for ${hold} on average` : "in and out fast"}. No fear.` },
    collector: { title: "The Collector", line: `${countOf(stats.stocks, stats.kind)}. A little bit of everything.` },
    stacker: { title: "The Stacker", line: "Buy, hold, repeat. Mostly buys, month after month." },
    explorer: { title: "The Explorer", line: "A few trades in, finding your feet. Next year is yours." },
  };
  // Oren's model may have phrased the rule-based type for this wallet; the template is the fallback.
  const template = copy[stats.persona];
  return { title: stats.personaTitle?.trim() || template.title, line: stats.personaLine?.trim() || template.line };
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function formatDay(iso: string, timeZone?: string) {
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone }).format(new Date(iso));
}

export function formatUsd(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value >= 1000 ? 0 : 2 }).format(value);
}

export function shortName(wrapped: Pick<Wrapped, "name" | "username" | "walletShort">) {
  return wrapped.name?.trim() || (wrapped.username ? `@${wrapped.username}` : wrapped.walletShort);
}

/** "Ada's", "James'". */
export function possessive(name: string) {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

/** The prefilled post. Counts only: amounts stay off unless the owner shares them on the card. */
export function wrappedShareText(wrapped: Pick<Wrapped, "stats">) {
  const { stats } = wrapped;
  const top = stats.topStocks[0];
  const title = personaCopy(stats).title;
  return `My ${stats.year} in ${kindWords(stats.kind).market}, wrapped by Oren: ${stats.trades} trades, ${countOf(stats.stocks, stats.kind)}${top ? `, and $${top.ticker} on repeat` : ""}.\n\nI'm ${/^the /i.test(title) ? title : `a ${title}`}. What's yours?`;
}


/** Wrapped SOL's mint: the API files native and wrapped SOL under it. */
const WSOL_MINT = "So11111111111111111111111111111111111111112";

/** SOL's token icon, as Jupiter's token list shows it: the bars on their own black square. */
export const SOL_LOGO = "/wrapped/sol.png";

/**
 * A token's logo, or SOL's icon for SOL: SOL is native, so the token metadata the API
 * reads has no picture for it.
 */
export function logoOf(stock: { assetId?: string; logo?: string }): string | undefined {
  return stock.logo ?? (stock.assetId === WSOL_MINT ? SOL_LOGO : undefined);
}
