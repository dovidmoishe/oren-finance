import { z } from 'zod';

const amount = z.string().regex(/^\d+(\.\d+)?$/);
const pct = z
  .union([amount.transform(Number), z.number()])
  .pipe(z.number().min(0).max(100));
const count = z.number().int().min(0).max(2147483647);
const updated = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
const token = z.object({
  data: z.object({
    attributes: z.object({
      holders: z.object({
        count,
        last_updated: updated.optional().catch(undefined),
        distribution_percentage: z
          .object({ top_10: pct, '11_20': pct, '21_40': pct, rest: pct })
          .optional()
          .catch(undefined),
      }),
    }),
  }),
});

export function parseTokenHolders(body: unknown) {
  const parsed = token.safeParse(body);
  if (!parsed.success) return null;
  const h = parsed.data.data.attributes.holders;
  const d = h.distribution_percentage;
  const valid =
    d && Math.abs(d.top_10 + d['11_20'] + d['21_40'] + d.rest - 100) < 0.1
      ? d
      : undefined;
  return {
    count: h.count,
    top10Pct: valid?.top_10,
    rank11to20Pct: valid?.['11_20'],
    rank21to40Pct: valid?.['21_40'],
    restPct: valid?.rest,
    updatedAt: h.last_updated,
  };
}
export type TokenHolderInfo = NonNullable<ReturnType<typeof parseTokenHolders>>;
const time = z
  .union([
    updated.transform(Number),
    z
      .number()
      .int()
      .transform((n) => (n < 1e12 ? n * 1000 : n)),
  ])
  .pipe(
    z
      .number()
      .int()
      .min(Date.UTC(2001, 0, 1))
      .max(Date.UTC(2100, 0, 1)),
  );
const chart = z.object({
  data: z.object({
    attributes: z.object({
      token_holders_list: z.array(
        z.tuple([time, count]).nullable().catch(null),
      ),
    }),
  }),
});
export function parseHoldersChart(body: unknown): [number, number][] {
  const points =
    chart.safeParse(body).data?.data.attributes.token_holders_list ?? [];
  return points.filter((p) => p !== null).sort((a, b) => a[0] - b[0]);
}

const ranked = z.object({
  data: z.object({
    attributes: z.object({
      last_updated_at: updated,
      holders: z
        .array(
          z.object({
            rank: z.number().int().min(1).max(40),
            address: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
            label: z.string().max(160).nullish(),
            amount,
            percentage: pct,
          }),
        )
        .min(1)
        .max(40),
    }),
  }),
});
export function parseTopHolders(body: unknown) {
  const snapshot = ranked.safeParse(body).data?.data.attributes;
  if (
    !snapshot ||
    snapshot.holders.some((r, i) => r.rank !== i + 1) ||
    new Set(snapshot.holders.map((r) => r.address)).size !==
      snapshot.holders.length
  )
    return null;
  return snapshot;
}
export type TopSnapshot = NonNullable<ReturnType<typeof parseTopHolders>>;
