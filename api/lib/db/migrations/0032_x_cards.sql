CREATE TABLE x_cards (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{12}$'),
  serial integer GENERATED ALWAYS AS IDENTITY UNIQUE,
  privy_user_id text NOT NULL,
  x_user_id text NOT NULL,
  x_username text NOT NULL,
  x_name text NOT NULL,
  avatar_url text,
  label text,
  picks jsonb NOT NULL,
  posts_read integer NOT NULL CHECK (posts_read >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX x_cards_active_x_user_idx ON x_cards (x_user_id) WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE INDEX x_cards_privy_user_idx ON x_cards (privy_user_id, created_at);
--> statement-breakpoint
CREATE INDEX x_cards_created_idx ON x_cards (created_at);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON x_cards FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON x_cards TO oren_api_runtime;
  END IF;
END $$;
