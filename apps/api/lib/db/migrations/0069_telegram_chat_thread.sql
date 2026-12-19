-- The Oren chat thread a linked Telegram chat is in (Telegram T3). App memory
-- only. Null until the user first writes to the bot, and after /new or relinking.
ALTER TABLE telegram_links ADD COLUMN IF NOT EXISTS thread_id text;
