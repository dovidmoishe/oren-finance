import { Injectable } from '@nestjs/common';
import type { EquitySummary } from '../../types/equity';
import { PAPER_MODEL } from '../../types/paper';
import {
  accountPolicy,
  archivedCohorts,
  type MarketBook,
  type MarketRound,
} from '../../types/paper-market';
import { HOUR } from './strategy';
import { SWING_POLICY } from './swing';
import {
  MarketBenchmarkRepository,
  type BenchmarkAccount,
} from './market-benchmark.repository';
import { StockCatalogRepository } from '../tokens/stock-catalog.repository';

import {
  EXPERIMENT,
  FINAL_HOUR,
  SCAN_HOUR_FLOOR,
  cohort,
} from './market-benchmark.constants';

type Account = BenchmarkAccount;

/** Every asset a report mentions: holdings, scanned candidates and reviewed assets. */
export function benchmarkAssetIds(
  all: { state: MarketBook; rounds: MarketRound[] }[],
): string[] {
  const ids = new Set<string>();
  for (const account of all) {
    for (const id of Object.keys(account.state.positions)) ids.add(id);
    for (const round of account.rounds) {
      for (const id of round.candidates ?? []) ids.add(id);
      for (const obs of round.observations ?? []) ids.add(obs.asset);
    }
  }
  return [...ids].sort();
}

/** The market benchmark's report: the cohort, its rounds, coverage and archives. */
@Injectable()
export class MarketBenchmarkReport {
  constructor(
    private readonly store: MarketBenchmarkRepository,
    private readonly catalog: StockCatalogRepository,
  ) {}

  private summarize(a: Account) {
    const latest = a.rounds.at(-1);
    const equity = latest?.equityRaw;
    const netPnlUsdc =
      equity == null
        ? null
        : Number(BigInt(equity) - BigInt(PAPER_MODEL.startingUsdcRaw)) / 1e6;
    let peak = Number(PAPER_MODEL.startingUsdcRaw),
      drawdown = 0;
    for (const round of a.rounds) {
      if (round.equityRaw === null) continue;
      const value = Number(round.equityRaw);
      peak = Math.max(peak, value);
      drawdown = Math.max(drawdown, 100 * (1 - value / peak));
    }
    return {
      accountId: a.accountId,
      startedAt: a.startedAt,
      netPnlUsdc,
      returnPct: netPnlUsdc === null ? null : netPnlUsdc / 100,
      observedDrawdownPct: a.rounds.some((r) => r.equityRaw !== null)
        ? drawdown
        : null,
      fills: a.rounds.reduce(
        (n, r) => n + (r.observations ?? []).filter((o) => o.filled).length,
        0,
      ),
    };
  }

  async report() {
    const all = await this.store.allAccounts();
    const current = all.filter((a) => cohort.includes(a.accountId));

    const coverage = await this.store.scanCoverage(SCAN_HOUR_FLOOR);
    // Names and logos for the report UI. A catalog miss leaves the journal intact.
    const catalog = await this.catalog
      .findByAssetIds(benchmarkAssetIds(current))
      .catch((): EquitySummary[] => []);
    const assets = Object.fromEntries(
      catalog.map((s) => [
        s.id,
        { ticker: s.ticker, name: s.name, logo: s.logo ?? null },
      ]),
    );
    return {
      experiment: EXPERIMENT,
      policy: SWING_POLICY,
      costModel: PAPER_MODEL,
      archivedCohorts: Object.entries(archivedCohorts).map(
        ([experiment, ids]) => ({
          experiment,
          accounts: all
            .filter((a) => (ids as readonly string[]).includes(a.accountId))
            .map((a) => ({ ...this.summarize(a), book: a.state })),
        }),
      ),
      archivedMixed: await this.store.archivedMixed(),
      startingUsdcPerAccount: 10000,
      totalStartingUsdc: current.length * 10000,
      cadence: {
        reviewHours: 1,
        marketScreenHours: 1,
        durationHours: FINAL_HOUR,
      },
      coverage,
      assets,
      accounts: current.map((a) => {
        const latest = a.rounds.at(-1);
        return {
          ...this.summarize(a),
          policy: accountPolicy(a.accountId),
          endsAt: new Date(+a.startedAt + FINAL_HOUR * HOUR),
          nextCheckAt: a.epoch === FINAL_HOUR ? null : a.nextAt,
          status:
            a.epoch === FINAL_HOUR
              ? ('ended' as const)
              : latest
                ? ('observing' as const)
                : ('starting' as const),
          book: a.state,
          lastError: a.lastError,
          rounds: a.rounds,
        };
      }),
    };
  }
}
