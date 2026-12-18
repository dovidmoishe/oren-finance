import { z } from "zod";

export const fairWidgetUrl = "https://fairscale.xyz/demo/fairwidget/oren";
export const fairScaleReviewsUrl = "https://fairscale.xyz/business/orenfinance?tab=reviews";

/** The public numbers behind FairScale's own badge for Oren. */
const FAIRSCALE_SUMMARY_URL = "https://fairscale.xyz/api/business/widget/paint?slug=orenfinance";
const FAIRSCALE_REVALIDATE_SECONDS = 3_600;

/** FairScale scores run from 0 to 1000. */
export const FAIRSCORE_MAX = 1_000;

const summarySchema = z.object({
  headline: z.number().int().min(0).max(FAIRSCORE_MAX),
  avgRating: z.number().min(1).max(5),
  reviewCount: z.number().int().positive(),
});

export type FairScaleSummary = { score: number; rating: number };

/** undefined unless FairScale sent a score and a rating backed by at least one review. */
export function parseFairScaleSummary(data: unknown): FairScaleSummary | undefined {
  const parsed = summarySchema.safeParse(data);
  return parsed.success ? { score: parsed.data.headline, rating: parsed.data.avgRating } : undefined;
}

/**
 * Oren's FairScale score and rating, refreshed hourly.
 * undefined when FairScale cannot answer; the page then shows a plain link to the reviews.
 */
export async function getFairScaleSummary(): Promise<FairScaleSummary | undefined> {
  try {
    const response = await fetch(FAIRSCALE_SUMMARY_URL, {
      next: { revalidate: FAIRSCALE_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(2_500),
    });
    if (!response.ok) return undefined;
    return parseFairScaleSummary(await response.json());
  } catch {
    return undefined;
  }
}
