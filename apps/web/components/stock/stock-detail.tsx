"use client";

import {
  Activity as ActivityIcon,
  CandlestickChart as CandlestickChartIcon,
  ChartColumn as ChartColumnIcon,
  Droplets as DropletsIcon,
  RefreshCw as RefreshCwIcon,
  Wallet as WalletIcon,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { MarketChart, type MarketChartMode, type MarketChartRange } from "@/components/charts";
import { ValueChart } from "@/components/charts/value-chart";
import { StockLogo } from "@/components/stock/stock-logo";
import { joinList, listedTokenSymbols } from "@/lib/seo-stock-facts";
import { stockDisplayName } from "@/lib/seo-stock";
import { StockPriceAlerts } from "@/components/stock/price-alerts";
import { StockHolders } from "@/components/stock/stock-holders";
import { StockMarketOutlook } from "@/components/stock/stock-market-outlook";
import { StockDetailSkeleton } from "@/components/stock/stock-detail-skeleton";
import { StockResearchPanel } from "@/components/stock/stock-research";
import { StockTradeTicket } from "@/components/trading";
import {
  ErrorState,
  cn,
  formatCompactCurrency,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRelativeTime,
} from "@/components/ui";
import { StatTile, dashboardCard, rise } from "@/components/ui/dashboard-card";
import { PillSwitch } from "@/components/ui/pill-switch";
import { queryKeys } from "@/lib/query/keys";
import { useRollingNumber } from "@/hooks/use-rolling-number";
import { usePortfolioQuery } from "@/hooks/queries/portfolio";
import { useRefreshStock, useStockAnalysis, useStockChart, useStockDetail, useStockNews } from "@/hooks/queries/stock";
import { useWalletStore } from "@/store/wallet-store";
import type { ChartInterval, ChartRange, MarketCandle, NewsItem, StockDetail as StockDetailData } from "@/types";
import { useI18n } from "@/i18n/i18n";

const rangeMap: Record<MarketChartRange, ChartRange> = {
  "24H": "1D",
  "7D": "1W",
  "30D": "1M",
  "90D": "3M",
  "1Y": "1Y",
};

type ChartView = "simple" | "pro";

const EMPTY_CANDLES: MarketCandle[] = [];
const EMPTY_NEWS: NewsItem[] = [];
type Section = "outlook" | "research" | "alerts" | "about";

/** The live price: large, tabular, and rolling between refreshes rather than up from zero. */
function LivePrice({ value }: { value: number }) {
  const { locale } = useI18n();
  const shown = useRollingNumber(value, { fromZero: false });
  return <>{formatCurrency(shown, locale)}</>;
}

/**
 * One stock: a header with the live price, a row of tiles, the chart beside the trade ticket,
 * and the outlook, research, alerts and token details behind one section switch.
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
  const chartQuery = useStockChart(assetId, rangeMap[range], interval);
  const analysisQuery = useStockAnalysis(assetId);
  const newsQuery = useStockNews(assetId);
  const refreshStock = useRefreshStock(assetId);
  const wallet = useWalletStore((state) => state.address);
  const portfolio = usePortfolioQuery(wallet);
  const position = portfolio.data?.positions.find((item) => item.assetId === assetId && item.valueUsd > 0);
  const stock = detail.data;
  const chart = chartQuery.data ?? EMPTY_CANDLES;
  const chartError = chartQuery.error?.message;
  const analysis = analysisQuery.data;
  const news = newsQuery.data ?? EMPTY_NEWS;
  const isRefreshing = detail.isFetching;

  const lineData = useMemo(
    () => chart.map((point) => ({ timestamp: point.timestamp, value: point.close })),
    [chart],
  );
  const simpleData = useMemo(
    () => lineData.map((point) => ({ timestamp: Date.parse(point.timestamp), value: point.value })).filter(({ timestamp }) => Number.isFinite(timestamp)),
    [lineData],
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
  const symbolList = listedTokenSymbols(stock);
  const symbols = symbolList.some((symbol) => symbol.toUpperCase() !== stock.ticker.trim().toUpperCase())
    ? t("stock.tokenSymbols", { symbols: joinList(symbolList) })
    : undefined;
  const price = stock.priceUsd ?? chart.at(-1)?.close;
  const change = stock.change24hPct;
  const changeTone = change === undefined || change === 0 ? "text-muted" : change > 0 ? "text-positive" : "text-negative";
  const compactUsd = (value?: number) => typeof value === "number" && Number.isFinite(value)
    ? formatCompactCurrency(value, locale)
    : t("stock.unavailable");
  const sections = [
    { id: "outlook", label: t("stock.tabOutlook") },
    { id: "research", label: t("stock.tabResearch") },
    { id: "alerts", label: t("stock.tabAlerts") },
    ...(about ? [{ id: "about", label: t("stock.tabAbout") }] : []),
  ] as { id: Section; label: string }[];

  return (
    <div className="mx-auto max-w-[1360px] space-y-3 pb-12 @lg:space-y-4">
      <header className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-2", rise[0])}>
        <div className="flex min-w-0 items-center gap-4">
          <StockLogo className="size-14 rounded-full" logoUrl={stock.logoUrl} name={stock.name} size={56} ticker={stock.ticker} />
          <div className="min-w-0">
            <h1 className="truncate font-display text-[1.75rem] leading-tight font-medium tracking-[-0.03em]">{stockDisplayName(stock.name)}</h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted">
              <span className="font-mono">{stock.ticker}</span>
              {stock.sector ? <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-text ring-1 ring-brand-line">{stock.sector}</span> : null}
            </p>
            {symbols ? <p className="mt-1 text-sm text-muted">{symbols}</p> : null}
          </div>
        </div>
        <div className="flex items-end gap-3">
          <div className="text-end">
            <p className="text-[clamp(2rem,4cqi,2.75rem)] leading-none font-medium tracking-[-0.04em] font-money tabular-nums">
              {typeof price === "number" ? <LivePrice value={price} /> : t("stock.unavailable")}
            </p>
            <p className="mt-2 flex items-center justify-end gap-2 text-xs text-muted">
              <span className={cn("rounded-full px-2 py-0.5 font-semibold font-money tabular-nums", changeTone, (change ?? 0) > 0 && "bg-positive/10", (change ?? 0) < 0 && "bg-negative/10")}>
                {formatPercent(change, locale)}
              </span>
              {t("portfolio.col24h")}
            </p>
          </div>
          <button
            aria-label={t("stock.refresh")}
            className="grid size-10 shrink-0 place-items-center rounded-full border border-border text-muted transition-[background-color,transform] duration-150 hover:bg-panel-subtle hover:text-foreground active:scale-95 focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50 pointer-coarse:size-11"
            disabled={isRefreshing}
            onClick={() => void refreshStock()}
            title={t("stock.refresh")}
            type="button"
          >
            <RefreshCwIcon aria-hidden="true" className={cn(isRefreshing && "motion-safe:animate-spin")} size={16} strokeWidth={1.5} />
          </button>
        </div>
      </header>

      {/* Tiles share the row evenly at any width, so a narrow page (for example with Ask Oren open)
          never leaves one tile stranded on its own line. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10.5rem),1fr))] gap-3 @lg:gap-4">
        <StatTile className={rise[1]} compact icon={ActivityIcon} label={t("portfolio.col24h")} valueClassName={changeTone}>
          {change === undefined ? t("stock.unavailable") : formatPercent(change, locale)}
        </StatTile>
        <StatTile className={rise[2]} compact icon={ChartColumnIcon} label={t("stock.volume24h")}>{compactUsd(stock.volume24hUsd)}</StatTile>
        <StatTile className={rise[3]} compact icon={DropletsIcon} label={t("stock.liquidity")}>{compactUsd(stock.liquidityUsd)}</StatTile>
        {position ? (
          <StatTile className={rise[4]} compact icon={WalletIcon} label={t("stock.yourPosition")}>
            {formatCurrency(position.valueUsd, locale)}
            <span className="mt-1 block text-sm font-normal tracking-normal text-muted">{formatNumber(position.quantity, locale)} {stock.ticker}</span>
          </StatTile>
        ) : null}
      </div>

      {/* Wide: chart and sections on the left, the ticket in view on the right.
          Narrow (a small window or Ask Oren open): chart, then ticket, then sections, in one column. */}
      <div className="grid grid-cols-1 items-start gap-3 @lg:gap-4 @4xl:grid-cols-[minmax(0,1fr)_320px] @6xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 @4xl:col-start-1 @4xl:row-start-1">
          <ValueChart
            actions={(
              <PillSwitch
                id="stock-chart-view"
                label={t("stock.chartView")}
                onChange={setView}
                options={[{ id: "simple", label: t("stock.chartSimple") }, { id: "pro", label: t("stock.chartPro") }]}
                size="sm"
                value={view}
              />
            )}
            body={view === "pro" ? (
              <MarketChart
                activeRange={range}
                candleData={chart}
                changePct={stock.change24hPct}
                className="min-w-0 rounded-[16px]"
                compact
                emptyDescription={t("stock.noCandles")}
                error={chartError}
                interval={interval}
                lineData={lineData}
                loading={chartQuery.isFetching}
                mode={mode}
                onIntervalChange={setInterval}
                onModeChange={setMode}
                onRangeChange={setRange}
                symbol={stock.ticker}
                symbolLogo={<StockLogo logoUrl={stock.logoUrl} name={stock.name} ticker={stock.ticker} />}
                technical
                value={price}
              />
            ) : undefined}
            className={cn("min-h-[440px]", rise[5])}
            data={simpleData}
            emptyDescription={t("stock.noCandles")}
            error={chartError}
            icon={CandlestickChartIcon}
            loading={chartQuery.isFetching}
            onRangeChange={setRange}
            range={range}
            rangeSwitchId="stock-range"
            title={t("stock.priceTitle")}
          />
        </div>

        <div className={cn("min-w-0 @4xl:sticky @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1 @4xl:self-start @4xl:top-[calc(var(--shell-header,0px)+0.75rem)]", rise[5])}>
          <StockTradeTicket
            key={stock.assetId}
            limitZones={analysis?.technicalBrief?.limitZones}
            onConfirmed={handleTradeConfirmed}
            stock={stock}
          />
        </div>

        <div className="min-w-0 @4xl:col-start-1 @4xl:row-start-2">
          <section aria-label={t("stock.sections")} className={cn("space-y-3", rise[6])}>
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
