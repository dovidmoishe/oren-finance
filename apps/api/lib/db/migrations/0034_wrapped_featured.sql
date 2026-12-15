ALTER TABLE wrapped_cards ADD COLUMN allow_featuring boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE TABLE wrapped_featured (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  card_id text NOT NULL REFERENCES wrapped_cards (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('stocks', 'crypto')),
  year integer NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  section text NOT NULL DEFAULT 'featured' CHECK (section ~ '^[a-z0-9_]{1,40}$'),
  position integer NOT NULL DEFAULT 0,
  title text CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 80),
  note text,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX wrapped_featured_card_kind_section_idx ON wrapped_featured (card_id, kind, section);
--> statement-breakpoint
CREATE INDEX wrapped_featured_year_section_idx ON wrapped_featured (year, section, position);
--> statement-breakpoint
DO $$ BEGIN
  REVOKE ALL ON wrapped_featured FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oren_api_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON wrapped_featured TO oren_api_runtime;
  END IF;
END $$;
