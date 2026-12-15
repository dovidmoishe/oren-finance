import { z } from "zod";

/**
 * How an agent's closes are priced. An older API sends none: every agent it
 * runs reads the stock feed, which is `stock`.
 */
export const PRICE_MODES = ["stock", "coingecko_token"] as const;
export const priceModeSchema = z.enum(PRICE_MODES);

export const testAssetSourceSchema = z.object({
  asset: z.string().min(1),
  source: z.enum(["coingecko", "tokens"]),
  coingeckoId: z.string().nullable(),
  mint: z.string().nullable(),
  sessionsBefore: z.number().int().nonnegative(),
  assetId: z.string().optional(),
  pinnedAt: z.string().optional(),
  fallback: z.boolean().optional(),
  priceMode: priceModeSchema.optional(),
});

export const priceSourceKindSchema = z.enum(["coingecko_token", "coingecko_etf", "stock_feed"]);

/** One series an agent reads, as pinned when it started. */
export const runPriceSourceSchema = z.object({
  asset: z.string(),
  role: z.enum(["asset", "index"]),
  source: priceSourceKindSchema,
  coingeckoId: z.string().nullable(),
  mint: z.string().nullable(),
  pinnedAt: z.string().nullable(),
});

/** One series a decision read, with the last close it saw. */
export const decisionPriceInputSchema = z.object({
  asset: z.string(),
  role: z.enum(["asset", "index"]),
  source: priceSourceKindSchema,
  coingeckoId: z.string().nullable(),
  mint: z.string().nullable(),
  sessions: z.number(),
  lastSession: z.string().nullable(),
  lastClose: z.number().nullable(),
});

export const decisionInputsSchema = z.object({ at: z.string(), priceMode: priceModeSchema, prices: z.array(decisionPriceInputSchema) });

export type PriceMode = z.infer<typeof priceModeSchema>;
export type PriceSourceKind = z.infer<typeof priceSourceKindSchema>;
export type RunPriceSource = z.infer<typeof runPriceSourceSchema>;
export type DecisionPriceInput = z.infer<typeof decisionPriceInputSchema>;
export type DecisionInputs = z.infer<typeof decisionInputsSchema>;
export type TestAssetSource = z.infer<typeof testAssetSourceSchema>;
