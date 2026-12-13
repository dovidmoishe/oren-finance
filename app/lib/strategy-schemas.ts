import { z } from "zod";

/**
 * Wire schemas for an agent's run view (`GET /me/strategy-runs/:id`), the
 * single app-side definition of these shapes; the types in
 * `lib/strategies.ts` are inferred from them. The app image builds without
 * `api/`, so `tests/unit/agents-contract.test.ts` pins them to
 * `StrategyRunView` in `api/types/strategies.ts`.
 */

export const paramValueSchema = z.union([z.number(), z.string()]);

export const paramSpecSchema = z.union([
  z.object({
    type: z.enum(["integer", "number"]),
    label: z.string(),
    min: z.number(),
    max: z.number(),
    default: z.number(),
    step: z.number().optional(),
  }),
  z.object({ type: z.literal("enum"), label: z.string(), options: z.array(z.string()), default: z.string() }),
  z.object({ type: z.literal("asset"), label: z.string(), default: z.string() }),
]);

export const checkSchema = z.object({
  id: z.string(),
  label: z.string(),
  value: z.number().nullable(),
  threshold: z.number().nullable(),
  pass: z.boolean(),
});

export const rulesCardSchema = z.object({
  name: z.string(),
  summary: z.string(),
  changesFromThesis: z.array(z.string()),
  assets: z.array(z.string()),
  params: z.array(z.object({ name: z.string(), label: z.string(), value: paramValueSchema, allowed: z.string() })),
  checks: z.array(z.string()),
  behaviour: z.object({
    worstDropPct: z.number().nullable(),
    buyAndHoldWorstDropPct: z.number().nullable(),
    investedPct: z.number().nullable(),
    changesPerYear: z.number().nullable(),
    costPctPerYear: z.number().nullable(),
  }),
  warnings: z.array(z.string()),
  gatesPassed: z.boolean(),
});

export const runLimitsSchema = z.object({
  version: z.literal(1),
  allowedAssets: z.array(z.string()),
  maxPositionPct: z.number(),
  maxOrderUsd: z.number(),
  maxDrawdownPct: z.number(),
  maxDailyLossPct: z.number().nullable(),
  maxCostPctPerYear: z.number(),
  maxRoundTripBps: z.number(),
});

/** The parts of a paper book the pages show; the API's bookkeeping fields are dropped. */
export const paperRunBookSchema = z.object({
  cashUsdcRaw: z.string(),
  positions: z.record(z.string(), z.object({ mint: z.string(), quantityRaw: z.string() })),
  peakUsd: z.number(),
  previousCloseUsd: z.number().nullable(),
  lastMarkUsd: z.number().nullable(),
  lastMarkAt: z.string().nullable(),
  startingUsd: z.number().optional(),
  costs: z.array(z.object({ at: z.string(), usd: z.number() })),
});

export const runStatusSchema = z.enum(["running", "held", "ended"]);

export const runEventTypeSchema = z.enum(["created", "params", "limits", "hold", "release", "decision", "order", "fill", "skip", "summary", "watch", "ended"]);

/**
 * How an agent's closes are priced. An older API sends none: every agent it
 * runs reads the stock feed, which is `stock`.
 */
export const priceModeSchema = z.enum(["stock", "coingecko_token"]);

export const testAssetSourceSchema = z.object({
  asset: z.string().min(1),
  source: z.enum(["coingecko", "tokens"]),
  coingeckoId: z.string().nullable(),
  mint: z.string().nullable(),
  sessionsBefore: z.number().int().nonnegative(),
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

export const runViewSchema = z.object({
  id: z.string(),
  versionId: z.string(),
  name: z.string(),
  strategyName: z.string(),
  status: runStatusSchema,
  holdReasons: z.array(z.string()),
  assets: z.array(z.string()),
  priceMode: priceModeSchema.default("stock"),
  /** Absent from an older API, which kept no pinned sources. */
  priceSources: z.array(runPriceSourceSchema).default([]),
  params: z.record(z.string(), paramValueSchema),
  paramsSchema: z.record(z.string(), paramSpecSchema),
  limits: runLimitsSchema,
  limitLines: z.array(z.string()),
  book: paperRunBookSchema.nullable(),
  nextAt: z.string().nullable(),
  lastDecisionAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  createdAt: z.string(),
  card: rulesCardSchema,
  decision: z
    .object({
      at: z.string(),
      targets: z.record(z.string(), z.number()),
      checks: z.array(checkSchema),
      /** Null for decisions recorded before inputs were kept, and from an older API. */
      inputs: decisionInputsSchema.nullable().default(null),
    })
    .nullable(),
  events: z.array(z.object({ id: z.number(), at: z.string(), type: runEventTypeSchema, explanation: z.string(), inputs: decisionInputsSchema.optional() })),
});
