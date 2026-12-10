-- These tables are new in this migration, so production has none. Preview databases
-- got older versions of them from earlier builds of this unreleased feature: drop them
-- so the tables below are created as defined here.
DROP TABLE IF EXISTS x_card_baskets, x_card_accounts, x_card_alerts, x_api_reads, x_cards;
--> statement-breakpoint
-- A posts card is read from X and is the handle's card: one active per X account and
-- per username (any case). An interests card is a visitor's pick of three interests
-- under a typed handle: no X account, never replaced, never the handle's card.
CREATE TABLE x_cards (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{12}$'),
  serial integer GENERATED ALWAYS AS IDENTITY UNIQUE,
  created_by text,
  x_user_id text,
  x_username text NOT NULL,
  x_name text NOT NULL,
  avatar_url text,
  label text,
  picks jsonb NOT NULL,
  basket jsonb,
  posts_read integer NOT NULL CHECK (posts_read >= 0),
  source text NOT NULL DEFAULT 'posts' CHECK (source IN ('posts', 'interests')),
  referred_by text,
  post_clicks integer NOT NULL DEFAULT 0,
  share_clicks integer NOT NULL DEFAULT 0,
  downloads integer NOT NULL DEFAULT 0,
  link_copies integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT x_cards_x_user_for_posts CHECK ((source = 'posts') = (x_user_id IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX x_cards_active_x_user_idx ON x_cards (x_user_id) WHERE deleted_at IS NULL AND source = 'posts';
--> statement-breakpoint
CREATE UNIQUE INDEX x_cards_active_username_idx ON x_cards (lower(x_username)) WHERE deleted_at IS NULL AND source = 'posts';
--> statement-breakpoint
CREATE INDEX x_cards_x_user_idx ON x_cards (x_user_id, created_at);
--> statement-breakpoint
CREATE INDEX x_cards_created_idx ON x_cards (created_at);
--> statement-breakpoint
CREATE INDEX x_cards_referred_by_idx ON x_cards (referred_by) WHERE referred_by IS NOT NULL;
--> statement-breakpoint
-- One paid X read attempt: who asked (the Oren account when signed in) and the
-- lowercased username asked for (the X id isn't known until X answers).
CREATE TABLE x_api_reads (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  privy_user_id text,
  x_username text NOT NULL,
  profiles integer NOT NULL CHECK (profiles >= 0),
  posts integer NOT NULL CHECK (posts >= 0),
  usd numeric(10, 4) NOT NULL CHECK (usd >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX x_api_reads_created_idx ON x_api_reads (created_at);
--> statement-breakpoint
CREATE TABLE x_card_accounts (
  x_user_id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE x_card_alerts (
  key text PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON x_cards FROM PUBLIC;
  REVOKE ALL ON x_api_reads FROM PUBLIC;
  REVOKE ALL ON x_card_alerts FROM PUBLIC;
  REVOKE ALL ON x_card_accounts FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON x_cards TO oren_api_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON x_api_reads TO oren_api_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON x_card_alerts TO oren_api_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON x_card_accounts TO oren_api_runtime;
  END IF;
END $$;
--> statement-breakpoint
-- X card baskets. Adding an enum value inside the migration transaction is allowed on
-- Postgres 12+, but the value can't be used until the transaction commits: nothing in
-- this migration may use 'x_card' (x_card_baskets below does not use the enum).
-- Drizzle's migrator runs every pending migration in one transaction, so no migration
-- deployed in the same batch as this one may use 'x_card' either (as a default, a
-- check, an insert or a cast). Ship such a migration in a later deploy.
ALTER TYPE "public"."execution_feature" ADD VALUE IF NOT EXISTS 'x_card';
--> statement-breakpoint
CREATE TABLE x_card_baskets (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  basket_id uuid NOT NULL UNIQUE,
  card_id text NOT NULL,
  privy_user_id text NOT NULL,
  own_card boolean NOT NULL,
  amount_usd numeric(20, 2) NOT NULL CHECK (amount_usd > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX x_card_baskets_created_idx ON x_card_baskets (created_at);
--> statement-breakpoint
CREATE INDEX x_card_baskets_card_idx ON x_card_baskets (card_id, created_at);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON x_card_baskets FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON x_card_baskets TO oren_api_runtime;
  END IF;
END $$;
