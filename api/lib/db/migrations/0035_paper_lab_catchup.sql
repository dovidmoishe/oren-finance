-- Paper lab catch-up. The paper lab's migrations (0027_paper_trading to
-- 0031_paper_switch_readings) were applied on the PR 142 preview with journal
-- times before master's later migrations, so a database that already applied
-- master's (production) would skip them. This runs their exact SQL once, only
-- where the paper tables are missing; on the preview and on fresh databases,
-- which ran them in order, it does nothing.
DO $paper_catchup_outer$
BEGIN
  IF to_regclass('paper_ai_accounts') IS NULL THEN
    EXECUTE $paper_catchup$
-- 0027_paper_trading.sql
CREATE TABLE IF NOT EXISTS paper_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id text NOT NULL, asset_id text NOT NULL,
 strategy text NOT NULL, mint text NOT NULL, active boolean NOT NULL DEFAULT true,
 book jsonb NOT NULL, liquidation_equity_usdc_raw text, last_bar bigint, revision integer NOT NULL DEFAULT 0,
 next_at timestamptz NOT NULL DEFAULT now(), valued_at timestamptz DEFAULT now(), last_error text,
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS paper_runs_owner_asset_strategy ON paper_runs(owner_id,asset_id,strategy);

CREATE INDEX IF NOT EXISTS paper_runs_due ON paper_runs(next_at) WHERE active;

CREATE TABLE IF NOT EXISTS paper_events (
 run_id uuid NOT NULL REFERENCES paper_runs(id), bar_time bigint NOT NULL,
 observed_at timestamptz NOT NULL, evidence jsonb NOT NULL, PRIMARY KEY(run_id,bar_time)
);
-- 0028_paper_market_benchmark.sql
CREATE TABLE IF NOT EXISTS paper_market_screens (
  epoch integer PRIMARY KEY,
  captured_at timestamptz NOT NULL DEFAULT now(),
  universe jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS paper_market_accounts (
  policy text PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  epoch integer NOT NULL DEFAULT -1,
  revision integer NOT NULL DEFAULT 0,
  last_error text,
  next_at timestamptz NOT NULL DEFAULT now(),
  state jsonb NOT NULL,
  rounds jsonb NOT NULL DEFAULT '[]'
);
-- 0029_paper_ai_accounts.sql
CREATE TABLE IF NOT EXISTS paper_ai_screens (LIKE paper_market_screens INCLUDING ALL);

DO $$
BEGIN
  IF to_regclass('paper_ai_accounts') IS NULL THEN
    CREATE TABLE paper_ai_accounts (LIKE paper_market_accounts INCLUDING ALL);
    ALTER TABLE paper_ai_accounts RENAME COLUMN policy TO account_id;
  END IF;
END $$;
-- 0030_paper_hourly_reviews.sql
-- Existing benchmark slots were measured in days from the common funding time.
UPDATE paper_ai_screens SET epoch = epoch * 24 WHERE epoch IN (1, 2);

UPDATE paper_ai_accounts a SET
  epoch = CASE WHEN epoch < 0 THEN epoch ELSE epoch * 24 END,
  revision = revision + 1,
  next_at = CASE WHEN epoch IN (0, 1)
    THEN LEAST(next_at, started_at + (epoch * 24 + 1) * interval '1 hour')
    ELSE next_at END,
  rounds = COALESCE((
    SELECT jsonb_agg(r || jsonb_build_object(
      'epoch', (r->>'epoch')::int * 24, 'method', 'daily-v1'
    ) ORDER BY ord)
    FROM jsonb_array_elements(a.rounds) WITH ORDINALITY AS j(r, ord)
  ), '[]'::jsonb)
WHERE a.epoch >= 0 AND NOT EXISTS (
  SELECT 1 FROM jsonb_array_elements(a.rounds) AS r WHERE r ? 'method'
);
-- 0031_paper_switch_readings.sql
-- Each hourly market scan keeps its market switch reading (index close, average, breadth, result).
ALTER TABLE paper_ai_screens ADD COLUMN IF NOT EXISTS market jsonb;

ALTER TABLE paper_market_screens ADD COLUMN IF NOT EXISTS market jsonb;
$paper_catchup$;
  END IF;
END
$paper_catchup_outer$;
