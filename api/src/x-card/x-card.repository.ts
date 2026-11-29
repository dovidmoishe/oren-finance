import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, gte, isNull } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { xCards } from '../database/schema';

export type XCardRow = typeof xCards.$inferSelect;
export type NewXCardRow = typeof xCards.$inferInsert;

/** A deleted card keeps only its id, owner and dates (for the daily budget count). */
function scrubbed() {
  return {
    deletedAt: new Date(),
    xUsername: '',
    xName: '',
    avatarUrl: null,
    label: null,
    picks: [],
  };
}

@Injectable()
export class XCardRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async findActive(id: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(xCards)
      .where(and(eq(xCards.id, id), isNull(xCards.deletedAt)))
      .limit(1);
    return row;
  }

  async findActiveByXUser(xUserId: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(xCards)
      .where(and(eq(xCards.xUserId, xUserId), isNull(xCards.deletedAt)))
      .orderBy(desc(xCards.createdAt))
      .limit(1);
    return row;
  }

  /** Cards made since `since`, deleted ones included: they were paid for. */
  async countSince(since: Date): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(xCards)
      .where(gte(xCards.createdAt, since));
    return Number(row?.total ?? 0);
  }

  /**
   * Replaces the X account's active card in one transaction. When two requests race,
   * the unique index keeps one card and the loser reads the winner's.
   */
  async replace(row: NewXCardRow): Promise<XCardRow> {
    try {
      return await this.db.transaction(async (tx) => {
        await tx
          .update(xCards)
          .set(scrubbed())
          .where(
            and(eq(xCards.xUserId, row.xUserId), isNull(xCards.deletedAt)),
          );
        const [created] = await tx.insert(xCards).values(row).returning();
        return created;
      });
    } catch (error) {
      const existing = await this.findActiveByXUser(row.xUserId);
      if (existing) return existing;
      throw error;
    }
  }

  /** Soft-deletes the card if it belongs to this Oren account. */
  async deleteOwned(id: string, privyUserId: string): Promise<boolean> {
    const rows = await this.db
      .update(xCards)
      .set(scrubbed())
      .where(
        and(
          eq(xCards.id, id),
          eq(xCards.privyUserId, privyUserId),
          isNull(xCards.deletedAt),
        ),
      )
      .returning({ id: xCards.id });
    return rows.length > 0;
  }
}
