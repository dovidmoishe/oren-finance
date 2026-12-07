# Database migrations

Postgres is Oren's app memory; Solana is the ledger. The schema lives in
`src/database/schema.ts` (drizzle table definitions used by the API) and in
the SQL files under `lib/db/migrations/`, which are what production runs.

## Migrations are hand-written

`drizzle-kit generate` is disabled (`pnpm db:generate` exits with an error).
The journal's only snapshot is `meta/0000_snapshot.json`, from the first
migration, so drizzle-kit would diff the current schema against the original
one and emit SQL that recreates tables that already exist. Many migrations
also carry things drizzle-kit does not model: grants for the restricted
runtime roles, `CHECK` constraints, data backfills.

To add a migration:

1. Write `lib/db/migrations/NNNN_short_name.sql`, where `NNNN` is the next
   index. Separate statements with `--> statement-breakpoint`.
2. Append an entry to `meta/_journal.json`: `idx` = NNNN, `tag` =
   `NNNN_short_name`, `version` `"7"`, `breakpoints: true`, and `when` = the
   current time in milliseconds. `when` must be later than every earlier
   entry: drizzle runs only entries newer than the last one it applied, so an
   older `when` is skipped silently.
3. Update `src/database/schema.ts` to match, so queries type-check.
4. Run `pnpm db:check` (CI runs it too) and apply the migration to a local
   database with `pnpm db:migrate`.

Never edit a migration that has shipped. drizzle records it as applied and
will not run it again; write a new migration instead.

If you draft SQL with drizzle-kit (for example against a scratch database),
review it line by line and keep only the statements for your change.

## How production applies them

`deploy.yml` runs the `api-migrate` service (`node lib/db/migrate.mjs`) with
the admin database credentials before the new API starts. All pending
migrations run in one transaction. `migrate.mjs` sets:

- `lock_timeout` = 5s: a migration that would wait on a lock held by live
  traffic fails fast instead of queueing every later query behind it. The
  deploy fails, the previous release keeps serving, and you retry (ideally at
  a quiet time) or rework the migration.
- `statement_timeout` = 10 minutes: an upper bound for one statement.

## Expand, then contract

The previous API release keeps running until the new one is healthy, so for a
while both run against the migrated schema. Every migration must work with
the release before it:

- **Expand** first: add tables, nullable columns or columns with a default,
  and new indexes. Ship the code that writes and reads the new shape.
- **Contract** in a later release, once no running code uses the old shape:
  drop columns or tables, add `NOT NULL` after a backfill, rename by
  copy-then-drop.
- `CREATE INDEX` blocks writes to the table while it builds. That is fine
  for small tables. For a large one, build the index by hand first with
  `CREATE INDEX CONCURRENTLY` (it cannot run inside the migrator's
  transaction), then ship a migration with `CREATE INDEX IF NOT EXISTS` and
  the same definition so the journal records it.
- Avoid `ALTER TABLE ... ADD COLUMN ... DEFAULT <volatile>` and type changes
  that rewrite a busy table; they hold an exclusive lock for the whole
  rewrite.
