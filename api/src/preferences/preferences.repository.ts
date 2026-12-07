import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { isInterestId, type InterestId } from '../../types/sectors';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { userPreferences } from '../database/schema';
import type { Preferences } from './preferences';

const fields = {
  sectors: userPreferences.sectors,
  morningBrief: userPreferences.morningBrief,
  breakingNews: userPreferences.breakingNews,
  briefTime: userPreferences.briefTime,
  timeZone: userPreferences.timeZone,
  tradeReceipts: userPreferences.tradeReceipts,
};

export type StoredPreferences = {
  sectors: string[];
  morningBrief: boolean;
  breakingNews: boolean;
  briefTime: string;
  timeZone: string;
  tradeReceipts: boolean;
};

/** The only place that queries `user_preferences` for account settings. */
@Injectable()
export class PreferencesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async find(userId: string): Promise<StoredPreferences | null> {
    const [row] = await this.db
      .select(fields)
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId));
    return row ?? null;
  }

  /**
   * Saves one user's preferences. The brief due time resets only when the
   * schedule itself changed, so re-saving the same settings keeps the next brief.
   */
  async upsert(
    userId: string,
    preferences: Preferences,
    briefDueAt: Date | null,
    receiptWallets: string[],
  ): Promise<StoredPreferences> {
    const [saved] = await this.db
      .insert(userPreferences)
      .values({ userId, ...preferences, briefDueAt, receiptWallets })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          ...preferences,
          receiptWallets,
          briefDueAt: sql`case when ${userPreferences.morningBrief} is distinct from excluded.morning_brief
            or ${userPreferences.briefTime} is distinct from excluded.brief_time
            or ${userPreferences.timeZone} is distinct from excluded.time_zone
            then excluded.brief_due_at else ${userPreferences.briefDueAt} end`,
        },
      })
      .returning(fields);
    return saved;
  }

  // Keep the stored field and method name compatible with existing accounts.
  async getSectors(userId: string): Promise<InterestId[]> {
    const [row] = await this.db
      .select({ sectors: userPreferences.sectors })
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId));
    return row?.sectors.filter(isInterestId) ?? [];
  }
}
