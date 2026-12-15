import { pgTable, bigint, jsonb, text, primaryKey } from 'drizzle-orm/pg-core';
import type { Frame } from './engine';
export const frames = pgTable(
  'bench_arena_frames',
  {
    season: text().notNull(),
    session: bigint('session_ms', { mode: 'number' }).notNull(),
    frame: jsonb().$type<Frame>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.season, t.session] })],
);
