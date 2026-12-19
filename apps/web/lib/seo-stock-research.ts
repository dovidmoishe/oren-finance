import { formatPercent } from "@/components/ui/utils";
import { z } from "zod";
import { seoStockText } from "./seo-stock-facts";

const researchDate = z.iso.datetime({ offset: true });
const analysisSchema = z.object({
  assetId: z.string(),
  signals: z.object({
    calculatedAt: researchDate,
    momentum30d: z.number().nullish(),
  }),
  technicalBrief: z.object({
    regime: z.enum(["uptrend", "downtrend", "range"]).optional().catch(undefined),
  }).nullish(),
});

const newsSchema = z.object({ assetId: z.string(), items: z.array(z.unknown()) });
const headlineSchema = z.object({
  headline: z.string(),
  url: z.url({ protocol: /^https?$/ }),
  publishedAt: researchDate,
});

export function stockResearchDate(value: string) {
  return new Date(value).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function parseSeoStockAnalysis(value: unknown, assetId: string) {
  const result = analysisSchema.safeParse(value);
  if (!result.success || result.data.assetId !== assetId) return undefined;
  const { signals, technicalBrief } = result.data;
  const regime = technicalBrief?.regime;
  // The API returns zero for insufficient price history.
  const momentum = signals.momentum30d || undefined;
  if (!regime && momentum == null) return undefined;
  return { calculatedAt: signals.calculatedAt, regime, momentum };
}

export type SeoStockAnalysis = NonNullable<ReturnType<typeof parseSeoStockAnalysis>>;

const trendText = { uptrend: "in an uptrend", downtrend: "in a downtrend", range: "trading in a range" };

export function stockResearchAnswer(ticker: string, { calculatedAt, regime, momentum }: SeoStockAnalysis) {
  const trend = regime && trendText[regime];
  const change = momentum == null ? undefined : formatPercent(momentum, "en-US");
  const date = stockResearchDate(calculatedAt);
  if (trend) {
    const context = change === undefined ? "" : `, with 30-day momentum of ${change}`;
    return `On ${date}, Oren's analysis showed ${ticker} ${trend}${context}.`;
  }
  return change === undefined ? undefined : `On ${date}, Oren's analysis showed 30-day momentum of ${change} for ${ticker}.`;
}

export function parseSeoStockNews(value: unknown, assetId: string) {
  const result = newsSchema.safeParse(value);
  if (!result.success || result.data.assetId !== assetId) return [];
  const seen = new Set<string>();
  return result.data.items.flatMap((item) => {
    const parsed = headlineSchema.safeParse(item);
    if (!parsed.success) return [];
    const { headline, url, publishedAt } = parsed.data;
    const title = seoStockText(headline);
    return title ? [{ title, url, publishedAt }] : [];
  }).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).filter(({ url, title }) => {
    const normalizedTitle = title.toLowerCase();
    if (seen.has(url) || seen.has(normalizedTitle)) return false;
    seen.add(url);
    seen.add(normalizedTitle);
    return true;
  }).slice(0, 3);
}

export type SeoStockNews = ReturnType<typeof parseSeoStockNews>;
