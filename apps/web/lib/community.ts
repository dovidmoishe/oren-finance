import { serverApiBase } from "./seo-data";

/** Refresh the landing count hourly; the API rounds down and caches too. */
const COMMUNITY_REVALIDATE_SECONDS = 3_600;

/**
 * The public account count, already rounded down by the API (217 → 200).
 * undefined when the API cannot answer or there are too few accounts to show.
 */
export async function getCommunityCount(): Promise<number | undefined> {
  const base = serverApiBase();
  if (!base) return undefined;
  try {
    const response = await fetch(`${base}/community`, {
      next: { revalidate: COMMUNITY_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(2_500),
    });
    if (!response.ok) return undefined;
    const { traders } = (await response.json()) as { traders?: unknown };
    return typeof traders === "number" && Number.isInteger(traders) && traders > 0 ? traders : undefined;
  } catch {
    return undefined;
  }
}
