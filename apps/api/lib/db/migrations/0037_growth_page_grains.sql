-- Daily rollups for the admin page report: pages by the site that started the
-- visit (page_referrer), the first page of each visit (landing), and routes
-- that combine several pages such as /app/stocks/* (route, route_referrer), so
-- a visit to two of their pages counts once. Referrer grains use a dimension
-- of "<referrer> <path or route>". No column changes; only the allowed grains.
-- The rollup rebuilds every day that still has raw pageviews, so these grains
-- fill back as far as raw retention reaches on the first pass after deploy.
ALTER TABLE growth_daily_metrics DROP CONSTRAINT growth_daily_metrics_grain_check;
--> statement-breakpoint
ALTER TABLE growth_daily_metrics ADD CONSTRAINT growth_daily_metrics_grain_check
  CHECK (grain IN ('site', 'path', 'campaign', 'country', 'referrer', 'page_referrer', 'landing', 'route', 'route_referrer'));
