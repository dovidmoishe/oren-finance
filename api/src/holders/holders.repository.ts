import type { HolderObservation } from '../strategies/holder-history';
import type { TopSnapshot } from '../coingecko/holder-data';

import { investorSignals, type RankedHolder } from './investor-signals';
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

  /** Refresh provider corrections without replacing the current Token Info distribution. */
  async saveChart(
    mint: string,
    points: { day: string; count: number }[],
    range: '30' | 'max' = '30',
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
      .onConflictDoUpdate({
        target: [tokenHolderStats.mint, tokenHolderStats.day],
        set: { holderCount: sql`excluded.holder_count`, fetchedAt: sql`now()` },
        setWhere: sql`token_holder_stats.source='holders_chart' AND (${range}='30' OR token_holder_stats.day<current_date-30)`,
      });
  }

  async claim(mint: string, job: 'info' | '30' | 'max' | 'ranked') {
    const rows = await this.db
      .execute(sql`INSERT INTO holder_jobs(mint,job,next_at) VALUES(${mint},${job},now()+interval '1 hour')
    ON CONFLICT(mint,job) DO UPDATE SET next_at=excluded.next_at WHERE holder_jobs.next_at<=now() RETURNING mint`);
    return rows.length === 1;
  }

  async finish(mint: string, job: string, delayHours: number, failed = false) {
    await this.db.execute(
      sql`UPDATE holder_jobs SET next_at=CASE WHEN ${job}='ranked' AND NOT ${failed} THEN (date_trunc('day',now() AT TIME ZONE 'UTC')+interval '1 day') AT TIME ZONE 'UTC'
      ELSE now()+${delayHours}::integer*interval '1 hour' END,failed=${failed} WHERE mint=${mint} AND job=${job}`,
    );
  }

  async degraded(mint: string) {
    const rows = await this.db.execute(
      sql`SELECT 1 FROM holder_jobs WHERE mint=${mint} AND job='info' AND failed`,
    );
    return rows.length > 0;
  }

  async remember(assetId: string, mint: string, symbol: string) {
    await this.db
      .execute(sql`INSERT INTO holder_catalog(asset_id,mint,symbol) VALUES(${assetId},${mint},${symbol})
    ON CONFLICT(asset_id) DO UPDATE SET mint=excluded.mint,symbol=excluded.symbol,verified_at=now()`);
  }

  async known(assetId: string) {
    const [row] = await this.db.execute<{ mint: string; symbol: string }>(
      sql`SELECT mint,symbol FROM holder_catalog WHERE asset_id=${assetId} AND verified_at>now()-interval '7 days'`,
    );
    return row;
  }

  async saveRanks(mint: string, day: string, snapshot: TopSnapshot) {
    const rows = snapshot.holders.map(
      (r) =>
        sql`(${r.rank}::int,${r.address}::text,${r.label ?? null}::text,${r.amount}::numeric,${r.percentage}::numeric)`,
    );
    await this.db
      .execute(sql`INSERT INTO token_top_holders(mint,day,rank,address,label,amount,pct,class,source_updated_at)
    SELECT ${mint},${day},r.*,coalesce(a.class,case when r.label='LP' then 'pool' else 'unknown' end),${snapshot.last_updated_at.toISOString()}
    FROM (VALUES ${sql.join(rows, sql`, `)}) AS r(rank,address,label,amount,pct)
    LEFT JOIN holder_infra_addresses a ON a.address=r.address ON CONFLICT DO NOTHING`);
  }

  async ranks(mint: string, day: string) {
    return this.db.execute<RankedHolder & Record<string, unknown>>(
      sql`SELECT address,class,pct::float8,amount::text FROM token_top_holders WHERE mint=${mint} AND day=${day} ORDER BY rank`,
    );
  }

  async observed(mint: string, day: string) {
    const current = await this.ranks(mint, day);
    const previous = await this.ranks(
      mint,
      new Date(Date.parse(day) - 7 * 86400000).toISOString().slice(0, 10),
    );
    return investorSignals(current, previous);
  }

  async signals(mint: string, day: string) {
    const signals = await this.observed(mint, day);
    await this.db
      .execute(sql`INSERT INTO holder_signals(mint,day,holder_count,growth_30d,investor_top10_pct,investor_hhi,whale_net_flow_pct,whale_breadth,data_quality)
      SELECT ${mint},${day},c.holder_count,100.0*(c.holder_count::numeric/nullif(b.holder_count,0)-1),${signals?.investorTop10Pct ?? null},${signals?.investorHhi ?? null},${signals?.whaleNetFlowPct ?? null},${signals?.whaleBreadth ?? null},${signals?.whaleNetFlowPct == null ? 'partial' : 'ok'}
      FROM (SELECT ${mint}::text AS mint, ${day}::date AS day) s
      LEFT JOIN token_holder_stats c ON c.mint=s.mint AND c.day=s.day AND c.source_updated_at>=now()-interval '48 hours'
      LEFT JOIN token_holder_stats b ON b.mint=s.mint AND b.day=s.day-30
      ON CONFLICT(mint,day) DO NOTHING`);
  }

  async observations(mint: string) {
    return this.db.execute<HolderObservation & Record<string, unknown>>(sql`
    SELECT (extract(epoch from fetched_at)*1000)::float8 AS "fetchedAt",holder_count AS count,
      growth_30d::float8 AS "growth30dPct",whale_net_flow_pct::float8 AS "whaleNetFlowPct",
      investor_top10_pct::float8 AS "investorTop10Pct"
    FROM holder_signals WHERE mint=${mint} AND data_quality!='stale' ORDER BY fetched_at`);
  }

  async prune() {
    await this.db.execute(
      sql`DELETE FROM token_holder_stats WHERE fetched_at<now()-interval '7 days'`,
    );
    await this.db.execute(
      sql`DELETE FROM token_top_holders WHERE day<current_date-180`,
    );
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
