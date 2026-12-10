import { isCardId } from "./x-card";

/**
 * What the visitor already asked for on /card, kept in session storage across sign-in
 * and the trip to X, plus the card whose link brought them here. Storage is optional:
 * every read and write falls back to "nothing remembered".
 */
const INTENT_KEY = "oren.card.intent";
const INTENT_MS = 15 * 60_000;
const REF_KEY = "oren.card.ref";

export type CardIntent = "link" | "make";

export function readIntent(now = Date.now()): CardIntent | undefined {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(INTENT_KEY) ?? "null");
    if (!value || typeof value !== "object") return undefined;
    const { step, at } = value as { step?: unknown; at?: unknown };
    if ((step === "link" || step === "make") && typeof at === "number" && now - at < INTENT_MS) return step;
  } catch {
    // Documented fallback: unreadable storage remembers nothing.
  }
  return undefined;
}

export function writeIntent(step: CardIntent | undefined) {
  try {
    if (step) window.sessionStorage.setItem(INTENT_KEY, JSON.stringify({ step, at: Date.now() }));
    else window.sessionStorage.removeItem(INTENT_KEY);
  } catch {
    // Documented fallback: without storage the visitor just clicks once more.
  }
}

/** Keeps `?ref=<card id>` from the current URL so the referring card gets credit later. */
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
    return undefined;
  }
}
