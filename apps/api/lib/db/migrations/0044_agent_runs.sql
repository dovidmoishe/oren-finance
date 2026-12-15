-- Agent runs (api/src/agent-loop): Oren runs the agent loop itself; a model
-- gateway only answers turns. Each run keeps its stop reason, usage and
-- transcript, and each turn its record, after the gateway's logs expire.
CREATE TABLE IF NOT EXISTS agent_runs (
  id text PRIMARY KEY,
  kind text NOT NULL,
  owner_id text,
  model text NOT NULL,
  prompt_version text,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done')),
  stop_reason text CHECK (stop_reason IN ('end_turn', 'output', 'max_turns', 'max_tool_calls', 'budget', 'deadline', 'aborted', 'stuck', 'interrupted', 'model_error', 'tool_error')),
  ok boolean,
  error text,
  turns integer NOT NULL DEFAULT 0 CHECK (turns >= 0),
  tool_calls integer NOT NULL DEFAULT 0 CHECK (tool_calls >= 0),
  usage jsonb,
  output jsonb,
  messages jsonb,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK ((status = 'done') = (ended_at IS NOT NULL AND stop_reason IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS agent_runs_kind_started ON agent_runs(kind, started_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS agent_runs_owner ON agent_runs(owner_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS agent_turns (
  run_id text NOT NULL REFERENCES agent_runs(id),
  turn integer NOT NULL CHECK (turn > 0),
  served_model text,
  record jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, turn)
);
