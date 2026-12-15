import { simulateWeights, type BacktestAsset } from '../paper/backtest';
import { alignHolders, type HolderObservation } from './holder-history';

const DAY = 86400000;
const variants = ['momentum', 'growth', 'flow', 'both'] as const;

// Offline only. Study every variant on the same dates and with the same execution costs.
export function holderStudy(
  asset: BacktestAsset,
  history: HolderObservation[],
) {
  const sessions = asset.hourly.map(
    (bar) => Math.floor(+bar.timestamp / DAY) * DAY,
  );
  const data = alignHolders(sessions, history);
  const start = Math.max(
    21,
    sessions.findIndex((at) => at > history[0]?.fetchedAt),
    sessions.length - 180,
  );
  const end = sessions.at(-1);
  if (
    start >= sessions.length ||
    !end ||
    end - sessions[start] < 90 * DAY ||
    history.filter(
      (r) => r.fetchedAt < end && r.fetchedAt >= sessions[start] - 2 * DAY,
    ).length < 90
  )
    return {
      ready: false,
      reason: 'Need 90 days of observed snapshots overlapping cached sessions.',
    };
  const byDay = new Map(sessions.map((at, i) => [at, i]));
  const from = sessions[start];
  const to = end + DAY;
  const results = variants.map((variant) => {
    const growth = variant === 'growth' || variant === 'both';
    const flow = variant === 'flow' || variant === 'both';
    const incomplete = sessions.some(
      (_, i) =>
        i >= start &&
        ((growth && data.growth30dPct[i] === null) ||
          (flow && data.whaleNetFlowPct[i] === null)),
    );
    if (incomplete) return { variant, available: false };
    const run = simulateWeights([asset], {
      schedule: 'daily',
      from,
      to,
      targets: (ctx) => {
        const i = byDay.get(Math.floor(ctx.at / DAY) * DAY);
        const prices = ctx.closes.get(asset.asset) ?? [];
        const momentum =
          prices.length >= 21 &&
          prices[prices.length - 1] > prices[prices.length - 21];
        const eligible =
          i !== undefined &&
          momentum &&
          (!growth || (data.growth30dPct[i] ?? 0) > 0) &&
          (!flow || (data.whaleNetFlowPct[i] ?? -1) >= 0);
        return new Map([[asset.asset, eligible ? 1 : 0]]);
      },
    });
    let peak = 0,
      drawdown = 0;
    for (const point of run.equity) {
      peak = Math.max(peak, point.equityUsdc);
      if (peak > 0) drawdown = Math.max(drawdown, 1 - point.equityUsdc / peak);
    }
    return {
      variant,
      available: true,
      finalEquity: run.equity.at(-1)?.equityUsdc,
      drawdown,
      cost: run.costUsdc,
      turnoverUsdc: run.tradedUsdc,
      fills: run.fills,
    };
  });
  return { ready: true, from, to, results };
}
