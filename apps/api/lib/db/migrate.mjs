import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

config({ path: '.env' });

if (!process.env.POSTGRES_URL) {
  throw new Error('POSTGRES_URL is not defined');
}

const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url));
// Migrations run while the previous release still serves traffic. A migration
// that waits on a lock held by live queries would queue every later query
// behind it, so give up quickly and fail the deploy instead; the old release
// keeps running and the deploy can be retried. See lib/db/README.md.
const LOCK_TIMEOUT_MS = 5_000;
// Upper bound for one statement, such as building an index on a large table.
const STATEMENT_TIMEOUT_MS = 10 * 60_000;

const connection = postgres(process.env.POSTGRES_URL, {
  max: 1,
  connection: {
    lock_timeout: LOCK_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    application_name: 'oren-migrate',
  },
});
const db = drizzle(connection);

try {
  console.log('Running database migrations...');
  const start = Date.now();
  await migrate(db, { migrationsFolder });
  console.log(`Migrations completed in ${Date.now() - start}ms.`);
} finally {
  await connection.end({ timeout: 5 });
}
