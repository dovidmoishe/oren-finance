CREATE TABLE private_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  wallet text NOT NULL,
  account_index integer NOT NULL DEFAULT 0 CHECK (account_index >= 0),
  private_address text NOT NULL CHECK (private_address <> wallet),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX private_accounts_user_wallet_index_idx ON private_accounts (user_id, wallet, account_index);
--> statement-breakpoint
CREATE UNIQUE INDEX private_accounts_private_address_idx ON private_accounts (private_address);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON private_accounts FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON private_accounts TO oren_api_runtime;
  END IF;
END $$;
