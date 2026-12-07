ALTER TABLE executions ADD COLUMN reward_user_id text;
--> statement-breakpoint
CREATE TABLE reward_weeks (
  starts_at timestamptz PRIMARY KEY,
  mints text[] NOT NULL CHECK (cardinality(mints)>0),
  rules_version integer NOT NULL DEFAULT 1 CHECK (rules_version=1),
  settled_at timestamptz,
  paused boolean NOT NULL DEFAULT false,
  report jsonb CHECK (jsonb_typeof(report)='array')
);
--> statement-breakpoint
CREATE TABLE reward_clearances (
  user_id text NOT NULL, mint text NOT NULL, country text NOT NULL,
  valid_until timestamptz NOT NULL, evidence text NOT NULL, PRIMARY KEY(user_id,mint)
);
--> statement-breakpoint
CREATE TABLE reward_reviews (
  week timestamptz NOT NULL REFERENCES reward_weeks,
  user_id text NOT NULL,
  reviewed_mint text NOT NULL,
  eligible boolean NOT NULL,
  reason text NOT NULL,
  PRIMARY KEY (week,user_id)
);
--> statement-breakpoint
CREATE TABLE reward_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week timestamptz NOT NULL REFERENCES reward_weeks,
  place integer NOT NULL CHECK (place BETWEEN 1 AND 10),
  user_id text NOT NULL,
  wallet text NOT NULL,
  mint text NOT NULL,
  ticker text NOT NULL,
  deadline timestamptz NOT NULL,
  -- Payout state. Changes only through the rewards transition helper.
  status text NOT NULL DEFAULT 'unclaimed' CONSTRAINT reward_awards_status_valid
    CHECK (status IN ('unclaimed', 'claimed', 'signed', 'unconfirmed', 'failed', 'paid')),
  claimed_at timestamptz,
  paid_at timestamptz,
  last_checked timestamptz,
  issue text,
  alerted_issue text,
  network_fee_lamports bigint NOT NULL DEFAULT 0,
  rent_lamports bigint NOT NULL DEFAULT 0,
  raw_amount numeric(20,0),
  decimals integer,
  signed_tx text,
  signature text UNIQUE,
  expiry_height bigint,
  UNIQUE(week,user_id), UNIQUE(week,wallet), UNIQUE(week,place),
  CHECK (paid_at IS NULL OR (signature IS NOT NULL AND claimed_at IS NOT NULL)),
  CONSTRAINT reward_awards_status_columns CHECK (
    (status = 'unclaimed') = (claimed_at IS NULL)
    AND (status = 'paid') = (paid_at IS NOT NULL)
    AND (status NOT IN ('signed', 'unconfirmed', 'failed', 'paid') OR (signature IS NOT NULL AND signed_tx IS NOT NULL))
  )
);
--> statement-breakpoint
CREATE INDEX reward_awards_owner_idx ON reward_awards(user_id,week DESC);
--> statement-breakpoint
ALTER TABLE reward_awards ADD COLUMN prepared_slot bigint, ADD COLUMN attempts jsonb NOT NULL DEFAULT '[]';
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='oren_api_runtime') THEN
    REVOKE ALL ON reward_weeks,reward_reviews,reward_clearances,reward_awards FROM oren_api_runtime;
    GRANT SELECT ON reward_weeks,reward_reviews,reward_clearances TO oren_api_runtime;
    GRANT SELECT(id,week,place,user_id,wallet,mint,ticker,deadline,status,claimed_at,paid_at,signature,raw_amount,decimals) ON reward_awards TO oren_api_runtime;
    GRANT UPDATE(status,claimed_at) ON reward_awards TO oren_api_runtime;
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX reward_approval_execution_idx ON trade_approvals(execution_id,wallet);
--> statement-breakpoint
CREATE INDEX reward_delegated_signature_idx ON mcp_delegated_executions(chain_signature) WHERE chain_signature IS NOT NULL;
