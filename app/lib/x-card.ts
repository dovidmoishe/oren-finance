import type { XCard } from "@/types/x-card";
import { absoluteUrl } from "./seo";

const CARD_ID = /^[A-Za-z0-9_-]{12}$/;

export function isCardId(id: string) {
  return CARD_ID.test(id);
}

export function cardPath(id: string) {
  return `/card/${id}`;
}

/** The share image: landscape for link previews, portrait (the card itself) for downloads. */
export function cardImagePath(id: string, download = false) {
  return `/card/${id}/image${download ? "?download=1" : ""}`;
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

export function cardNumber(number: number) {
  return `#${String(number).padStart(4, "0")}`;
}

type ShareCard = Pick<XCard, "id" | "picks"> & { source?: XCard["source"] };

/** The prefilled post. Cashtags are tappable on X; the link shows the card as a preview. */
export function shareText(card: ShareCard) {
  const tags = card.picks.map((pick) => `$${pick.ticker}`).join(" ");
  const lead = card.source === "interests" ? "My Oren card" : "My X timeline in stocks";
  return `${lead}: ${tags}\n\nPulled ${withArticle(cardRarity(card.id))} card. What's yours?`;
}

/** The card link people share. Its tags let the site's visit reports credit the campaign. */
export function cardShareUrl(id: string) {
  const url = new URL(absoluteUrl(cardPath(id)));
  url.searchParams.set("utm_source", "x");
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set("utm_campaign", "x_card");
  return url.href;
}

export function shareIntentUrl(card: ShareCard) {
  const url = new URL("https://x.com/intent/post");
  url.searchParams.set("text", shareText(card));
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
