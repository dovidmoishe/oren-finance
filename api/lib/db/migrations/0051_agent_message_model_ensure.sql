-- 0048_agent_message_model uses timestamp 1796772081011. A database that
-- already applied this branch's pre-merge migrations recorded a newer
-- timestamp (1796772081012) for different SQL, so Drizzle skips 0048 and
-- the model column never appears. Repeat the same idempotent add.
ALTER TABLE "agent_messages" ADD COLUMN IF NOT EXISTS "model" text
  CHECK ("model" IS NULL OR "model" ~ '^[a-z0-9.-]{1,40}$');
