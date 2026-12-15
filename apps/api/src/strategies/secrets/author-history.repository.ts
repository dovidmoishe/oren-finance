import { Inject, Injectable } from '@nestjs/common';
import { DRIZZLE } from '../../config/constants';
import { sql } from 'drizzle-orm';
import type { Database } from '../../database/database.provider';

/** Redact redundant completed author transcripts, preserving decisions and usage. */
@Injectable()
export class AuthorHistoryRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async redactBatch(limit = 100, retentionDays = 0) {
    return this.db.transaction(async (tx) => {
      const rows = await tx.execute<{ id: string }>(sql`
        with legacy as (
          select id from agent_runs
          where kind='strategy_author' and owner_id is not null and status='done'
            and ended_at <= now() - make_interval(days => ${retentionDays}::int)
            and (meta ? 'thesis' or output is not null or coalesce(messages, '[]'::jsonb) <> '[]'::jsonb)
          order by started_at, id limit ${limit}
          for update skip locked
        )
        update agent_runs r
        set meta='{}'::jsonb, messages='[]'::jsonb, output=null, error=null
        from legacy where r.id=legacy.id returning r.id
      `);
      if (rows.length) {
        const ids = rows.map((row) => row.id);
        await tx.execute(sql`
          update agent_turns
          set record = record - 'text' - 'tools'
          where run_id in (${sql.join(
            ids.map((id) => sql`${id}`),
            sql`, `,
          )})
        `);
      }
      return rows.length;
    });
  }
}
