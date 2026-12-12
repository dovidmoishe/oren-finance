import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNull, lt } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { xCards } from '../database/schema';
import type { XCardRow } from './x-card.repository';

/** On the wall: active posts cards. Interests cards and deleted cards never are. */
function onWall() {
  return and(isNull(xCards.deletedAt), eq(xCards.source, 'posts'));
}

/** Reads the public card wall. */
@Injectable()
export class XCardWallRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Up to `limit` wall cards numbered below `before` (all when absent), newest first. */
  async page(before: number | undefined, limit: number): Promise<XCardRow[]> {
    return this.db
      .select()
      .from(xCards)
      .where(
        before === undefined
          ? onWall()
          : and(onWall(), lt(xCards.serial, before)),
      )
      .orderBy(desc(xCards.serial))
      .limit(limit);
  }

  /** Cards on the wall in all. */
  async count(): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(xCards)
      .where(onWall());
    return row?.total ?? 0;
  }
}
