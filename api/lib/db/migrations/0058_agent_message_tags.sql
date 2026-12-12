-- A chat message can tag one of the user's agents: the question goes to that
-- agent, and its reply is shown under its name. Ending an agent keeps the
-- messages and its name; deleting the run only drops the tag.
ALTER TABLE agent_messages ADD COLUMN IF NOT EXISTS agent_run_id uuid REFERENCES strategy_runs(id) ON DELETE SET NULL;
