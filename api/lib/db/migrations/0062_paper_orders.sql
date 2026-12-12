-- Paper orders: one virtual account per user, with holdings and the orders
-- that filled them. Simulation only; no real money or wallet is involved.
CREATE TABLE IF NOT EXISTS paper_accounts (
 owner_id text PRIMARY KEY,
 cash_usdc_raw numeric(30,0) NOT NULL CHECK (cash_usdc_raw >= 0),
 starting_usdc_raw numeric(30,0) NOT NULL CHECK (starting_usdc_raw > 0),
 cost_model text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS paper_holdings (
 owner_id text NOT NULL REFERENCES paper_accounts(owner_id) ON DELETE CASCADE,
 mint text NOT NULL,
 asset_id text NOT NULL,
 ticker text NOT NULL,
 quantity_raw numeric(40,0) NOT NULL CHECK (quantity_raw > 0),
 cost_usdc_raw numeric(30,0) NOT NULL CHECK (cost_usdc_raw >= 0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (owner_id, mint)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS paper_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id text NOT NULL REFERENCES paper_accounts(owner_id) ON DELETE CASCADE,
 idempotency_key text,
 -- What was asked (side, asset, amount), so a reused key with a different
 -- request is refused instead of answered with the earlier order.
 request_key text NOT NULL,
 side text NOT NULL CHECK (side IN ('buy','sell')),
 asset_id text NOT NULL,
 ticker text NOT NULL,
 mint text NOT NULL,
 input_raw numeric(40,0) NOT NULL CHECK (input_raw > 0),
 -- A close-out of a holding worth under the fee can fetch nothing.
 output_raw numeric(40,0) NOT NULL CHECK (output_raw >= 0),
 fee_usdc_raw numeric(30,0) NOT NULL CHECK (fee_usdc_raw >= 0),
 cash_after_usdc_raw numeric(30,0) NOT NULL CHECK (cash_after_usdc_raw >= 0),
 quote jsonb NOT NULL,
 cost_model text NOT NULL,
 explanation text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS paper_orders_owner_idempotency ON paper_orders(owner_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS paper_holdings_owner_asset ON paper_holdings(owner_id, asset_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS paper_orders_owner_created ON paper_orders(owner_id, created_at DESC);
--> statement-breakpoint
DO $$ BEGIN
 REVOKE ALL ON paper_accounts, paper_holdings, paper_orders FROM PUBLIC;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='oren_api_runtime') THEN
 GRANT SELECT, INSERT, UPDATE, DELETE ON paper_accounts TO oren_api_runtime;
 GRANT SELECT, INSERT, UPDATE, DELETE ON paper_holdings TO oren_api_runtime;
 GRANT SELECT, INSERT, UPDATE, DELETE ON paper_orders TO oren_api_runtime;
 END IF;
END $$;
