import { Inject, Injectable } from '@nestjs/common';
import { count, gte, sql } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { xCardBaskets } from '../database/schema';

export interface XCardBasketRecord {
  basketId: string;
  cardId: string;
  privyUserId: string;
  ownCard: boolean;
  /** Whole dollars and cents, as a decimal string (exact). */
  amountUsd: string;
}

/** Baskets built from X cards, kept for campaign attribution. */
@Injectable()
export class XCardBasketRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async record(record: XCardBasketRecord): Promise<void> {
    await this.db.insert(xCardBaskets).values(record);
  }

  /** Aggregate basket numbers for the admin report. No account ids leave this method. */
  async report(since: Date) {
    const [totals] = await this.db
      .select({
        created: count(),
        fromOwnCard:
          sql<number>`count(*) filter (where ${xCardBaskets.ownCard})`.mapWith(
            Number,
          ),
        fromOthersCards:
          sql<number>`count(*) filter (where not ${xCardBaskets.ownCard})`.mapWith(
            Number,
          ),
        // Postgres sums the numeric column exactly; the report only displays it.
        requestedUsd:
          sql<number>`coalesce(sum(${xCardBaskets.amountUsd}), 0)`.mapWith(
            Number,
          ),
      })
      .from(xCardBaskets)
      .where(gte(xCardBaskets.createdAt, since));
    return totals;
  }
}
