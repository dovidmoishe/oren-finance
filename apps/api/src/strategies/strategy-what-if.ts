import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SessionClose } from '../coingecko/coingecko.client';
import { toUsd } from './paper-trades';
import { priceReadRef } from './run-prices';
import { STRATEGY_MARKET, type StrategyMarket } from './strategy-market';
import { StrategyWhatIfStore, type WhatIfRow } from './strategy-what-if.store';
import { evaluateWhatIf, WHAT_IF_SESSIONS } from './what-if';

/**
 * Fills in what each paper trade and skipped order would have done the other
 * way. Each tick adds rows for new events, then reads one series of closes
 * per run and asset for the rows it claimed. A failed read leaves the rows
 * open for a later tick; rows whose closes never come expire. It never
 * changes a run.
 */
@Injectable()
export class StrategyWhatIfs {
  private readonly log = new Logger(StrategyWhatIfs.name);

  constructor(
    private readonly store: StrategyWhatIfStore,
    @Inject(STRATEGY_MARKET) private readonly market: StrategyMarket,
  ) {}

  async tick(now = new Date()) {
    await this.store.seed(now);
    const rows = await this.store.claimOpen(now);
    if (!rows.length) return;
    const refs = await this.store.refs([...new Set(rows.map((r) => r.runId))]);
    const groups = new Map<string, WhatIfRow[]>();
    for (const row of rows) {
      const key = `${row.runId}\u0000${row.asset}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    for (const group of groups.values()) {
      const { runId, asset } = group[0];
      const closes = await this.closes(refs.get(runId)?.[asset], now).catch(
        (e: unknown) => {
          // Class name only: provider messages can carry URLs and keys. The rows stay open for a later tick.
          this.log.warn({
            msg: 'What-if closes unavailable',
            runId,
            asset,
            error: e instanceof Error ? e.name : 'error',
          });
          return null;
        },
      );
      if (!closes) continue;
      for (const row of group) {
        const result = evaluateWhatIf(
          {
            kind: row.kind,
            side: row.side,
            usd: toUsd(row.usdcRaw),
            at: row.eventAt,
          },
          closes,
          now,
        );
        await this.store.save(row.eventId, result);
      }
    }
  }

  /** The closes the run decided on for this asset; none when it has no resolved asset, so its rows expire. */
  private async closes(
    ref: Parameters<typeof priceReadRef>[0] | undefined,
    now: Date,
  ): Promise<SessionClose[]> {
    if (!ref || !this.market.sessionCloses) return [];
    return this.market.sessionCloses(priceReadRef(ref), now, WHAT_IF_SESSIONS);
  }
}
