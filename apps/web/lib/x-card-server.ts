import "server-only";
import type { XCard } from "@/types/x-card";
import { serverApiBase } from "./seo-data";
import { isCardId, parseXCard } from "./x-card";

export const CARD_REVALIDATE_SECONDS = 60;

/** Server-side read of a public card: null when it doesn't exist, undefined when the API can't answer. */
export async function fetchCard(id: string): Promise<XCard | null | undefined> {
  if (!isCardId(id)) return null;
  const base = serverApiBase();
  if (!base) return undefined;
  try {
    const response = await fetch(`${base}/x-card/${id}`, {
      next: { revalidate: CARD_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(3_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    // A card the API answered in an unexpected shape is treated like no answer.
    return parseXCard(await response.json());
  } catch {
    // Documented fallback: undefined means "the API can't answer"; pages show a retry note.
    return undefined;
  }
}
