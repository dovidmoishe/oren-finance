-- Idempotent: databases that applied this branch before the master merge
-- already ran these statements under journal timestamp 1796772081012.
-- Drizzle reapplies any entry newer than that timestamp, so a second pass
-- must leave an existing split index and scan table alone.
DROP INDEX IF EXISTS wrapped_cards_active_wallet_year_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS wrapped_cards_active_owner_wallet_year_idx
  ON wrapped_cards (wallet, year)
  WHERE deleted_at IS NULL AND privy_user_id <> 'did:oren:wrapped-lookup';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS wrapped_cards_active_lookup_wallet_year_idx
  ON wrapped_cards (wallet, year)
  WHERE deleted_at IS NULL AND privy_user_id = 'did:oren:wrapped-lookup';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS wrapped_lookup_scans (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS wrapped_lookup_scans_started_idx ON wrapped_lookup_scans (started_at);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON wrapped_lookup_scans FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON wrapped_lookup_scans TO oren_api_runtime;
    GRANT USAGE, SELECT ON SEQUENCE wrapped_lookup_scans_id_seq TO oren_api_runtime;
  END IF;
END $$;
