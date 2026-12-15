-- The Watcher (docs/strategy-templates.md, section 10): once a trading day the agent
-- reads each running paper run and records what needs the user's attention. It never
-- changes a run; a finding may carry a proposed change the user applies with a tap.
CREATE TABLE IF NOT EXISTS strategy_watch (
  run_id uuid PRIMARY KEY REFERENCES strategy_runs(id),
  -- New York trading day of the last finished watch.
  watched_on date,
  -- Lease while a worker watches the run; a crashed worker's lease expires.
  claimed_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS strategy_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES strategy_runs(id),
  kind text NOT NULL CHECK (kind IN ('limit_stop', 'drawdown_near', 'daily_loss_near', 'costs_near', 'idle_cash', 'skips_repeat')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'applied', 'resolved')),
  -- The numbers the finding was raised on, refreshed on each watch while it holds.
  facts jsonb NOT NULL,
  -- What the agent (or the template) said, and which model wrote it.
  note text NOT NULL CHECK (length(note) BETWEEN 1 AND 1000),
  note_model text NOT NULL,
  -- A change to settings or limits the user may apply; null when there is none.
  proposal jsonb,
  opened_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK ((status IN ('open', 'dismissed')) = (closed_at IS NULL))
);
--> statement-breakpoint
-- One live finding per run and cause: a dismissed one stays quiet until its cause clears.
CREATE UNIQUE INDEX IF NOT EXISTS strategy_findings_one_live ON strategy_findings(run_id, kind) WHERE status IN ('open', 'dismissed');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_findings_run ON strategy_findings(run_id, opened_at DESC);
--> statement-breakpoint
-- A new finding is also an event in the run's timeline.
ALTER TABLE strategy_events DROP CONSTRAINT IF EXISTS strategy_events_type_check;
--> statement-breakpoint
ALTER TABLE strategy_events ADD CONSTRAINT strategy_events_type_check CHECK (type IN ('created', 'params', 'limits', 'hold', 'release', 'decision', 'order', 'fill', 'skip', 'summary', 'watch', 'ended'));
