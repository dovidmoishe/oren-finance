-- Strategy drafts (docs/chat-strategy-authoring.md, section 2): a trading idea
-- from chat that Oren writes into strategy code in the background and tests
-- against the gates. Paper only. One draft at a time per owner; the daily cap
-- is checked under a per-owner advisory lock when a draft is created.
CREATE TABLE IF NOT EXISTS strategy_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  thread_id text,
  thesis text NOT NULL CHECK (length(thesis) BETWEEN 1 AND 2000),
  assets jsonb NOT NULL,
  cadence text,
  revises_version_id uuid REFERENCES strategy_versions(id),
  status text NOT NULL DEFAULT 'drafting' CHECK (status IN ('drafting', 'gated', 'declined', 'failed')),
  reason text,
  version_id uuid REFERENCES strategy_versions(id),
  agent_run_id text,
  author_model text NOT NULL,
  progress jsonb,
  started_at timestamptz,
  heartbeat_at timestamptz,
  finished_at timestamptz,
  discarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'gated') = (version_id IS NOT NULL)),
  CHECK ((status = 'drafting') = (finished_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_drafts_owner_created ON strategy_drafts(owner_id, created_at DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS strategy_drafts_one_drafting ON strategy_drafts(owner_id) WHERE status = 'drafting';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_drafts_queue ON strategy_drafts(created_at) WHERE status = 'drafting';
