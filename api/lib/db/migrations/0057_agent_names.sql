-- Agents (docs/strategy-templates.md, section 11): a paper run is the user's agent,
-- and it gets a name of its own. Null shows its strategy's name.
ALTER TABLE strategy_runs ADD COLUMN IF NOT EXISTS name text;
--> statement-breakpoint
ALTER TABLE strategy_runs DROP CONSTRAINT IF EXISTS strategy_runs_name_check;
--> statement-breakpoint
ALTER TABLE strategy_runs ADD CONSTRAINT strategy_runs_name_check CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 40);
