import "server-only";
import type { XCard } from "@/types/x-card";
import { serverApiBase } from "./seo-data";
import { isCardId } from "./x-card";

export const CARD_REVALIDATE_SECONDS = 60;

/** Server-side read of a public card: null when it doesn't exist, undefined when the API can't answer. */
export async function fetchCard(id: string): Promise<XCard | null | undefined> {
  if (!isCardId(id)) return null;
  const base = process.env.OREN_CARD_API_URL || serverApiBase();
  if (!base) return undefined;
  try {
    const response = await fetch(`${base}/x-card/${id}`, {
      next: { revalidate: CARD_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(3_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    return (await response.json()) as XCard;
  } catch {
    return undefined;
  }
}
