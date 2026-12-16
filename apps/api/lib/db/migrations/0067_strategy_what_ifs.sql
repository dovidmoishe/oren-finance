-- What each paper trade and skipped order would have done the other way
-- (docs/autonomous-trading-build-board.md, E3). One row per `fill` or `skip`
-- event: the daily close before it, then the close 5, 20 and 60 sessions
-- later, filled in by the strategy-what-if job. Hindsight for the agent to
-- explain and learn from; it never changes a run. App memory only.
CREATE TABLE IF NOT EXISTS strategy_what_ifs (
  event_id bigint PRIMARY KEY REFERENCES strategy_events(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES strategy_runs(id),
  kind text NOT NULL CHECK (kind IN ('fill', 'skip')),
  side text NOT NULL CHECK (side IN ('buy', 'sell')),
  asset text NOT NULL,
  usdc_raw bigint NOT NULL CHECK (usdc_raw >= 0),
  event_at timestamptz NOT NULL,
  -- 'open' until every horizon has a close; 'expired' when closes never came.
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'expired')),
  base_session date,
  base_close double precision CHECK (base_close > 0),
  -- [{ sessions, session, close, effectUsd, effectPct }], shortest horizon first.
  outcomes jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Last time the job claimed the row; it waits a few hours before trying again.
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((base_session IS NULL) = (base_close IS NULL)),
  CHECK (status <> 'done' OR base_close IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_what_ifs_run ON strategy_what_ifs(run_id, event_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_what_ifs_open ON strategy_what_ifs(checked_at NULLS FIRST) WHERE status = 'open';
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON strategy_what_ifs FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON strategy_what_ifs TO oren_api_runtime;
  END IF;
END $$;
