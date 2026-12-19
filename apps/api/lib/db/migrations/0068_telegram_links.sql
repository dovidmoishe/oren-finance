-- Telegram chats linked to Oren accounts (Telegram T1, T2). App memory only.
-- One chat per account and one account per chat. `active` turns false when
-- Telegram answers 403 (the user blocked the bot) and back on when they write.
CREATE TABLE IF NOT EXISTS telegram_links (
  user_id text PRIMARY KEY,
  chat_id bigint NOT NULL UNIQUE,
  telegram_user_id bigint NOT NULL,
  username text,
  linked_at timestamptz NOT NULL DEFAULT now(),
  active boolean NOT NULL DEFAULT true
);
--> statement-breakpoint
-- Single-use link codes. Only a SHA-256 of the code is kept.
CREATE TABLE IF NOT EXISTS telegram_link_codes (
  code_hash text PRIMARY KEY,
  user_id text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS telegram_link_codes_user ON telegram_link_codes(user_id);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON telegram_links, telegram_link_codes FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON telegram_links, telegram_link_codes TO oren_api_runtime;
  END IF;
END $$;
