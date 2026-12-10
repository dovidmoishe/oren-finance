import { isCardId } from "./x-card";

/**
 * What this browser remembers on the card pages: the card whose link brought the visitor
 * (so it gets credit), and the last card made here (a shortcut back to it, never ownership).
 * Storage is optional: every read and write falls back to "nothing remembered".
 */
const REF_KEY = "oren.card.ref";
const LAST_KEY = "oren.card.last";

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
  } catch {
    // Documented fallback: no "your last card" link next time.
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
