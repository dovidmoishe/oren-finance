-- Two-week strategy tests (api/src/strategies/strategy-tests.*): a version
-- replayed on paper money over the last ten completed NYSE sessions of
-- CoinGecko daily closes, with every play, the equity curve next to
-- buy-and-hold, and a plain summary written from the recorded numbers.
-- App memory only: a test never signs or moves money.
CREATE TABLE IF NOT EXISTS strategy_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  version_id uuid NOT NULL REFERENCES strategy_versions(id),
  assets jsonb NOT NULL,
  params jsonb NOT NULL,
  starting_usd double precision NOT NULL CHECK (starting_usd >= 100 AND starting_usd <= 100000),
  window_start date,
  window_end date,
  -- Where each asset's closes came from: CoinGecko (with its coin id) or the labelled stock-feed fallback.
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  -- Plays per session, equity, buy-and-hold and warnings.
  result jsonb,
  summary text,
  summary_model text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK ((status = 'running') = (finished_at IS NULL)),
  CHECK (status <> 'done' OR result IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_tests_owner_created ON strategy_tests(owner_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_tests_version_created ON strategy_tests(version_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_tests_running ON strategy_tests(created_at) WHERE status = 'running';
