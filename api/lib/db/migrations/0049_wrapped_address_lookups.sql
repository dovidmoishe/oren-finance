CREATE TABLE wrapped_address_lookups (
  ip_hash text NOT NULL CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  wallet text NOT NULL CHECK (char_length(wallet) BETWEEN 32 AND 44),
  seen_at timestamptz NOT NULL,
  PRIMARY KEY (ip_hash, wallet)
);
--> statement-breakpoint
CREATE INDEX wrapped_address_lookups_seen_idx ON wrapped_address_lookups (seen_at);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON wrapped_address_lookups FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON wrapped_address_lookups TO oren_api_runtime;
  END IF;
END $$;
