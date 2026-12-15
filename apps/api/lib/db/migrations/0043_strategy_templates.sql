-- Strategy templates (docs/strategy-templates.md). A strategy has immutable,
-- versioned source with its gate report; a run pins one version with the
-- user's param values and holds; every decision and change is recorded.
CREATE TABLE IF NOT EXISTS strategies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_kind text NOT NULL CHECK (author_kind IN ('oren', 'user', 'agent')),
  owner_id text,
  slug text UNIQUE,
  name text NOT NULL,
  summary text NOT NULL DEFAULT '',
  thesis text,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (author_kind = 'oren' OR owner_id IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategies_owner ON strategies(owner_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS strategy_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  strategy_id uuid NOT NULL REFERENCES strategies(id),
  version integer NOT NULL CHECK (version > 0),
  source text NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  params_schema jsonb NOT NULL,
  changelog text NOT NULL DEFAULT '',
  authoring jsonb,
  gate_report jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'gated', 'paper', 'approved', 'live', 'retired')),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (strategy_id, version),
  UNIQUE (strategy_id, sha256)
);
--> statement-breakpoint
-- Rules running on someone's money never change silently: a version's code,
-- schema and gate report are written once. Changes are new versions.
CREATE OR REPLACE FUNCTION strategy_versions_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source IS DISTINCT FROM OLD.source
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
DROP TRIGGER IF EXISTS strategy_versions_immutable ON strategy_versions;
--> statement-breakpoint
CREATE TRIGGER strategy_versions_immutable BEFORE UPDATE ON strategy_versions
  FOR EACH ROW EXECUTE FUNCTION strategy_versions_immutable();
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS strategy_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  wallet text,
  version_id uuid NOT NULL REFERENCES strategy_versions(id),
  mode text NOT NULL CHECK (mode IN ('paper', 'live')),
  assets jsonb NOT NULL,
  params jsonb NOT NULL,
  params_revision integer NOT NULL DEFAULT 1,
  limits jsonb NOT NULL,
  -- Paper runs: cash and positions in raw units, peak and costs for the limits.
  book jsonb,
  -- Each ticker's resolved asset and traded mint, fixed when the run starts.
  refs jsonb,
  next_at timestamptz,
  holds jsonb NOT NULL DEFAULT '[]'::jsonb,
  state jsonb,
  last_decision_at timestamptz,
  ended_at timestamptz,
  revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (mode = 'paper' OR wallet IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_runs_owner ON strategy_runs(owner_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS strategy_decisions (
  run_id uuid NOT NULL REFERENCES strategy_runs(id),
  at timestamptz NOT NULL,
  version_id uuid NOT NULL REFERENCES strategy_versions(id),
  params_revision integer NOT NULL,
  context_digest text NOT NULL,
  targets jsonb NOT NULL,
  checks jsonb NOT NULL,
  state_in jsonb,
  state_out jsonb,
  PRIMARY KEY (run_id, at)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS strategy_events (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES strategy_runs(id),
  at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL CHECK (type IN ('created', 'params', 'limits', 'hold', 'release', 'decision', 'order', 'fill', 'skip', 'summary', 'ended')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_events_run ON strategy_events(run_id, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strategy_runs_due ON strategy_runs(next_at) WHERE ended_at IS NULL AND mode = 'paper';
