"use client";

import { useMemo, useState } from "react";
import type { MarketChartRange } from "@/components/charts/market-chart";
import { Button, ErrorState, cn } from "@/components/ui";
import { ValleyPanel } from "@/components/brand/valley-panel";
import { usePortfolioRefresh } from "@/hooks/use-portfolio-refresh";
import { usePortfolioActivityQuery, usePortfolioHistoryQuery, usePortfolioQuery } from "@/hooks/queries/portfolio";
import { useOrenAuth } from "@/components/auth/auth-context";
import { RestoreActions, restoreBlocked } from "@/components/auth/restore-actions";
import { useT } from "@/i18n/i18n";
import { usePortfolioStore } from "@/store/portfolio-store";
import { weeklyRewardsEnabled } from "@/services/environment";
import { useWalletStore } from "@/store/wallet-store";
import type { PortfolioRange } from "@/types";
import { PortfolioSkeleton } from "./portfolio-skeleton";
import { PortfolioAllocation, PortfolioStatTiles, dashboardCard, rise } from "./portfolio-summary-card";
import { PortfolioTables } from "./portfolio-tables";
import { PortfolioValueChart } from "./portfolio-value-chart";
import { WeeklyRewards } from "./weekly-rewards";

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
  const selectedRange = usePortfolioStore((state) => state.selectedRange);
  const selectRange = usePortfolioStore((state) => state.selectRange);
  const range = (Object.keys(chartRangeToPortfolioRange) as MarketChartRange[]).find((key) => chartRangeToPortfolioRange[key] === selectedRange) ?? "7D";
  const [hidden, setHidden] = useState(false);
  const refresh = usePortfolioRefresh();
  const activeWallet = connected ? wallet : undefined;
  const portfolioQuery = usePortfolioQuery(activeWallet);
  const activityQuery = usePortfolioActivityQuery(activeWallet);
  const historyQuery = usePortfolioHistoryQuery(activeWallet, selectedRange);
  const portfolio = portfolioQuery.data;
  const history = historyQuery.data;
  const historyError = historyQuery.error?.message;
  // Portfolio and activity fail separately; each shows its own message.
  const error = portfolioQuery.error?.message ?? activityQuery.error?.message;

  const chartData = useMemo(() => (history ?? []).map((snapshot) => ({
    timestamp: Date.parse(snapshot.timestamp),
    value: snapshot.totalValueUsd,
  })), [history]);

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
        className="mx-auto max-w-[90rem]"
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
    return error && !portfolioQuery.isFetching ? <ErrorState description={error} onRetry={() => void refresh()} /> : <PortfolioSkeleton />;
  }

  return (
    <div className="mx-auto max-w-[90rem] space-y-3 @lg:space-y-4">
      {error ? <ErrorState description={error} onRetry={() => void refresh()} /> : null}
      {historyError && chartData.length > 0 ? <p className="text-sm text-muted" role="status">{t("common.chartUnavailable")}: {historyError}</p> : null}
      <PortfolioStatTiles
        hidden={hidden}
        onDeposit={auth.openDeposit}
        onToggleHidden={() => setHidden(!hidden)}
        portfolio={current}
      />
      <div className="grid gap-3 @lg:gap-4 @5xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <PortfolioValueChart
          className={rise[4]}
          data={chartData}
          error={chartData.length === 0 ? historyError : undefined}
          hidden={hidden}
          loading={historyQuery.isPending}
          onRangeChange={(next) => selectRange(chartRangeToPortfolioRange[next])}
          range={range}
        />
        <PortfolioAllocation className={rise[5]} hidden={hidden} portfolio={current} />
      </div>
      {weeklyRewardsEnabled && auth.userId && !hidden && <WeeklyRewards key={auth.userId} />}
      <PortfolioTables
        activity={activityQuery.data ?? []}
        className={cn(dashboardCard, "scroll-mt-28 p-3 @lg:p-5", rise[6])}
        id="portfolio-positions"
        hidden={hidden}
        isLoading={portfolioQuery.isFetching}
        onRefresh={() => void refresh()}
        positions={current.positions}
      />
    </div>
  );
}
