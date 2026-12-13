-- Durable scheduling for strategy paper runs (docs/autonomous-trading-build-board.md, A4).
-- Each row is one step of one run, keyed by the run, its rule version (strategy
-- version and params revision) and a 15-minute time window. A worker claims a
-- job with a lease token; every write the step makes checks that token, so a
-- worker whose lease expired cannot save a second set of fills. The job carries
-- only the run id: the step reads everything else from the run when it runs.
CREATE TABLE IF NOT EXISTS strategy_run_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES strategy_runs(id),
  version_id uuid NOT NULL REFERENCES strategy_versions(id),
  params_revision integer NOT NULL,
  window_start timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  outcome text,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_owner text,
  lease_until timestamptz,
  checkpoint jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT strategy_run_jobs_status_check CHECK (status IN ('queued', 'running', 'done', 'failed', 'superseded')),
  CONSTRAINT strategy_run_jobs_outcome_check CHECK (outcome IS NULL OR outcome IN ('stepped', 'held', 'closed', 'missing_data', 'limit_stop', 'ended', 'rules_changed', 'retries_exhausted')),
  CONSTRAINT strategy_run_jobs_attempts_check CHECK (attempts >= 0 AND max_attempts BETWEEN 1 AND 10),
  -- A running job always has a lease; any other state has none.
  CONSTRAINT strategy_run_jobs_lease_check CHECK ((status = 'running') = (lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
--> statement-breakpoint
-- One job per run, rule version and window: a redelivered enqueue is a no-op.
CREATE UNIQUE INDEX IF NOT EXISTS strategy_run_jobs_window_key ON strategy_run_jobs (run_id, version_id, params_revision, window_start);
--> statement-breakpoint
-- At most one queued or running job per run, so two steps of a run never overlap.
CREATE UNIQUE INDEX IF NOT EXISTS strategy_run_jobs_active_key ON strategy_run_jobs (run_id) WHERE status IN ('queued', 'running');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_run_jobs_due ON strategy_run_jobs (available_at) WHERE status = 'queued';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_run_jobs_leases ON strategy_run_jobs (lease_until) WHERE status = 'running';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_run_jobs_run ON strategy_run_jobs (run_id, created_at);
