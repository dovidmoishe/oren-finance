-- A ranked observation can exist without a Token Info request that day.
ALTER TABLE holder_signals ALTER COLUMN holder_count DROP NOT NULL;
--> statement-breakpoint
-- Replace old one-time backfill schedules with a rolling display cache.
UPDATE holder_jobs SET next_at = now() WHERE job IN ('30', 'max') AND next_at > now() + interval '24 hours';
