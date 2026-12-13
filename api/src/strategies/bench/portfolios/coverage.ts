import type { Dataset } from './dataset';
import { fillOrder } from './execution';
import type { PortfolioRun } from './portfolio';
import { COST_SCENARIOS, EXECUTION_RULES, PROTOCOL } from './protocol';

/** Separate actual base-run activity from fixed hypothetical orders. Probes never enter P&L. */
export function injectionCoverage(ds: Dataset, baseRuns: PortfolioRun[]) {
  const orders = baseRuns.flatMap((r) => r.ledger);
  const events = baseRuns.flatMap((r) => r.events);
  const amount = BigInt(PROTOCOL.capitalUsdcRaw);
  return ds.injections.map((inj) => {
    const { kind, asset, date } = inj;
    const baseOrders = orders.filter(
      (e) => e.asset === asset && e.fillOn === date,
    ).length;
    const baseEvents = events.filter(
      (e) => e.kind === kind && e.asset === asset && e.date === date,
    ).length;
    const meta = { ...inj, baseOrders, baseEvents };
    if (
      date >= ds.windows.sealedFrom ||
      ![
        'halt',
        'stale_quote',
        'missing_route',
        'wide_spread',
        'thin_depth',
        'impossible_quote',
      ].includes(kind)
    )
      return { ...meta, probe: null };
    const { status, reason } = fillOrder(
      { asset, side: 'buy', amount },
      ds.quotes[asset]?.[date],
      ds.bars[asset].find((b) => b.date === date),
      date,
      amount,
      COST_SCENARIOS[0],
      EXECUTION_RULES,
    );
    return { ...meta, probe: { status, reason } };
  });
}
