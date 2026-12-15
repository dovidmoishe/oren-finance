import { z } from "zod";
import type { WrappedStats } from "@/types/wrapped";
import { apiRequest } from "./api-client";

const kindSchema = z.enum(["stocks", "crypto"]);

const stockSchema = z.object({
  assetId: z.string(),
  ticker: z.string(),
  name: z.string(),
  logo: z.string().nullish(),
});

const momentSchema = stockSchema.extend({
  side: z.enum(["buy", "sell"]),
  at: z.string(),
});

/** Public stats. Unknown keys are allowed; a wrong type on a known field is not. */
const wrappedStatsSchema = z.object({
  kind: kindSchema,
  year: z.number(),
  trades: z.number(),
  buys: z.number(),
  sells: z.number(),
  stocks: z.number(),
  activeDays: z.number(),
  topStocks: z.array(stockSchema.extend({ trades: z.number() })),
  firstTrade: momentSchema.nullish(),
  biggestTrade: momentSchema.nullish(),
  busiestMonth: z.object({ month: z.number(), trades: z.number() }).nullish(),
  weekendShare: z.number(),
  nightShare: z.number(),
  monthly: z.array(z.number()).nullish(),
  hourly: z.array(z.number()).nullish(),
  weekly: z.array(z.number()).nullish(),
  holdings: z.array(stockSchema.extend({ share: z.number() })),
  persona: z.enum(["diamond_hands", "day_trader", "swing_trader", "conviction", "degen", "collector", "stacker", "explorer"]),
  personaTitle: z.string().nullish(),
  personaLine: z.string().nullish(),
  medianHoldDays: z.number().nullable(),
  roundTrips: z.number(),
  fees: z.object({ sol: z.number(), transactions: z.number(), failed: z.number() }).nullish(),
  partial: z.boolean(),
});

const ranksSchema = z.object({
  tradesTopPct: z.number().nullable(),
  topAssetTopPct: z.number().nullable(),
  topAssetFans: z.number(),
});

const choiceSchema = z.object({ trades: z.number(), assets: z.number() }).nullable();

const wrappedAddressCardSchema = z.object({
  walletShort: z.string().min(1),
  // Keep the parsed stats object so fields the card renders are not dropped.
  stats: z.custom<WrappedStats>((value) => wrappedStatsSchema.safeParse(value).success),
  ranks: ranksSchema.nullish(),
  createdAt: z.string().min(1),
  shareId: z.string().min(1).nullish(),
  number: z.number().nullish(),
});

/** The pasted-address wire contract. One schema, and the type comes from it. */
export const wrappedAddressResponseSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("building"),
    token: z.string().min(1),
    scanned: z.number(),
    total: z.number().nullable(),
  }),
  z.object({
    status: z.literal("ready"),
    token: z.string().min(1),
    wrapped: wrappedAddressCardSchema,
    choices: z.object({ stocks: choiceSchema, crypto: choiceSchema }),
  }),
  z.object({
    status: z.literal("empty"),
    token: z.string().min(1),
    year: z.number(),
  }),
  z.object({
    status: z.literal("failed"),
    token: z.string().min(1),
  }),
]);

export type WrappedAddressResponse = z.infer<typeof wrappedAddressResponseSchema>;

/** A malformed body throws, so the existing lookup failure UI can show it. */
export function parseWrappedAddress(value: unknown): WrappedAddressResponse {
  const parsed = wrappedAddressResponseSchema.safeParse(value);
  if (!parsed.success) throw new Error("Wrapped response was not valid.");
  return parsed.data;
}

/** Starts Wrapped for a pasted address. The wallet stays in the JSON body. */
export async function startWrappedByAddress(wallet: string) {
  const payload = await apiRequest<unknown>("wrapped/address", {
    method: "POST",
    cache: "no-store",
    body: { wallet },
  });
  return parseWrappedAddress(payload);
}

/** Read-only progress for a lookup token. Does not send the wallet. */
export async function readWrappedByAddress(token: string, kind?: "stocks" | "crypto", signal?: AbortSignal) {
  const payload = await apiRequest<unknown>(`wrapped/address/${encodeURIComponent(token)}`, {
    cache: "no-store",
    signal,
    query: { kind },
  });
  return parseWrappedAddress(payload);
}
