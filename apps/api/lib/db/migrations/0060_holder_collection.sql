CREATE TABLE holder_jobs (
 mint text NOT NULL, job text NOT NULL CHECK(job IN ('info','30','max','ranked')),
 next_at timestamptz NOT NULL, failed boolean NOT NULL DEFAULT false,
 PRIMARY KEY(mint,job)
);
--> statement-breakpoint
CREATE TABLE holder_catalog (
 asset_id text PRIMARY KEY, mint text NOT NULL, symbol text NOT NULL, verified_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE holder_infra_addresses (
 address text PRIMARY KEY, class text NOT NULL CHECK(class IN ('issuer','exchange','pool','investor')),
 source text NOT NULL, note text NOT NULL
);
--> statement-breakpoint
CREATE TABLE token_top_holders (
 mint text NOT NULL, day date NOT NULL, rank smallint NOT NULL CHECK(rank BETWEEN 1 AND 40),
 address text NOT NULL, label text, amount numeric NOT NULL CHECK(amount>=0),
 pct numeric NOT NULL CHECK(pct BETWEEN 0 AND 100),
 class text NOT NULL CHECK(class IN ('issuer','exchange','pool','investor','unknown')),
 source_updated_at timestamptz NOT NULL, fetched_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(mint,day,rank), UNIQUE(mint,day,address)
);
--> statement-breakpoint
CREATE INDEX holder_retention ON token_top_holders(day);
--> statement-breakpoint
CREATE TABLE holder_signals (
 mint text NOT NULL, day date NOT NULL, fetched_at timestamptz NOT NULL DEFAULT now(),
 holder_count integer NOT NULL, growth_7d numeric, growth_30d numeric,
 investor_top10_pct numeric, investor_hhi numeric, whale_net_flow_pct numeric, whale_breadth integer,
 data_quality text NOT NULL CHECK(data_quality IN ('ok','partial','stale')),
 PRIMARY KEY(mint,day)
);
--> statement-breakpoint
DO $$ BEGIN
 REVOKE ALL ON holder_jobs, holder_catalog, holder_infra_addresses, token_top_holders, holder_signals FROM PUBLIC;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='oren_api_runtime') THEN
 GRANT SELECT,INSERT,UPDATE,DELETE ON holder_jobs,holder_catalog,token_top_holders,holder_signals TO oren_api_runtime;
 REVOKE INSERT, UPDATE, DELETE ON holder_infra_addresses FROM oren_api_runtime;
 GRANT SELECT ON holder_infra_addresses TO oren_api_runtime;
 END IF;
END $$;
