import { z } from "zod";
import { apiRequest } from "./api-client";

const pct = z.number().min(0).max(100);
const card = z.object({
  available: z.literal(true),
  symbol: z.string(),
  holderCount: z.number().int().nonnegative(),
  holderGrowth7dPct: z.number().nullable(),
  holderGrowth30dPct: z.number().nullable(),
  distribution: z.object({ top10Pct: pct, rank11to20Pct: pct, rank21to40Pct: pct, restPct: pct }).nullable(),
  dataQuality: z.enum(["ok", "partial", "stale"]),
  sourceUpdatedAt: z.iso.datetime().nullable(),
  history: z.array(z.object({ day: z.iso.date(), count: z.number().int().nonnegative() })),
  flow: z.number().nullable(),
  holders: z
    .array(
      z.object({
        kind: z.enum(["issuer", "exchange", "pool", "investor", "unknown"]),
        short: z.string().max(9),
        explorer: z.string().regex(/^https:\/\/solscan\.io\/account\/[1-9A-HJ-NP-Za-km-z]{32,44}$/),
      }),
    )
    .max(40),
});
const response = z.union([
  card,
  z.object({ available: z.literal(false) }),
  z.object({ enabled: z.literal(false) }).transform(() => null),
]);
export type HolderCardData = z.infer<typeof card>;

export async function getHolders(assetId: string, getAccessToken: () => Promise<string | null>, signal: AbortSignal) {
  const token = await getAccessToken();
  if (!token) return null;
  return response.parse(
    await apiRequest<unknown>(`/me/stocks/${encodeURIComponent(assetId)}/holders`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
      signal,
    }),
  );
}
