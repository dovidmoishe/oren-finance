-- Each hourly market scan keeps its market switch reading (index close, average, breadth, result).
ALTER TABLE paper_ai_screens ADD COLUMN IF NOT EXISTS market jsonb;
--> statement-breakpoint
ALTER TABLE paper_market_screens ADD COLUMN IF NOT EXISTS market jsonb;
