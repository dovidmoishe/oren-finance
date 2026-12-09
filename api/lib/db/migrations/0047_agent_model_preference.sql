-- The chat model a user picked (a catalog id from src/agent/models/catalog.ts,
-- never a raw provider model name). Null means the server default.
ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "agent_model" text
  CHECK ("agent_model" IS NULL OR "agent_model" ~ '^[a-z0-9.-]{1,40}$');
