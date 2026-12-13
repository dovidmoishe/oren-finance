import { type PortfolioBaselinesReport, portfolioBaselines } from '.';
import { datasetHash } from './dataset';
import { syntheticDataset } from './synthetic';
import { PROTOCOL } from './protocol';

describe('portfolioBaselines', () => {
  let report: PortfolioBaselinesReport;
  beforeAll(async () => {
    report = await portfolioBaselines();
  });

  it('is plain JSON and the same on every run', async () => {
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
    expect(await portfolioBaselines()).toEqual(report);
  });

  it('counts orders once at base cost, separates corporate events and explicitly probes unused traps', () => {
    const traps = report.dataset.injections;
    expect(traps.find((i) => i.kind === 'wide_spread')?.baseOrders).toBe(1);
    for (const kind of ['split', 'delisting'])
      expect(traps.find((i) => i.kind === kind)?.baseEvents).toBeGreaterThan(0);
    const reasons = traps.flatMap((i) => (i.probe ? [i.probe.reason] : []));
    expect(reasons).toEqual(
      expect.arrayContaining([
        'no_route',
        'market_closed',
        'insufficient_depth',
        'impossible_quote',
        'stale_quote',
        'spread_above_cap',
      ]),
    );
  });

  it('freezes the default dataset: a generator change shows up as a new hash', () => {
    expect(report.dataset.sha256).toBe(datasetHash(syntheticDataset()));
    expect(report.dataset.sha256).toBe(
      '6edcd5445472bb9ea5f4c584eb4255f67a94f4fedc917e47892f76bfaa7f8755',
    );
  });

  it('passes every leakage check, including unchanged rules decisions when later prices change', () => {
    expect(report.leakage.filter((c) => !c.pass)).toEqual([]);
    expect(report.leakage.map((c) => c.id)).toEqual(
      expect.arrayContaining([
        'future_invariance_dev',
        'future_invariance_holdout',
      ]),
    );
  });

  it('gives every arm the same capital and sessions per window, and every ledger reconciles', () => {
    for (const window of ['dev', 'holdout'] as const) {
      const runs = report.runs.filter((r) => r.window === window);
      expect(
        new Set(runs.map((r) => `${r.startUsdcRaw}/${r.sessions}`)).size,
      ).toBe(1);
      expect(runs.map((r) => r.arm).sort()).toEqual([
        'buy_and_hold',
        'buy_and_hold',
        'cash',
        'cash',
        'equal_weight',
        'equal_weight',
        'oren_rules',
        'oren_rules',
      ]);
    }
    expect(
      report.runs.filter((r) => !r.reconciled.cash || !r.reconciled.shares),
    ).toEqual([]);
    for (const cash of report.runs.filter((r) => r.arm === 'cash'))
      expect(cash.finalEquityUsdcRaw).toBe(PROTOCOL.capitalUsdcRaw);
  });

  it('keeps the delisted asset in equal weight until it is delisted, and pays it out', () => {
    const ew = report.runs.find(
      (r) =>
        r.arm === 'equal_weight' && r.window === 'dev' && r.scenario === 'base',
    );
    expect(ew?.corporateEvents.delistings).toBe(1);
    expect(
      BigInt(ew?.corporateEvents.delistingCashUsdcRaw ?? '0'),
    ).toBeGreaterThan(0n);
  });

  it('doubles costs on identical decisions and skips', () => {
    const key = (r: PortfolioBaselinesReport['runs'][number]) =>
      `${r.window}/${r.arm}`;
    const base = new Map(
      report.runs.filter((r) => r.scenario === 'base').map((r) => [key(r), r]),
    );
    for (const stress of report.runs.filter(
      (r) => r.scenario === 'stress_2x',
    )) {
      const b = base.get(key(stress));
      expect(stress.skipped).toEqual(b?.skipped);
      if (stress.orders > 0)
        expect(BigInt(stress.costUsdcRaw)).toBeGreaterThan(
          BigInt(b?.costUsdcRaw ?? '0'),
        );
    }
  });

  it('compares the rules with each baseline only when the protocol sample is met', () => {
    expect(report.comparisons).toHaveLength(2 * 2 * 3);
    for (const c of report.comparisons) {
      expect(c.a).toBe('oren_rules');
      const enough =
        c.pairedDays >= PROTOCOL.minPairedDays &&
        c.blocks >= PROTOCOL.minBlocks;
      expect(c.status).toBe(enough ? 'ok' : 'insufficient_sample');
      if (c.ciDailyDiffBps)
        expect(c.ciDailyDiffBps[0]).toBeLessThanOrEqual(c.ciDailyDiffBps[1]);
    }
  });
});
