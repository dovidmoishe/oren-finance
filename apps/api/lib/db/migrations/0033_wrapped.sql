CREATE TABLE wrapped_cards (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{12}$'),
  serial integer GENERATED ALWAYS AS IDENTITY UNIQUE,
  privy_user_id text NOT NULL,
  wallet text NOT NULL,
  year integer NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  status text NOT NULL DEFAULT 'building' CHECK (status IN ('building', 'ready', 'empty', 'failed')),
  scanned integer NOT NULL DEFAULT 0 CHECK (scanned >= 0),
  total integer CHECK (total >= 0),
  build_id text,
  kind text NOT NULL DEFAULT 'stocks' CHECK (kind IN ('stocks', 'crypto')),
  stats jsonb,
  private jsonb,
  crypto_stats jsonb,
  crypto_private jsonb,
  share_amounts boolean NOT NULL DEFAULT false,
  name text,
  username text,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX wrapped_cards_active_wallet_year_idx ON wrapped_cards (wallet, year) WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE INDEX wrapped_cards_privy_user_idx ON wrapped_cards (privy_user_id, created_at);
--> statement-breakpoint
CREATE INDEX wrapped_cards_ready_year_idx ON wrapped_cards (year) WHERE status = 'ready' AND deleted_at IS NULL;
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON wrapped_cards FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON wrapped_cards TO oren_api_runtime;
  END IF;
END $$;
