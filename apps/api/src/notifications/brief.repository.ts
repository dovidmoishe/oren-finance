import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import type { Valuation } from './brief-math';

@Injectable()
export class BriefRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async hasConfirmedTrade(wallet: string, signature: string) {
    const [trade] = await this.db
      .execute(sql`select 1 from executions where wallet_address = ${wallet}
          and transaction_signature = ${signature} and type in ('stock_purchase','stock_sale','basket_purchase','limit_buy','limit_sell')
          and status = 'confirmed' limit 1`);
    return Boolean(trade);
  }

  async trackWallet(userId: string, wallet: string) {
    await this.db
      .execute(sql`update user_preferences set brief_wallet = ${wallet}, brief_wallet_since = now()
        where user_id = ${userId} and brief_wallet is distinct from ${wallet}`);
  }

  async saveBoundary(
    userId: string,
    wallet: string,
    date: string,
    observedAt: Date,
    valuation: Valuation,
  ) {
    await this.db
      .execute(sql`insert into brief_valuations (user_id, local_date, wallet, observed_at, value)
            values (${userId}, ${date}, ${wallet}, ${observedAt.toISOString()}, ${JSON.stringify(valuation)}::jsonb)
            on conflict do nothing`);
  }

  async boundary(userId: string, wallet: string, date: string) {
    const [row] = await this.db.execute<{
      observed_at: Date | string;
      value: Valuation;
    }>(sql`
      select observed_at, value from brief_valuations
      where user_id = ${userId} and wallet = ${wallet} and local_date = ${date}`);
    return row;
  }
}
