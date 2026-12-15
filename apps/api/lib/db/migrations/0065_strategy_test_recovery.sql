-- One replay attempt after the server that accepted a test stopped responding.
ALTER TABLE strategy_tests ADD COLUMN IF NOT EXISTS recovered_at timestamptz;
