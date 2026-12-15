-- Shared client limiter (api/src/abuse). One row per bucket charged by one
-- request. Keys are HMAC-SHA256 hex under CLIENT_LIMIT_SECRET with a short
-- kind prefix; the CHECK keeps raw IPs, device ids and fingerprints out.
-- Its own migration so it never shares a transaction with 0052's enum change.
CREATE TABLE client_limit_hits (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action text NOT NULL CHECK (action ~ '^[a-z0-9-]{1,64}$'),
  key text NOT NULL CHECK (key ~ '^[a-z]{1,16}:[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX client_limit_hits_action_key_created_idx
  ON client_limit_hits (action, key, created_at);
--> statement-breakpoint
CREATE INDEX client_limit_hits_created_idx ON client_limit_hits (created_at);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON client_limit_hits FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON client_limit_hits TO oren_api_runtime;
    GRANT USAGE, SELECT ON SEQUENCE client_limit_hits_id_seq TO oren_api_runtime;
  END IF;
END $$;
