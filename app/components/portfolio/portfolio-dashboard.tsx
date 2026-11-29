"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import type { MarketChartRange } from "@/components/charts/market-chart";
import { Button, ErrorState } from "@/components/ui";
import { ValleyPanel } from "@/components/brand/valley-panel";
import { usePortfolioRefresh } from "@/hooks/use-portfolio-refresh";
import { useOrenAuth } from "@/components/auth/auth-context";
import { RestoreActions, restoreBlocked } from "@/components/auth/restore-actions";
import { useT } from "@/i18n/i18n";
import { usePortfolioStore } from "@/store/portfolio-store";
import { useWalletStore } from "@/store/wallet-store";
import type { PortfolioRange } from "@/types";
import { PortfolioSkeleton } from "./portfolio-skeleton";
import { PortfolioAllocation, PortfolioSummaryCard } from "./portfolio-summary-card";
import { PortfolioTables } from "./portfolio-tables";
import { PrivateBalanceCard } from "./private-balance";

const MarketChart = dynamic(() => import("@/components/charts/market-chart").then((mod) => mod.MarketChart));
const chartRangeToPortfolioRange: Record<MarketChartRange, PortfolioRange> = {
  "24H": "1D",
  "7D": "1W",
  "30D": "1M",
  "90D": "3M",
  "1Y": "1Y",
};

export function PortfolioDashboard() {
  const auth = useOrenAuth();
  const t = useT();
  const wallet = useWalletStore((state) => state.address);
  const connected = useWalletStore((state) => state.connected);
  const portfolio = usePortfolioStore((state) => state.portfolio);
  const history = usePortfolioStore((state) => state.history);
  const historyKey = usePortfolioStore((state) => state.historyKey);
  const activity = usePortfolioStore((state) => state.activity);
  const isLoading = usePortfolioStore((state) => state.isLoading);
  const isHistoryLoading = usePortfolioStore((state) => state.isHistoryLoading);
  const historyError = usePortfolioStore((state) => state.historyError);
  const error = usePortfolioStore((state) => state.error);
  const reset = usePortfolioStore((state) => state.reset);
  const selectedRange = usePortfolioStore((state) => state.selectedRange);
  const selectRange = usePortfolioStore((state) => state.selectRange);
  const range = (Object.keys(chartRangeToPortfolioRange) as MarketChartRange[]).find((key) => chartRangeToPortfolioRange[key] === selectedRange) ?? "7D";
  const [hidden, setHidden] = useState(false);
  const refresh = usePortfolioRefresh(chartRangeToPortfolioRange[range]);
  const loadPortfolio = usePortfolioStore((state) => state.loadPortfolio);
  const loadActivity = usePortfolioStore((state) => state.loadActivity);
  const loadHistory = usePortfolioStore((state) => state.loadHistory);

  useEffect(() => {
    if (!wallet || !connected) {
      reset();
      return;
    }
    void loadPortfolio(wallet, false);
    void loadActivity(wallet);
  }, [connected, loadActivity, loadPortfolio, reset, wallet]);

  useEffect(() => {
    if (wallet && connected) void loadHistory(wallet, selectedRange, false);
  }, [connected, loadHistory, selectedRange, wallet]);

  const historyMatches = historyKey === `${wallet}:${selectedRange}`;
  const chartData = useMemo(() => (historyMatches ? history : []).map((snapshot) => ({
    timestamp: snapshot.timestamp,
    value: snapshot.totalValueUsd,
  })), [history, historyMatches]);

  if (!connected) {
    if (!auth.ready && !restoreBlocked(auth)) {
      return (
        <div className="space-y-4">
          <p className="sr-only" role="status">{t("portfolio.restoringTitle")}</p>
          <PortfolioSkeleton />
        </div>
      );
    }
    return (
      <ValleyPanel
        className="mx-auto max-w-[75rem]"
        mascot={auth.authenticated && !auth.error ? "processing" : "idle"}
        action={
          restoreBlocked(auth) ? <RestoreActions signInLabel={t("portfolio.signIn")} />
            : auth.authenticated
              ? auth.error && <Button disabled={auth.busy} onClick={() => void auth.createWallet()} variant="primary">{t("portfolio.retryWallet")}</Button>
              : <Button disabled={auth.configured === false} onClick={auth.open} onFocus={auth.prefetch} onPointerEnter={auth.prefetch} onTouchStart={auth.prefetch} variant="primary">{t("portfolio.signIn")}</Button>
        }
        description={restoreBlocked(auth) ? t("auth.restoreSlow") : auth.authenticated ? auth.error || t("portfolio.preparingDescription") : auth.configured === false ? t("account.signInUnavailable") : t("portfolio.signedOutDescription")}
        title={restoreBlocked(auth) ? t("auth.restoreSlowTitle") : auth.authenticated ? auth.error ? t("portfolio.walletRetryTitle") : t("portfolio.preparingTitle") : t("portfolio.signedOutTitle")}
      />
    );
  }

  const current = portfolio?.wallet === wallet ? portfolio : undefined;
  if (!current) {
    return error && !isLoading ? <ErrorState description={error} onRetry={() => void refresh()} /> : <PortfolioSkeleton />;
  }

  return (
    <div className="mx-auto max-w-[75rem] space-y-5 @lg:space-y-7">
      {error ? <ErrorState description={error} onRetry={() => void refresh()} /> : null}
      {historyError && history.length > 0 ? <p className="text-sm text-muted" role="status">{t("common.chartUnavailable")}: {historyError}</p> : null}
      <PortfolioSummaryCard
        hidden={hidden}
        onDeposit={auth.openDeposit}
        onToggleHidden={() => setHidden(!hidden)}
        portfolio={current}
        privateBalance={<PrivateBalanceCard hidden={hidden} />}
      />
      <div className="grid gap-5 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @lg:gap-7">
        <section aria-labelledby="portfolio-history-title" className="flex min-w-0 flex-col rounded-[20px] border border-border bg-panel p-5 @lg:p-6">
          <h2 className="text-sm font-medium text-muted" id="portfolio-history-title">{t("portfolio.valueHistory")}</h2>
          {hidden ? (
            <p className="mt-4 grid h-[220px] place-items-center text-sm text-muted">••••••</p>
          ) : (
            <MarketChart
              activeRange={range}
              className="flex-1 rounded-none border-0 bg-transparent p-0 shadow-none"
              compact
              error={history.length === 0 ? historyError : undefined}
              lineData={chartData}
              loading={!historyMatches || isHistoryLoading}
              mode="line"
              onRangeChange={(next) => selectRange(chartRangeToPortfolioRange[next])}
              showSummary={false}
            />
          )}
        </section>
        <PortfolioAllocation hidden={hidden} portfolio={current} />
      </div>
      <PortfolioTables
        activity={activity}
        hidden={hidden}
        isLoading={isLoading}
        onRefresh={() => void refresh()}
        positions={current.positions}
      />
    </div>
  );
}
