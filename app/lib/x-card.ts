import { X_RESERVED_PATHS, X_USERNAME_PATTERN, type CreateXCardResponse, type XCard, type XCardBasketPlan, type XCardBasketWeight, type XCardPick, type XCardWallResponse } from "@/types/x-card";
import { absoluteUrl, X_HANDLE } from "./seo";

const CARD_ID = /^[A-Za-z0-9_-]{12}$/;

export function isCardId(id: string) {
  return CARD_ID.test(id);
}

/** The public wall of posts cards, and the page that keeps a handle off cards. */
export const CARD_WALL_PATH = "/card/wall";
export const CARD_OPT_OUT_PATH = "/card/opt-out";

export function cardPath(id: string) {
  return `/card/${id}`;
}

/** Building a basket from a card's stocks, inside the app. */
export function cardBasketPath(id: string) {
  return `/app/card-basket/${id}`;
}

/** The share image: landscape for link previews, portrait (the card itself) for downloads. */
export function cardImagePath(id: string, download = false) {
  return `/card/${id}/image${download ? "?download=1" : ""}`;
}

/** The personalized pack-opening MP4. */
export function cardVideoPath(id: string) {
  return `/card/${encodeURIComponent(id)}/video`;
}

export type Rarity = "Common" | "Uncommon" | "Rare" | "Epic" | "Legendary";

/**
 * A card's rarity is game flavour only: a fixed draw from its id, so it never changes
 * and says nothing about the stocks. Out of 1,000 cards: 500 Common, 280 Uncommon,
 * 150 Rare, 60 Epic, 10 Legendary.
 */
export function cardRarity(id: string): Rarity {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const roll = (hash >>> 0) % 1000;
  if (roll < 10) return "Legendary";
  if (roll < 70) return "Epic";
  if (roll < 220) return "Rare";
  if (roll < 500) return "Uncommon";
  return "Common";
}

/** Foil colours per rarity, from the valley palette. `ink` is the text on the foil. */
export const RARITY_FOIL: Record<Rarity, { from: string; via: string; to: string; ink: string }> = {
  Common: { from: "#d9d3c9", via: "#fefbf5", to: "#b9b2a7", ink: "#120f0b" },
  Uncommon: { from: "#f4bfae", via: "#fff1e8", to: "#e79e86", ink: "#3a1d12" },
  Rare: { from: "#afa7ca", via: "#f4f1fd", to: "#8a7fb5", ink: "#1f1838" },
  Epic: { from: "#fdcda2", via: "#f4bfae", to: "#afa7ca", ink: "#2a1a24" },
  Legendary: { from: "#fdd793", via: "#fff6dc", to: "#d8a84e", ink: "#2b1d05" },
};

/** "a Rare", "an Epic". */
export function withArticle(rarity: Rarity) {
  return `${/^[AEIOU]/.test(rarity) ? "an" : "a"} ${rarity}`;
}

/**
 * The preview headline's first line, "@handle's", scaled down for long handles so it stays
 * on one line in the 560 px text column (about 0.55 em per character at this weight).
 */
export function ownerLineSize(username: string) {
  return Math.min(66, Math.floor(560 / ((username.length + 3) * 0.55)));
}

export function cardNumber(number: number) {
  return `#${String(number).padStart(4, "0")}`;
}

type ShareCard = Pick<XCard, "id" | "picks" | "username"> & { source?: XCard["source"] };

/**
 * The prefilled post, short and lowercase like a person typed it. `mine` (this browser made
 * the card) speaks in the first person; otherwise it names the handle without an @, so the
 * account isn't pinged by every card made of it. It tags Oren, lists the cashtags (tappable
 * on X) and ends on "get yours:", which the link follows (the intent's `url`, or the next
 * line of a caption). Pure.
 */
export function shareText(card: ShareCard, mine: boolean) {
  const tags = card.picks.map((pick) => `$${pick.ticker}`).join(" ");
  const who = mine ? "my" : `${card.username}'s`;
  const what = card.source === "interests" ? "Oren card" : "X timeline in stocks";
  return `${who} ${what}, by ${X_HANDLE}\n\n${tags}\n\nget yours:`;
}

/** The caption for a share sheet or the clipboard: the text, then the link on its own line. */
export function shareCaption(card: ShareCard, mine: boolean) {
  return `${shareText(card, mine)}\n${cardShareUrl(card.id)}`;
}

/** The card link people share. Its tags let the site's visit reports credit the campaign. */
export function cardShareUrl(id: string) {
  const url = new URL(absoluteUrl(cardPath(id)));
  url.searchParams.set("utm_source", "x");
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set("utm_campaign", "x_card");
  return url.href;
}

export function shareIntentUrl(card: ShareCard, mine: boolean) {
  const url = new URL("https://x.com/intent/post");
  url.searchParams.set("text", shareText(card, mine));
  url.searchParams.set("url", cardShareUrl(card.id));
  return url.href;
}

/** Where a visitor goes to make their own card, crediting the card they came from. */
export function makeYoursPath(fromCardId: string) {
  return `/card?ref=${encodeURIComponent(fromCardId)}`;
}

export function displayName(card: Pick<XCard, "name" | "username">) {
  return card.name.trim() || `@${card.username}`;
}

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const optionalText = (value: unknown) => (typeof value === "string" ? value : undefined);

function parsePick(value: unknown): XCardPick | undefined {
  if (!isObject(value)) return undefined;
  const { assetId, ticker, name, posts } = value;
  if (typeof assetId !== "string" || typeof ticker !== "string" || typeof name !== "string" || typeof posts !== "number") return undefined;
  const logo = optionalText(value.logo);
  const theme = optionalText(value.theme);
  return { assetId, ticker, name, posts, ...(logo ? { logo } : {}), ...(theme ? { theme } : {}) };
}

function parseBasketWeight(value: unknown): XCardBasketWeight | undefined {
  if (!isObject(value)) return undefined;
  const { assetId, weightPercent } = value;
  if (typeof assetId !== "string" || typeof weightPercent !== "number" || !Number.isInteger(weightPercent) || weightPercent <= 0 || weightPercent > 100) return undefined;
  const reason = optionalText(value.reason);
  return { assetId, weightPercent, ...(reason ? { reason } : {}) };
}

/** A card's basket split, or undefined when it is missing or malformed: the card still shows without it. */
function parseBasketPlan(value: unknown, picks: XCardPick[]): XCardBasketPlan | undefined {
  if (!isObject(value) || (value.source !== "ai" && value.source !== "equal") || !Array.isArray(value.weights) || value.weights.length === 0) return undefined;
  const weights = value.weights.map(parseBasketWeight);
  if (!weights.every((weight): weight is XCardBasketWeight => weight !== undefined)) return undefined;
  // Every weight must point at one of the card's own stocks.
  const onCard = new Set(picks.map((pick) => pick.assetId));
  if (!weights.every((weight) => onCard.has(weight.assetId))) return undefined;
  return { source: value.source, weights };
}

/** The API's public card, checked field by field. Undefined when the shape is wrong. */
export function parseXCard(value: unknown): XCard | undefined {
  if (!isObject(value)) return undefined;
  const { id, number, username, name, picks, source, postsRead, createdAt } = value;
  if (typeof id !== "string" || !isCardId(id) || typeof number !== "number" || typeof username !== "string" || typeof name !== "string") return undefined;
  if ((source !== "posts" && source !== "interests") || typeof postsRead !== "number" || typeof createdAt !== "string" || !Array.isArray(picks)) return undefined;
  const parsedPicks = picks.map(parsePick);
  if (!parsedPicks.every((pick): pick is XCardPick => pick !== undefined)) return undefined;
  const avatarUrl = optionalText(value.avatarUrl);
  const label = optionalText(value.label);
  const basket = parseBasketPlan(value.basket, parsedPicks);
  return {
    id,
    number,
    username,
    name,
    picks: parsedPicks,
    source,
    postsRead,
    createdAt,
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(label ? { label } : {}),
    ...(basket ? { basket } : {}),
  };
}

/**
 * `GET /x-card/wall`. A card in the wrong shape is left off the wall rather than failing the
 * page; a malformed page throws.
 */
export function parseXCardWall(value: unknown): XCardWallResponse {
  if (!isObject(value) || !Array.isArray(value.cards)) throw new Error("Unexpected wall response");
  const { total, next } = value;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) throw new Error("Unexpected wall response");
  if (next !== undefined && next !== null && (typeof next !== "string" || !next)) throw new Error("Unexpected wall response");
  const cards = value.cards.map(parseXCard).filter((card): card is XCard => card !== undefined);
  return { total, cards, ...(typeof next === "string" ? { next } : {}) };
}

/** `POST /x-card/opt-out` answers `{ ok: true }`; anything else throws. */
export function parseOptOutResponse(value: unknown): { ok: true } {
  if (!isObject(value) || value.ok !== true) throw new Error("Unexpected opt-out response");
  return { ok: true };
}

/** The card's hero line: its label, or the name on cards made before labels. Pure. */
export function cardHero(card: Pick<XCard, "label" | "name" | "username">) {
  return card.label?.trim() || displayName(card);
}

/**
 * How big the hero line is drawn: the full size while it fits one line of the card, then
 * smaller steps, so a 40-character label still fits in two lines. Pure.
 */
export function heroSize(text: string): "lg" | "md" | "sm" {
  const length = [...text].length;
  if (length <= 22) return "lg";
  if (length <= 30) return "md";
  return "sm";
}

/** Cuts text to `max` characters with an ellipsis, for images that can't measure text. Pure. */
export function clip(text: string, max: number) {
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : text;
}

/** "dave pulled $NVDA $SBUX $TSLA" lines for the wait, from the wall's newest cards. Pure. */
export function meanwhileLines(cards: readonly Pick<XCard, "id" | "username" | "picks">[]) {
  return cards
    .filter((card) => card.picks.length > 0)
    .map((card) => ({ id: card.id, username: card.username, tickers: card.picks.map((pick) => `$${pick.ticker}`).join(" ") }));
}

const OTHER_STATUSES = ["no_posts", "no_match", "not_found", "opted_out", "unavailable"] as const;

/** `POST /x-card` and `POST /x-card/interests`. Throws on a malformed answer or an unknown status. */
export function parseCreateXCardResponse(value: unknown): CreateXCardResponse {
  if (!isObject(value)) throw new Error("Unexpected card response");
  const { status } = value;
  if (status === "ready") {
    const card = parseXCard(value.card);
    if (!card) throw new Error("Unexpected card response");
    return { status, card };
  }
  if (status === "limited") {
    const wait = value.retryAfterSeconds;
    if (typeof wait !== "number" || !Number.isFinite(wait) || wait < 0) throw new Error("Unexpected card response");
    return { status, retryAfterSeconds: wait };
  }
  if (status === "busy") {
    if (value.retryable !== undefined && value.retryable !== true) throw new Error("Unexpected card response");
    return value.retryable ? { status, retryable: true } : { status };
  }
  const other = OTHER_STATUSES.find((known) => known === status);
  if (!other) throw new Error("Unexpected card response");
  return { status: other };
}

/** An X username as typed: bare, `@name`, or an x.com / twitter.com profile or intent link. */
const PROFILE_LINK = /^(?:https?:\/\/)?(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/@?([^/?#\s]+)([/?#].*)?$/i;

/** The account a profile link names: X's own pages (`x.com/home`) name none; intent links use `screen_name`. */
function accountInLink(first: string, rest: string | undefined): string | undefined {
  if (first.toLowerCase() === "intent") {
    const query = /\?([^#]*)/.exec(rest ?? "")?.[1];
    return query ? (new URLSearchParams(query).get("screen_name") ?? undefined) : undefined;
  }
  return X_RESERVED_PATHS.includes(first.toLowerCase()) ? undefined : first;
}

/**
 * The handle in what someone typed, or undefined when it can't be one. A hint for the form
 * only: the server normalises and checks the username again and has the last word.
 */
export function readHandle(input: string): string | undefined {
  const typed = input.trim();
  const link = PROFILE_LINK.exec(typed);
  const handle = link ? accountInLink(link[1], link[2]) : typed.replace(/^@/, "");
  return handle !== undefined && X_USERNAME_PATTERN.test(handle) ? handle : undefined;
}

/** A limit's wait for people: whole minutes up to an hour, then whole hours. Pure. */
export function retryWait(seconds: number): { unit: "minutes" | "hours"; count: number } {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes < 60 ? { unit: "minutes", count: minutes } : { unit: "hours", count: Math.ceil(minutes / 60) };
}
