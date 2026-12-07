-- Every status a money table can hold is a constrained value. Values come from
-- every writer the API, the signer gate and earlier releases ever had.
ALTER TABLE "trade_approvals" ADD CONSTRAINT "trade_approvals_status_valid" CHECK ("status" IN ('prepared', 'signing', 'signed', 'submitted', 'confirmed', 'failed'));
--> statement-breakpoint
-- A gas-sponsored trade is signed and sent by Privy in one call, so its row
-- reaches broadcast or confirmed with a chain signature before (or without)
-- the signed bytes. Only the sign-only path must keep its bytes first.
ALTER TABLE "mcp_delegated_executions" DROP CONSTRAINT "mcp_delegated_execution_signed_bytes_valid";
--> statement-breakpoint
ALTER TABLE "mcp_delegated_executions" ADD CONSTRAINT "mcp_delegated_execution_signed_bytes_valid" CHECK (
  ("state" <> 'signed' OR "signed_transaction" IS NOT NULL)
  AND ("state" NOT IN ('broadcast', 'confirmed') OR "signed_transaction" IS NOT NULL OR "chain_signature" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX "mcp_delegated_execution_waiting_idx" ON "mcp_delegated_executions" ("updated_at") WHERE "state" IN ('challenged', 'signing', 'pending', 'signed', 'broadcast');
--> statement-breakpoint
-- A direct trade's confirm must not depend on one process's memory: keep the
-- quote id and the exact prepared transaction the wallet was asked to sign.
ALTER TABLE "executions" ADD COLUMN "quote_id" text;
--> statement-breakpoint
ALTER TABLE "executions" ADD COLUMN "prepared_transaction" text;
--> statement-breakpoint
CREATE INDEX "executions_quote_id_idx" ON "executions" ("quote_id") WHERE "quote_id" IS NOT NULL;
--> statement-breakpoint
-- Out-of-band stop for delegated signing. The gate reads this row right before
-- every signature, so ops can halt signing without a deploy or restart.
CREATE TABLE "signing_controls" (
  "id" smallint PRIMARY KEY DEFAULT 1 CHECK ("id" = 1),
  "delegated_signing_halted" boolean NOT NULL DEFAULT false,
  "reason" text,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
INSERT INTO "signing_controls" ("id", "delegated_signing_halted") VALUES (1, false) ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Only the migration/admin role may change the switch. The gate and the API
-- read it; neither runtime role can turn signing back on.
DO $$
BEGIN
  REVOKE ALL ON "signing_controls" FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    REVOKE ALL ON "signing_controls" FROM oren_api_runtime;
    GRANT SELECT ON "signing_controls" TO oren_api_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_signer_gate') THEN
    REVOKE ALL ON "signing_controls" FROM oren_signer_gate;
    GRANT SELECT ON "signing_controls" TO oren_signer_gate;
  END IF;
END $$;
--> statement-breakpoint
-- The API's own record of authorizations it verified on chain as definitely
-- failed, so they stop counting against its independent daily budget. The API
-- appends after checking the chain itself; the gate cannot read or write it.
CREATE TABLE "mcp_api_trade_failures" (
  "intent_id" uuid PRIMARY KEY REFERENCES "mcp_api_trade_authorizations"("intent_id"),
  "chain_signature" text NOT NULL,
  "reason" text NOT NULL CHECK ("reason" IN ('chain_failure', 'expired_unlanded')),
  "verified_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON "mcp_api_trade_failures" FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_signer_gate') THEN
    REVOKE ALL ON "mcp_api_trade_failures" FROM oren_signer_gate;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    REVOKE ALL ON "mcp_api_trade_failures" FROM oren_api_runtime;
    GRANT SELECT, INSERT ON "mcp_api_trade_failures" TO oren_api_runtime;
  END IF;
END $$;
