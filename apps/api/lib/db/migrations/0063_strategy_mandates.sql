-- Versioned mandates (docs/autonomous-trading-build-board.md, A3): what the
-- owner approved an agent to do on paper or in research. A mandate never
-- grants live trading: there is no live mode or permission to store.
-- App memory only; a mandate signs nothing and moves no money.
CREATE TABLE IF NOT EXISTS strategy_mandates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'revoked')),
  -- The approved version jobs run under; a job pinned to any other is stale.
  active_version integer,
  -- Bumped on every approval and revocation.
  revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK (status <> 'active' OR active_version IS NOT NULL),
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_mandates_owner ON strategy_mandates(owner_id, created_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS strategy_mandate_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mandate_id uuid NOT NULL REFERENCES strategy_mandates(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version >= 1),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'superseded', 'discarded')),
  -- Research by default; paper only when the owner chose it. Never live.
  mode text NOT NULL DEFAULT 'research' CHECK (mode IN ('research', 'paper')),
  permissions text[] NOT NULL DEFAULT ARRAY['test', 'compare']::text[],
  strategy_version_id uuid NOT NULL REFERENCES strategy_versions(id),
  assets jsonb NOT NULL,
  params jsonb NOT NULL,
  -- Exact micro-USD caps per UTC day.
  daily_inference_micros bigint NOT NULL CHECK (daily_inference_micros >= 0),
  daily_loss_micros bigint NOT NULL CHECK (daily_loss_micros >= 0),
  cadence_seconds integer NOT NULL CHECK (cadence_seconds BETWEEN 60 AND 2592000),
  max_concurrent integer NOT NULL CHECK (max_concurrent BETWEEN 1 AND 10),
  expires_at timestamptz NOT NULL,
  -- An unapproved proposal lapses: approval after this time is refused.
  proposal_expires_at timestamptz NOT NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mandate_id, version),
  CHECK (cardinality(permissions) >= 1),
  CHECK (permissions <@ ARRAY['test', 'compare', 'start', 'retire']::text[]),
  CHECK (mode = 'paper' OR NOT (permissions && ARRAY['start', 'retire']::text[])),
  CHECK (expires_at > created_at),
  CHECK ((status IN ('approved', 'superseded')) = (approved_at IS NOT NULL))
);
--> statement-breakpoint
-- At most one approved version per mandate.
CREATE UNIQUE INDEX IF NOT EXISTS strategy_mandate_versions_one_approved ON strategy_mandate_versions(mandate_id) WHERE status = 'approved';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS strategy_mandate_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mandate_id uuid NOT NULL REFERENCES strategy_mandates(id) ON DELETE CASCADE,
  mandate_version integer NOT NULL,
  owner_id text NOT NULL,
  permission text NOT NULL CHECK (permission IN ('test', 'compare', 'start', 'retire')),
  -- The caller's key for this job; a redelivered key never authorizes twice.
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed', 'abandoned')),
  -- Held against the daily inference cap until the actual cost is recorded.
  reserved_micros bigint NOT NULL CHECK (reserved_micros >= 0),
  cost_micros bigint CHECK (cost_micros >= 0),
  loss_micros bigint NOT NULL DEFAULT 0 CHECK (loss_micros >= 0),
  -- A running job whose lease lapses is abandoned and frees its slot.
  lease_until timestamptz NOT NULL,
  failure text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (mandate_id, idempotency_key),
  CHECK ((status = 'running') = (finished_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_mandate_jobs_running ON strategy_mandate_jobs(mandate_id) WHERE status = 'running';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_mandate_jobs_started ON strategy_mandate_jobs(mandate_id, started_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_mandate_jobs_lease ON strategy_mandate_jobs(lease_until) WHERE status = 'running';
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON strategy_mandates, strategy_mandate_versions, strategy_mandate_jobs FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON strategy_mandates, strategy_mandate_versions, strategy_mandate_jobs TO oren_api_runtime;
  END IF;
END $$;
