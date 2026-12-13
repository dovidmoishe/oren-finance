-- Oren-managed privacy for strategies (docs/autonomous-trading-build-board.md, A2).
-- Private strategy code and theses are sealed with a data key per owner
-- (src/strategies/secrets). Only the wrapped key is stored here; the master
-- keys that unwrap it live in config (STRATEGY_DATA_KEYS), never in Postgres.
-- Deleting an owner's rows makes everything sealed for them unreadable.
CREATE TABLE IF NOT EXISTS strategy_owner_keys (
  owner_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  -- The master key id that wraps this key; rewrapping changes it.
  kek_id text NOT NULL,
  wrapped_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Set when a newer version replaces it. A retired key still opens old values
  -- until rotation re-seals them; then it can be destroyed.
  retired_at timestamptz,
  PRIMARY KEY (owner_id, version)
);
--> statement-breakpoint
-- One key seals new values for each owner.
CREATE UNIQUE INDEX IF NOT EXISTS strategy_owner_keys_active
  ON strategy_owner_keys (owner_id) WHERE retired_at IS NULL;
--> statement-breakpoint
-- A version's code still never changes, but its stored form may: plaintext may
-- be sealed and a sealed value re-sealed under a newer key, only when the new
-- value is sealed and the code hash stays the same. The store checks that the
-- sealed value opens to code with that hash before it writes.
CREATE OR REPLACE FUNCTION strategy_versions_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.source IS DISTINCT FROM OLD.source
      AND NOT (NEW.source LIKE 'oren:enc:v1:%' AND NEW.sha256 = OLD.sha256))
    OR NEW.sha256 IS DISTINCT FROM OLD.sha256
    OR NEW.params_schema IS DISTINCT FROM OLD.params_schema
    OR NEW.strategy_id IS DISTINCT FROM OLD.strategy_id
    OR NEW.version IS DISTINCT FROM OLD.version
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'strategy versions are immutable: add a new version';
  END IF;
  IF OLD.gate_report IS NOT NULL AND NEW.gate_report IS DISTINCT FROM OLD.gate_report THEN
    RAISE EXCEPTION 'a strategy version keeps its first gate report';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Keep a deletion marker outside the key rows so retries cannot recreate key 1.
CREATE TABLE IF NOT EXISTS strategy_key_erasure (
  owner_digest text PRIMARY KEY,
  erased_at timestamptz NOT NULL DEFAULT now()
);
