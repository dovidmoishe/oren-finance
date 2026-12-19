// Telegram chats linked to Oren accounts, and the single-use codes that link
// them (migrations 0068, 0069). Only TelegramLinkRepository queries these tables.
import {
  bigint,
  boolean,
  index,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const telegramLinks = pgTable('telegram_links', {
  userId: text('user_id').primaryKey(),
  // Telegram ids fit in 52 bits, so a JS number holds them exactly.
  chatId: bigint('chat_id', { mode: 'number' }).notNull().unique(),
  telegramUserId: bigint('telegram_user_id', { mode: 'number' }).notNull(),
  username: text('username'),
  linkedAt: timestamp('linked_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  active: boolean('active').notNull().default(true),
  /** The Oren chat thread this chat continues; null starts a new one. */
  threadId: text('thread_id'),
});

export const telegramLinkCodes = pgTable(
  'telegram_link_codes',
  {
    codeHash: text('code_hash').primaryKey(),
    userId: text('user_id').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('telegram_link_codes_user').on(table.userId)],
);
