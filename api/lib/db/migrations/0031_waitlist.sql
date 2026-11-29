CREATE TABLE waitlist_signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list text NOT NULL DEFAULT 'autonomous' CHECK (list IN ('autonomous')),
  email text NOT NULL CHECK (email = lower(email) AND length(email) <= 254),
  source text NOT NULL DEFAULT 'web',
  consent_version text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmation_sent_at timestamptz,
  confirmed_at timestamptz,
  unsubscribed_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX waitlist_signups_list_email_idx ON waitlist_signups (list, email);
--> statement-breakpoint
CREATE INDEX waitlist_signups_list_status_created_idx ON waitlist_signups (list, status, created_at);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON waitlist_signups FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON waitlist_signups TO oren_api_runtime;
  END IF;
END $$;
