-- X handles whose owners opted out of cards: their cards are deleted, they leave the
-- wall and they are never read from X again. Only the lowercased username is kept.
-- Nothing here uses the 'x_card' execution_feature value 0052 added (see 0052).
CREATE TABLE x_card_optouts (
  username_lower text PRIMARY KEY CHECK (username_lower ~ '^[a-z0-9_]{1,15}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX x_card_optouts_created_idx ON x_card_optouts (created_at);
--> statement-breakpoint
-- X accounts whose posts card an opt-out deleted: the opt-out follows the account when
-- it renames, so it gets no card under a new handle and its old links show nothing.
CREATE TABLE x_card_optout_accounts (
  x_user_id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
-- The public wall: active posts cards, newest first by collector number.
CREATE INDEX x_cards_wall_idx ON x_cards (serial) WHERE deleted_at IS NULL AND source = 'posts';
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON x_card_optouts FROM PUBLIC;
  REVOKE ALL ON x_card_optout_accounts FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON x_card_optouts TO oren_api_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON x_card_optout_accounts TO oren_api_runtime;
  END IF;
END $$;
