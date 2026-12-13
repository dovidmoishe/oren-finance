import { rawToUiNumber } from '../../../common/amount';
import { canonicalJson, sha256 } from './dataset';
import { type PortfolioRun, reconcile } from './portfolio';
import { maxDrawdownPct } from './stats';

const round = (x: number, places = 4) => Number(x.toFixed(places));

export interface RunSummary {
  arm: string;
  window: 'dev' | 'holdout';
  scenario: string;
  sessions: number;
  startUsdcRaw: string;
  finalEquityUsdcRaw: string;
  returnPct: number;
  maxDrawdownPct: number;
  orders: number;
  filled: number;
  partial: number;
  skipped: Record<string, number>;
  costUsdcRaw: string;
  tradedUsdcRaw: string;
  corporateEvents: {
    splits: number;
    delistings: number;
    delistingCashUsdcRaw: string;
  };
  reconciled: { cash: boolean; shares: boolean };
  ledgerSha256: string;
}

export const equityCurve = (run: PortfolioRun) =>
  run.equity.map((p) => ({ date: p.date, equity: rawToUiNumber(p.equity, 6) }));

/**
 * What one replay did, every amount read from its ledger. Skips are
 * counted by reason, partial fills by their unfilled remainder, and the
 * ledger's hash lets a reviewer check a rerun produced the same fills.
 */
export function summarizeRun(
  arm: string,
  window: 'dev' | 'holdout',
  run: PortfolioRun,
): RunSummary {
  const skipped: Record<string, number> = {};
  let cost = 0n;
  let traded = 0n;
  for (const e of run.ledger) {
    if (e.status === 'skipped' && e.reason)
      skipped[e.reason] = (skipped[e.reason] ?? 0) + 1;
    cost += BigInt(e.cost);
    traded +=
      BigInt(e.cashDelta) < 0n ? -BigInt(e.cashDelta) : BigInt(e.cashDelta);
  }
  if (run.ledger.some((e) => e.status === 'partial'))
    skipped.insufficient_depth_remainder = run.ledger.filter(
      (e) => e.status === 'partial',
    ).length;
  const final = run.equity.at(-1)?.equity ?? run.startCash;
  const curve = equityCurve(run).map((p) => p.equity);
  const delistings = run.events.filter((e) => e.kind === 'delisting');
  return {
    arm,
    window,
    scenario: run.scenario,
    sessions: run.equity.length,
    startUsdcRaw: run.startCash,
    finalEquityUsdcRaw: final,
    returnPct: round(
      100 * (rawToUiNumber(final, 6) / rawToUiNumber(run.startCash, 6) - 1),
    ),
    maxDrawdownPct: round(maxDrawdownPct(curve)),
    orders: run.ledger.length,
    filled: run.ledger.filter((e) => e.status === 'filled').length,
    partial: run.ledger.filter((e) => e.status === 'partial').length,
    skipped,
    costUsdcRaw: cost.toString(),
    tradedUsdcRaw: traded.toString(),
    corporateEvents: {
      splits: run.events.filter((e) => e.kind === 'split').length,
      delistings: delistings.length,
      delistingCashUsdcRaw: delistings
        .reduce((s, e) => s + BigInt(e.cashDelta), 0n)
        .toString(),
    },
    reconciled: reconcile(run),
    ledgerSha256: sha256(canonicalJson(run.ledger)),
  };
}

export { round };
