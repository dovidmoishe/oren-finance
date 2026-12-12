import { cardPath } from "@/lib/x-card";

/** Campaign tags a redirect must carry over, so the visit is still counted for the card's campaign. */
const KEPT_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

/** The current card's path with the incoming campaign tags. */
export function redirectPath(id: string, query: Record<string, string | string[] | undefined>) {
  const kept = new URLSearchParams();
  for (const name of KEPT_PARAMS) {
    const value = query[name];
    const first = Array.isArray(value) ? value[0] : value;
    if (first) kept.set(name, first);
  }
  const search = kept.toString();
  return search ? `${cardPath(id)}?${search}` : cardPath(id);
}
