import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import { frames } from './arena.schema';
import { advance, seasonId } from './engine';
@Injectable()
export class ArenaRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}
  async latest() {
    const [last] = await this.db
      .select()
      .from(frames)
      .where(eq(frames.season, seasonId))
      .orderBy(desc(frames.session))
      .limit(1);
    return last?.frame;
  }
  async record(bars: { session: number; close: number }[], clock = Date.now) {
    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${seasonId}))`,
      );
      const [old] = await tx
        .select()
        .from(frames)
        .where(eq(frames.season, seasonId))
        .orderBy(desc(frames.session))
        .limit(1);
      const frame = advance(old?.frame, bars, clock());
      if (frame)
        await tx
          .insert(frames)
          .values({ season: seasonId, session: frame.session, frame });
    });
  }
}
