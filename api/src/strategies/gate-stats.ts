import type { WindowStats } from '../../types/strategies';
import type { EquityPoint } from '../paper/backtest';

const DAY = 24 * 60 * 60 * 1000;
export const YEAR = 365.25 * DAY;

/** Trading cost and turnover per year, against the run's average equity. */
export function costRates(run: {
  equity: EquityPoint[];
  costUsdc: number;
  tradedUsdc: number;
}) {
  const years = span(run.equity) / YEAR;
  const average =
    run.equity.reduce((s, p) => s + p.equityUsdc, 0) /
    Math.max(1, run.equity.length);
  if (years <= 0 || average <= 0)
    return { costPctPerYear: 0, turnoverPerYear: 0 };
  return {
    costPctPerYear: (100 * run.costUsdc) / average / years,
    turnoverPerYear: run.tradedUsdc / average / years,
  };
}

/** Behaviour of an equity curve inside a window, measured from the window's first point. */
export function windowStats(
  curve: EquityPoint[],
  window: { from: number; to: number },
  changes?: number[],
): WindowStats | null {
  const pts = curve.filter((p) => p.at >= window.from && p.at < window.to);
  if (pts.length < 2) return null;
  const start = pts[0].equityUsdc;
  const end = pts.at(-1)!.equityUsdc;
  const years = span(pts) / YEAR;
  let peak = start;
  let drop = 0;
  for (const p of pts) {
    peak = Math.max(peak, p.equityUsdc);
    drop = Math.max(drop, 1 - p.equityUsdc / peak);
  }
  const stats: WindowStats = {
    returnPct: 100 * (end / start - 1),
    cagrPct: years > 0 ? 100 * ((end / start) ** (1 / years) - 1) : 0,
    maxDrawdownPct: 100 * drop,
    investedPct: (100 * pts.filter((p) => p.positions > 0).length) / pts.length,
  };
  if (changes)
    stats.changesPerYear =
      years > 0
        ? changes.filter((t) => t >= pts[0].at && t <= pts.at(-1)!.at).length /
          years
        : 0;
  return stats;
}

export const span = (pts: EquityPoint[]) =>
  pts.length > 1 ? pts.at(-1)!.at - pts[0].at : 0;
