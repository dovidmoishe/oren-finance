-- The Re-tester (docs/strategy-templates.md, section 10): once a month each running
-- paper run is tested on the last month of prices and compared with its backtest.
-- A large gap is a `drift` finding. It has its own day and lease, apart from the
-- daily watch, so the two never hold each other up.
ALTER TABLE strategy_watch ADD COLUMN IF NOT EXISTS retested_on date;
--> statement-breakpoint
ALTER TABLE strategy_watch ADD COLUMN IF NOT EXISTS retest_claimed_until timestamptz;
--> statement-breakpoint
-- After a failed retest, the earliest day to try again, so a broken price feed
-- cannot spend the user's daily test allowance every few minutes.
ALTER TABLE strategy_watch ADD COLUMN IF NOT EXISTS retest_next_on date;
--> statement-breakpoint
ALTER TABLE strategy_findings DROP CONSTRAINT IF EXISTS strategy_findings_kind_check;
--> statement-breakpoint
ALTER TABLE strategy_findings ADD CONSTRAINT strategy_findings_kind_check CHECK (kind IN ('limit_stop', 'drawdown_near', 'daily_loss_near', 'costs_near', 'idle_cash', 'skips_repeat', 'drift'));
