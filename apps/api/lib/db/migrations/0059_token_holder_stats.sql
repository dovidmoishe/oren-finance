-- Daily holder counts for Solana stock tokens from CoinGecko's onchain data
-- (beta). A cache of public market data, never a balance of record: one row
-- per mint per UTC day. `token_info` rows carry the rank-band distribution;
-- `holders_chart` rows are backfilled counts and never overwrite them.
CREATE TABLE token_holder_stats (
  mint text NOT NULL CHECK (mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  day date NOT NULL,
  source text NOT NULL CHECK (source IN ('token_info', 'holders_chart')),
  holder_count integer NOT NULL CHECK (holder_count >= 0),
  top10_pct numeric(7, 4),
  rank11_20_pct numeric(7, 4),
  rank21_40_pct numeric(7, 4),
  rest_pct numeric(7, 4),
  source_updated_at timestamptz,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (mint, day)
);
--> statement-breakpoint
CREATE INDEX token_holder_stats_fetched_idx ON token_holder_stats (fetched_at);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON token_holder_stats FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON token_holder_stats TO oren_api_runtime;
  END IF;
END $$;
