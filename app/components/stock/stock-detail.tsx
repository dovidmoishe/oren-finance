"use client";

import { ChevronLeft as ChevronLeftIcon, RefreshCw as RefreshCwIcon } from "lucide-react";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { MarketChart, type MarketChartMode, type MarketChartRange } from "@/components/charts";
import { MarketStockLogo } from "@/components/markets/market-stock-logo";
import { StockPriceAlerts } from "@/components/stock/price-alerts";
import { StockMarketOutlook } from "@/components/stock/stock-market-outlook";
import { StockResearchPanel } from "@/components/stock/stock-research";
import { StockTradeTicket } from "@/components/trading";
import {
  Button,
  ErrorState,
  Skeleton,
  cn,
  formatRelativeTime,
} from "@/components/ui";
import { useStockStore } from "@/store";
import type { ChartInterval, ChartRange } from "@/types";
import { useI18n } from "@/i18n/i18n";
import { StockRidge } from "./stock-ridge";

const rangeMap: Record<MarketChartRange, ChartRange> = {
  "24H": "1D",
  "7D": "1W",
  "30D": "1M",
  "90D": "3M",
  "1Y": "1Y",
};

function DetailSkeleton({ title }: { title?: string }) {
  return (
    <div className="mx-auto max-w-[1360px] space-y-4 pb-12">
      {title ? <h1 className="font-display text-base font-semibold">{title}</h1> : <Skeleton className="h-8 w-48" />}
      <div className="grid items-stretch gap-4 @3xl:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-[320px]" />
        <Skeleton className="h-[320px]" />
      </div>
      <Skeleton className="h-72 rounded-[20px]" />
    </div>
  );
}

export function StockDetail({ assetId, initialTitle }: { assetId: string; initialTitle?: string }) {
  const requestedAssetId = useStockStore((state) => state.requestedAssetId);
  const stock = useStockStore((state) => state.selected);
  const chart = useStockStore((state) => state.chart);
  const analysis = useStockStore((state) => state.analysis);
  const news = useStockStore((state) => state.news);
  const isLoading = useStockStore((state) => state.isLoading);
  const isChartLoading = useStockStore((state) => state.isChartLoading);
  const isAnalysisLoading = useStockStore((state) => state.isAnalysisLoading);
  const isNewsLoading = useStockStore((state) => state.isNewsLoading);
  const error = useStockStore((state) => state.error);
  const chartError = useStockStore((state) => state.chartError);
  const loadStock = useStockStore((state) => state.loadStock);
  const loadChart = useStockStore((state) => state.loadChart);
  const reset = useStockStore((state) => state.reset);
  const [range, setRange] = useState<MarketChartRange>("7D");
  const [interval, setInterval] = useState<ChartInterval>("1H");
  const [mode, setMode] = useState<MarketChartMode>("candles");
  const { locale, t } = useI18n();

  useEffect(() => {
    void loadStock(assetId, "1W", "1H");
    return reset;
  }, [assetId, loadStock, reset]);

  const lineData = useMemo(
    () => chart.map((point) => ({ timestamp: point.timestamp, value: point.close })),
    [chart],
  );

  // The first render precedes the loading effect; an idle or previous route's
  // state is not a failed request for this stock.
  if (requestedAssetId !== assetId || (isLoading && !stock)) return <DetailSkeleton title={initialTitle} />;

  if (!stock) {
    return (
      <div className="mx-auto max-w-3xl py-16">
        <ErrorState
          description={error ?? t("stock.loadFailed")}
          onRetry={() => void loadStock(assetId, rangeMap[range], interval)}
          title={t("stock.unavailableTitle")}
        />
      </div>
    );
  }

  const handleRangeChange = (nextRange: MarketChartRange) => {
    setRange(nextRange);
    void loadChart(assetId, rangeMap[nextRange], interval);
  };

  const handleIntervalChange = (next: ChartInterval) => {
    setInterval(next);
    void loadChart(assetId, rangeMap[range], next);
  };

  const handleTradeConfirmed = () => loadStock(assetId, rangeMap[range], interval);

  return (
    <div className="mx-auto max-w-[1360px] space-y-4 pb-12">
      <div className="relative isolate flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-[16px] border border-border bg-panel px-4 py-3.5">
        <StockRidge values={lineData.map((point) => point.value)} />
        <div className="flex min-w-0 items-center gap-3">
          <Link className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted hover:text-foreground" href="/app/markets">
            <ChevronLeftIcon color="currentColor" size={14} strokeWidth={1.8} />
            {t("stock.back")}
          </Link>
          <span aria-hidden className="text-border-strong">/</span>
          <h1 className="truncate font-display text-base font-semibold">{stock.name} <span className="ml-1 font-mono text-xs font-normal text-muted">${stock.ticker}</span></h1>
        </div>
        <Button aria-label={t("stock.refresh")} className="h-8 w-8" disabled={isLoading} onClick={() => void loadStock(assetId, rangeMap[range], interval)} size="icon" variant="ghost">
          <RefreshCwIcon className={cn(isLoading && "animate-spin")} color="currentColor" size={15} strokeWidth={1.8} />
        </Button>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 @3xl:grid-cols-[minmax(0,1fr)_320px]">
        <MarketChart
          compact
          technical
          symbol={stock.ticker}
          symbolLogo={<MarketStockLogo stock={stock} />}
          interval={interval}
          onIntervalChange={handleIntervalChange}
          activeRange={range}
          candleData={chart}
          changePct={stock.change24hPct}
          className="min-w-0 rounded-[16px]"
          emptyDescription={t("stock.noCandles")}
          error={chartError}
          lineData={lineData}
          loading={isChartLoading}
          mode={mode}
          onModeChange={setMode}
          onRangeChange={handleRangeChange}
          value={stock.priceUsd ?? chart.at(-1)?.close}
        />
        <StockTradeTicket
          key={stock.assetId}
          limitZones={analysis?.technicalBrief?.limitZones}
          onConfirmed={handleTradeConfirmed}
          stock={stock}
        />
      </div>

      <StockPriceAlerts stock={stock} />
      {stock.marketData ? <p className="text-xs leading-5 text-muted">{t('stock.sourceRetrieved', { source: stock.marketData.source, time: formatRelativeTime(stock.marketData.retrievedAt, locale, { justNow: t('common.justNow'), unknown: t('common.unknown') }) })}</p> : null}
      <StockMarketOutlook analysis={analysis} news={news} stock={stock} analysisLoading={isAnalysisLoading} newsLoading={isNewsLoading} />
      <StockResearchPanel assetId={stock.assetId} />
    </div>
  );
}
