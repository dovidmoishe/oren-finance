import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gte, sql } from 'drizzle-orm';
import type { TokenHolderInfo } from '../coingecko/coingecko.client';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { tokenHolderStats } from '../database/schema';
import type { HolderDay } from './holder-read';

type Row = typeof tokenHolderStats.$inferSelect;

const num = (value: string | null): number | null =>
  value === null ? null : Number(value);
const dec = (value: number | undefined): string | null =>
  value === undefined ? null : String(value);

/** Daily holder counts per mint: app memory, a cache of public market data. */
@Injectable()
export class HoldersRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Stored days for a mint from `sinceDay` on, oldest first. */
  async history(mint: string, sinceDay: string): Promise<HolderDay[]> {
    const rows = await this.db
      .select()
      .from(tokenHolderStats)
      .where(
        and(
          eq(tokenHolderStats.mint, mint),
          gte(tokenHolderStats.day, sinceDay),
        ),
      )
      .orderBy(asc(tokenHolderStats.day));
    return rows.map(toDay);
  }

  /** When the mint's Token Info was last fetched, or null if never. */
  async lastInfoFetch(mint: string): Promise<Date | null> {
    const [row] = await this.db
      .select({ at: sql<Date | null>`max(${tokenHolderStats.fetchedAt})` })
      .from(tokenHolderStats)
      .where(
        and(
          eq(tokenHolderStats.mint, mint),
          eq(tokenHolderStats.source, 'token_info'),
        ),
      );
    return row?.at ? new Date(row.at) : null;
  }

  /** True once any backfilled chart day is stored for the mint. */
  async hasChart(mint: string): Promise<boolean> {
    const rows = await this.db
      .select({ day: tokenHolderStats.day })
      .from(tokenHolderStats)
      .where(
        and(
          eq(tokenHolderStats.mint, mint),
          eq(tokenHolderStats.source, 'holders_chart'),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** Today's Token Info for a mint; replaces any row for that day. */
  async saveInfo(
    mint: string,
    day: string,
    info: TokenHolderInfo,
  ): Promise<void> {
    const values = {
      mint,
      day,
      source: 'token_info' as const,
      holderCount: info.count,
      top10Pct: dec(info.top10Pct),
      rank11to20Pct: dec(info.rank11to20Pct),
      rank21to40Pct: dec(info.rank21to40Pct),
      restPct: dec(info.restPct),
      sourceUpdatedAt: info.updatedAt ?? null,
      fetchedAt: new Date(),
    };
    await this.db
      .insert(tokenHolderStats)
      .values(values)
      .onConflictDoUpdate({
        target: [tokenHolderStats.mint, tokenHolderStats.day],
        set: values,
      });
  }

  /** Backfilled counts; never overwrites a stored day. */
  async saveChart(
    mint: string,
    points: { day: string; count: number }[],
  ): Promise<void> {
    if (!points.length) return;
    await this.db
      .insert(tokenHolderStats)
      .values(
        points.map((p) => ({
          mint,
          day: p.day,
          source: 'holders_chart' as const,
          holderCount: p.count,
          sourceUpdatedAt: new Date(`${p.day}T00:00:00Z`),
        })),
      )
      .onConflictDoNothing();
  }

  /** Mints whose Token Info was fetched since `since`: the ones being tracked. */
  async trackedMints(since: Date, limit: number): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ mint: tokenHolderStats.mint })
      .from(tokenHolderStats)
      .where(
        and(
          eq(tokenHolderStats.source, 'token_info'),
          gte(tokenHolderStats.fetchedAt, since),
        ),
      )
      .limit(limit);
    return rows.map((r) => r.mint);
  }
}

function toDay(row: Row): HolderDay {
  return {
    day: row.day,
    source: row.source,
    holderCount: row.holderCount,
    top10Pct: num(row.top10Pct),
    rank11to20Pct: num(row.rank11to20Pct),
    rank21to40Pct: num(row.rank21to40Pct),
    restPct: num(row.restPct),
    sourceUpdatedAt: row.sourceUpdatedAt,
  };
}
