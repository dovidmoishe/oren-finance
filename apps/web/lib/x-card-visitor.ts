import { isCardId } from "./x-card";

/**
 * What this browser remembers on the card pages: the card whose link brought the visitor
 * (so it gets credit), and the last card made here (a shortcut back to it, never ownership).
 * Storage is optional: every read and write falls back to "nothing remembered".
 */
const REF_KEY = "oren.card.ref";
const LAST_KEY = "oren.card.last";
const HANDLES_KEY = "oren.card.handles";
const MAX_HANDLES = 20;

/** Keeps `?ref=<card id>` from the current URL so the referring card gets credit. */
export function rememberRef(search: string) {
  const ref = new URLSearchParams(search).get("ref");
  if (!ref || !isCardId(ref)) return;
  try {
    window.sessionStorage.setItem(REF_KEY, ref);
  } catch {
    // Documented fallback: the card is made without a referral.
  }
}

export function readRef(): string | undefined {
  try {
    const ref = window.sessionStorage.getItem(REF_KEY) ?? undefined;
    return ref && isCardId(ref) ? ref : undefined;
  } catch {
    // Documented fallback: unreadable storage means no referral.
    return undefined;
  }
}

export type LastCard = { id: string; username: string };

export function rememberLastCard(card: LastCard) {
  try {
    window.localStorage.setItem(LAST_KEY, JSON.stringify({ id: card.id, username: card.username }));
    const handles = parseHandles(window.localStorage.getItem(HANDLES_KEY));
    const handle = card.username.toLowerCase();
    window.localStorage.setItem(HANDLES_KEY, JSON.stringify([handle, ...handles.filter((item) => item !== handle)].slice(0, MAX_HANDLES)));
  } catch {
    // Documented fallback: no "your last card" link, and no first-person caption, next time.
  }
}

/** The stored text, for `useSyncExternalStore` (a string compares by value). */
export function lastCardSnapshot(): string | null {
  try {
    return window.localStorage.getItem(LAST_KEY);
  } catch {
    // Documented fallback: unreadable storage remembers no card.
    return null;
  }
}

/** The handles this browser made cards for, as stored text (see `lastCardSnapshot`). */
export function handlesSnapshot(): string | null {
  try {
    return window.localStorage.getItem(HANDLES_KEY);
  } catch {
    // Documented fallback: unreadable storage remembers no handle.
    return null;
  }
}

/** The stored handles, lowercased; empty when missing or malformed. Pure. */
export function parseHandles(text: string | null): string[] {
  if (!text) return [];
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
  } catch {
    // Documented fallback: a damaged entry counts as no handles.
    return [];
  }
}

/**
 * Whether this browser made this card, or a card for its handle (a remade card has a new
 * id). Decides the layout and a first-person caption, never ownership. Pure.
 */
export function madeHere(card: LastCard, lastText: string | null, handlesText: string | null): boolean {
  const last = parseLastCard(lastText);
  const handle = card.username.toLowerCase();
  return last?.id === card.id || last?.username.toLowerCase() === handle || parseHandles(handlesText).includes(handle);
}

/** Another tab making a card updates the link here too. */
export function subscribeLastCard(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/** The stored last card, checked; undefined when missing or malformed. Pure. */
export function parseLastCard(text: string | null): LastCard | undefined {
  if (!text) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return undefined;
    const { id, username } = value as Record<string, unknown>;
    return typeof id === "string" && isCardId(id) && typeof username === "string" && username ? { id, username } : undefined;
  } catch {
    // Documented fallback: a damaged entry counts as no last card.
    return undefined;
  }
}
