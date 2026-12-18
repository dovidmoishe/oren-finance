"use client";

import { RefreshCw as RefreshCwIcon } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { MarketChart, type MarketChartMode, type MarketChartRange } from "@/components/charts";
import { ValueChart } from "@/components/charts/value-chart";
import { StockLogo } from "@/components/stock/stock-logo";
import { stockDisplayName } from "@/lib/seo-stock";
import { rangeChange } from "@/lib/stock-range-change";
import { StockPriceAlerts } from "@/components/stock/price-alerts";
import { StockHolders } from "@/components/stock/stock-holders";
import { StockMarketOutlook } from "@/components/stock/stock-market-outlook";
import { StockDetailSkeleton } from "@/components/stock/stock-detail-skeleton";
import { StockResearchPanel } from "@/components/stock/stock-research";
import { StockTradeTicket } from "@/components/trading";
import {
  ErrorState,
  MISSING_VALUE,
  cn,
  formatCompactCurrency,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatSignedCurrency,
} from "@/components/ui";
import { dashboardCard, rise } from "@/components/ui/dashboard-card";
import { PillSwitch } from "@/components/ui/pill-switch";
import { queryKeys } from "@/lib/query/keys";
import { useRollingNumber } from "@/hooks/use-rolling-number";
import { usePortfolioQuery } from "@/hooks/queries/portfolio";
import { useRefreshStock, useStockAnalysis, useStockChart, useStockDetail, useStockNews } from "@/hooks/queries/stock";
import { useWalletStore } from "@/store/wallet-store";
import type { ChartInterval, ChartRange, MarketCandle, NewsItem, StockDetail as StockDetailData } from "@/types";
import { useI18n, type MessageKey } from "@/i18n/i18n";

const rangeMap: Record<MarketChartRange, ChartRange> = {
  "24H": "1D",
  "7D": "1W",
  "30D": "1M",
  "90D": "3M",
  "1Y": "1Y",
};

type ChartView = "simple" | "pro";

/** The range in words, after the change figure: "+$2.88 (+2.18%) past week". */
const rangeWords: Record<MarketChartRange, MessageKey> = {
  "24H": "stock.rangePastDay",
  "7D": "stock.rangePastWeek",
  "30D": "stock.rangePastMonth",
  "90D": "stock.rangePastQuarter",
  "1Y": "stock.rangePastYear",
};

const EMPTY_CANDLES: MarketCandle[] = [];
const EMPTY_NEWS: NewsItem[] = [];
type Section = "outlook" | "research" | "alerts" | "about";

/** The live price: large, tabular, and rolling between refreshes rather than up from zero. */
function LivePrice({ value }: { value: number }) {
  const { locale } = useI18n();
  const shown = useRollingNumber(value, { fromZero: false });
  return <>{formatCurrency(shown, locale)}</>;
}

/** One quiet figure in the row under the chart. */
function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-0.5 truncate font-money text-sm font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/**
 * One stock: a header with its name, one card with the live price, the change over the chosen
 * range and the chart, the trade ticket beside it, and the outlook, research, alerts and token
 * details behind one section switch.
 * `about` is server-rendered token detail, kept in the page so search engines can read it.
 */
export function StockDetail({ assetId, viewId = assetId, initialStock, initialTitle, about, related }: { assetId: string; viewId?: string; initialStock?: StockDetailData; initialTitle?: string; about?: ReactNode; related?: ReactNode }) {
  const [range, setRange] = useState<MarketChartRange>("7D");
  const [interval, setInterval] = useState<ChartInterval>("1H");
  const [mode, setMode] = useState<MarketChartMode>("candles");
  const [view, setView] = useState<ChartView>("simple");
  const [section, setSection] = useState<Section>("outlook");
  const { locale, t } = useI18n();
  const client = useQueryClient();
  const detail = useStockDetail(assetId, initialStock);
  // The address bar can be a public slug while quotes use the catalog id. The agent
  // panel reads the stock from the path, so the same record is stored under both.
  useEffect(() => {
    if (viewId === assetId || !detail.data) return;
    client.setQueryData(queryKeys.stock.detail(viewId), detail.data);
  }, [assetId, client, detail.data, viewId]);
  // The simple chart and the change over the range read candles that span the whole range.
  // Pro asks for a fixed number of candles at its interval, which can cover far less than the
  // range, so it has its own query. In the simple view both are the same request.
  const rangeChartQuery = useStockChart(assetId, rangeMap[range]);
  const proChartQuery = useStockChart(assetId, rangeMap[range], view === "pro" ? interval : undefined);
  const analysisQuery = useStockAnalysis(assetId);
  const newsQuery = useStockNews(assetId);
  const refreshStock = useRefreshStock(assetId);
  const wallet = useWalletStore((state) => state.address);
  const portfolio = usePortfolioQuery(wallet);
  const position = portfolio.data?.positions.find((item) => item.assetId === assetId && item.valueUsd > 0);
  const stock = detail.data;
  const rangeCandles = rangeChartQuery.data ?? EMPTY_CANDLES;
  const proCandles = proChartQuery.data ?? EMPTY_CANDLES;
  const analysis = analysisQuery.data;
  const news = newsQuery.data ?? EMPTY_NEWS;
  const isRefreshing = detail.isFetching;

  const proLineData = useMemo(
    () => proCandles.map((point) => ({ timestamp: point.timestamp, value: point.close })),
    [proCandles],
  );
  const simpleData = useMemo(
    () => rangeCandles.map((point) => ({ timestamp: Date.parse(point.timestamp), value: point.close })).filter(({ timestamp }) => Number.isFinite(timestamp)),
    [rangeCandles],
  );

  if (!stock && detail.isPending) return <StockDetailSkeleton about={about} related={related} title={initialTitle} />;

  if (!stock) {
    return (
      <div className="mx-auto max-w-3xl py-16">
        <ErrorState
          description={detail.error?.message ?? t("stock.loadFailed")}
          onRetry={() => void refreshStock()}
          title={t("stock.unavailableTitle")}
        />
        {about ? <section className={cn(dashboardCard, "mt-6 space-y-3 p-5 @lg:p-6")}>{about}</section> : null}
        {related ? <section className={cn(dashboardCard, "mt-6 p-5 @lg:p-6")}>{related}</section> : null}
      </div>
    );
  }

  const handleTradeConfirmed = refreshStock;
  const price = stock.priceUsd ?? rangeCandles.at(-1)?.close;
  // A longer range waits for its own candles; the previous range's are still drawn meanwhile.
  const change = range === "24H" || !rangeChartQuery.isPlaceholderData
    ? rangeChange({ range, price, change24hPct: stock.change24hPct, firstClose: rangeCandles[0]?.close })
    : undefined;
  const changeTone = !change || change.amount === 0 ? "text-muted" : change.amount > 0 ? "text-positive" : "text-negative";
  const sections = [
    { id: "outlook", label: t("stock.tabOutlook") },
    { id: "research", label: t("stock.tabResearch") },
    { id: "alerts", label: t("stock.tabAlerts") },
    ...(about ? [{ id: "about", label: t("stock.tabAbout") }] : []),
  ] as { id: Section; label: string }[];

  return (
    <div className="mx-auto max-w-[1360px] space-y-3 pb-12 @lg:space-y-4">
      <header className={cn("flex min-w-0 items-center gap-4 pb-1", rise[0])}>
        <StockLogo className="size-14 rounded-full" logoUrl={stock.logoUrl} name={stock.name} size={56} ticker={stock.ticker} />
        <div className="min-w-0">
          <h1 className="truncate font-display text-[1.75rem] leading-tight font-medium tracking-[-0.03em]">{stockDisplayName(stock.name)}</h1>
          <p className="mt-0.5 truncate text-sm text-muted">
            <span className="font-mono">{stock.ticker}</span>
            {stock.sector ? <> · {stock.sector}</> : null}
          </p>
        </div>
      </header>

      {/* Wide: chart and sections on the left, the ticket in view on the right.
          Narrow (a small window or Ask Oren open): chart, then ticket, then sections, in one column. */}
      <div className="grid grid-cols-1 items-start gap-3 @lg:gap-4 @4xl:grid-cols-[minmax(0,1fr)_320px] @6xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 @4xl:col-start-1 @4xl:row-start-1">
          <ValueChart
            actions={(
              <button
                aria-pressed={view === "pro"}
                className="min-h-8 rounded-full border border-border px-3 text-[13px] font-medium text-muted transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus aria-pressed:border-foreground aria-pressed:text-foreground pointer-coarse:min-h-11"
                onClick={() => setView(view === "pro" ? "simple" : "pro")}
                type="button"
              >
                {t("stock.chartPro")}
              </button>
            )}
            body={view === "pro" ? (
              <MarketChart
                activeRange={range}
                candleData={proCandles}
                className="min-w-0 rounded-[16px]"
                compact
                emptyDescription={t("stock.noCandles")}
                error={proChartQuery.error?.message}
                interval={interval}
                lineData={proLineData}
                loading={proChartQuery.isFetching}
                mode={mode}
                onIntervalChange={setInterval}
                onModeChange={setMode}
                onRangeChange={setRange}
                // The card above the chart already shows the price and its change.
                showSummary={false}
                symbol={stock.ticker}
                symbolLogo={<StockLogo logoUrl={stock.logoUrl} name={stock.name} ticker={stock.ticker} />}
                technical
                value={price}
              />
            ) : undefined}
            className={cn("min-h-[440px]", rise[1])}
            data={simpleData}
            emptyDescription={t("stock.noCandles")}
            error={rangeChartQuery.error?.message}
            footer={(
              <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-3 border-t border-border pt-4">
                {position ? (
                  <Stat label={t("stock.yourPosition")}>
                    {formatCurrency(position.valueUsd, locale)}
                    <span className="ms-1.5 font-normal text-muted">{formatNumber(position.quantity, locale)} {stock.ticker}</span>
                  </Stat>
                ) : null}
                <Stat label={t("stock.volume24h")}>{formatCompactCurrency(stock.volume24hUsd, locale)}</Stat>
                <Stat label={t("stock.liquidity")}>{formatCompactCurrency(stock.liquidityUsd, locale)}</Stat>
              </dl>
            )}
            heading={(
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[clamp(2rem,4cqi,2.75rem)] leading-none font-medium tracking-[-0.04em] font-money tabular-nums">
                    {typeof price === "number" ? <LivePrice value={price} /> : t("stock.unavailable")}
                  </p>
                  <p className="mt-2 text-sm">
                    <span className={cn("font-medium font-money tabular-nums", changeTone)}>
                      {change ? `${formatSignedCurrency(change.amount, locale)} (${formatPercent(change.percent, locale)})` : MISSING_VALUE}
                    </span>{" "}
                    <span className="text-muted">{t(rangeWords[range])}</span>
                  </p>
                </div>
                <button
                  aria-label={t("stock.refresh")}
                  className="grid size-10 shrink-0 place-items-center rounded-full text-muted transition-[background-color,transform] duration-150 hover:bg-panel-subtle hover:text-foreground active:scale-95 focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50 pointer-coarse:size-11"
                  disabled={isRefreshing}
                  onClick={() => void refreshStock()}
                  title={t("stock.refresh")}
                  type="button"
                >
                  <RefreshCwIcon aria-hidden="true" className={cn(isRefreshing && "motion-safe:animate-spin")} size={16} strokeWidth={1.5} />
                </button>
              </div>
            )}
            loading={rangeChartQuery.isFetching}
            onRangeChange={setRange}
            range={range}
            rangeSwitchId="stock-range"
            title={t("stock.priceTitle")}
          />
        </div>

        <div className={cn("min-w-0 @4xl:sticky @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1 @4xl:self-start @4xl:top-[calc(var(--shell-header,0px)+0.75rem)]", rise[2])}>
          <StockTradeTicket
            key={stock.assetId}
            limitZones={analysis?.technicalBrief?.limitZones}
            onConfirmed={handleTradeConfirmed}
            stock={stock}
          />
        </div>

        <div className="min-w-0 @4xl:col-start-1 @4xl:row-start-2">
          <section aria-label={t("stock.sections")} className={cn("space-y-3", rise[3])}>
            <PillSwitch id="stock-section" label={t("stock.sections")} onChange={setSection} options={sections} value={section} />
            {/* Every panel stays mounted so loaded research and alert drafts survive switching, and the server-rendered details stay in the page. */}
            <div hidden={section !== "outlook"}>
              <StockMarketOutlook analysis={analysis} analysisLoading={analysisQuery.isPending} news={news} newsLoading={newsQuery.isPending} stock={stock} />
              <StockHolders assetId={stock.assetId} />
            </div>
            <div hidden={section !== "research"}><StockResearchPanel assetId={stock.assetId} /></div>
            <div hidden={section !== "alerts"}><StockPriceAlerts stock={stock} /></div>
            {about ? (
              <div className={cn(dashboardCard, "space-y-3 p-5 @lg:p-6")} hidden={section !== "about"}>
                {about}
              </div>
            ) : null}
            {!about && stock.marketData ? <p className="text-xs leading-5 text-muted">{t("stock.sourceRetrieved", { time: formatRelativeTime(stock.marketData.retrievedAt, locale, { justNow: t("common.justNow"), unknown: t("common.unknown") }) })}</p> : null}
          </section>
        </div>
      </div>
      {related ? <section className={cn(dashboardCard, "p-5 @lg:p-6")}>{related}</section> : null}
    </div>
  );
}
