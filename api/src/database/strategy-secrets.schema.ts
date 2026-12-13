// Owner data keys for sealing private strategy text (`src/strategies/secrets`, migration 0062).
import {
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/** Each owner's data keys, stored only wrapped by a master key from config. */
export const strategyOwnerKeys = pgTable(
  'strategy_owner_keys',
  {
    ownerId: text('owner_id').notNull(),
    version: integer('version').notNull(),
    kekId: text('kek_id').notNull(),
    wrappedKey: text('wrapped_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    retiredAt: timestamp('retired_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.version] }),
    uniqueIndex('strategy_owner_keys_active')
      .on(t.ownerId)
      .where(sql`retired_at IS NULL`),
  ],
);

export const strategyKeyErasure = pgTable('strategy_key_erasure', {
  ownerDigest: text('owner_digest').primaryKey(),
  erasedAt: timestamp('erased_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});
