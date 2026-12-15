-- The chat model that wrote each assistant message (a catalog id from
-- src/agent/models/catalog.ts, never a raw provider model name), so the chat
-- can show it. Null on user and tool messages and on replies saved before this.
ALTER TABLE "agent_messages" ADD COLUMN IF NOT EXISTS "model" text
  CHECK ("model" IS NULL OR "model" ~ '^[a-z0-9.-]{1,40}$');
