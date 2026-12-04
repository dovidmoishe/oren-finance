import type { GateReport } from '../../types/strategies';
import marketSwitchReport from './builtin-reports/market-switch.json';
/**
 * Oren's built-in strategies. They are source run in the same sandbox as the
 * ones the agent writes, so a built-in is only a strategy Oren wrote and
 * tested, not a separate engine.
 */

/**
 * Hold one asset while the market index (QQQ) closes above its average, cash
 * otherwise. Read every rebalance, or once a month and kept for the month.
 * Same rule as `switchedTargets` in the backtest engine.
 */
export const MARKET_SWITCH = String.raw`
const params = {
  asset: { type: "asset", label: "What to hold while the switch is on", default: "QQQ" },
  average_days: { type: "integer", label: "Average length in trading days", min: 20, max: 250, default: 200, step: 10 },
  check: { type: "enum", label: "How often the switch is read", options: ["monthly", "daily"], default: "monthly" },
  min_breadth_pct: { type: "integer", label: "Share of the assets above their 20-day average", min: 0, max: 100, default: 0, step: 5 },
};

function read(ctx, p) {
  const closes = ctx.indexCloses;
  const average = priorAverage(closes, p.average_days);
  const last = closes.length ? closes[closes.length - 1] : null;
  const indexOn = average !== null && last >= average;
  const breadthOn = ctx.breadthPct !== null && ctx.breadthPct >= p.min_breadth_pct;
  return { month: utcMonth(ctx.at), readAt: ctx.at, last, average, breadth: ctx.breadthPct, on: indexOn && breadthOn };
}

function evaluate(ctx, p, state) {
  const month = utcMonth(ctx.at);
  const held = p.check === "monthly" && state !== null && state.month === month;
  const r = held ? state : read(ctx, p);
  const checks = [{
    id: "index_above_average",
    label: "QQQ above its " + p.average_days + "-day average",
    value: r.last,
    threshold: r.average,
    pass: r.average !== null && r.last >= r.average,
  }];
  if (p.min_breadth_pct > 0)
    checks.push({
      id: "breadth",
      label: "At least " + p.min_breadth_pct + "% of assets above their 20-day average",
      value: r.breadth,
      threshold: p.min_breadth_pct,
      pass: r.breadth !== null && r.breadth >= p.min_breadth_pct,
    });
  if (held)
    checks.push({
      id: "monthly_reading",
      label: "Switch read on " + new Date(r.readAt).toISOString().slice(0, 10) + " and kept for the month",
      value: null,
      threshold: null,
      pass: true,
    });
  const targets = {};
  if (r.on) targets[p.asset] = 1;
  return { targets, checks, state: r };
}
`;

export interface BuiltinStrategy {
  name: string;
  summary: string;
  source: string;
  /** Assets a run starts with unless the user picks others. */
  assets: string[];
  /**
   * The gate report for exactly this source, made from the full history by
   * `scripts/strategy-gates.ts --builtin <slug> --out` and shipped with the
   * code, since the app has no 27-year price history. Recorded only when its
   * hash matches the source.
   */
  report?: GateReport;
}

export const BUILTINS: Record<string, BuiltinStrategy> = {
  'market-switch': {
    name: 'Market switch',
    summary:
      'Hold QQQ while it closes above its 200-day average and move to cash when it closes below, read once a month. It aims to sit out long crashes and lags in sharp rebounds.',
    source: MARKET_SWITCH,
    assets: ['QQQ'],
    report: marketSwitchReport as unknown as GateReport,
  },
};
