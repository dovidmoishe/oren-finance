// Out-of-band switch for delegated signing (table `signing_controls`).
// The signer gate reads it immediately before every signature and broadcast,
// so a halt takes effect on the next request with no deploy or restart.
//
//   node lib/db/signing-control.mjs status
//   node lib/db/signing-control.mjs halt "<reason>"
//   node lib/db/signing-control.mjs resume
//
// Needs the admin POSTGRES_URL (the api-migrate service's env): the API and
// gate runtime roles can read the switch but never change it.
import { config } from 'dotenv';
import postgres from 'postgres';

config({ path: '.env' });

const [command, ...rest] = process.argv.slice(2);
if (!['status', 'halt', 'resume'].includes(command ?? '')) {
  console.error('Usage: signing-control.mjs status | halt "<reason>" | resume');
  process.exit(2);
}
if (!process.env.POSTGRES_URL) throw new Error('POSTGRES_URL is not defined');

const sql = postgres(process.env.POSTGRES_URL, {
  max: 1,
  connection: { application_name: 'oren-signing-control' },
});
try {
  if (command !== 'status') {
    const halted = command === 'halt';
    const reason = halted ? rest.join(' ').slice(0, 200) || 'manual halt' : null;
    await sql`
      INSERT INTO signing_controls (id, delegated_signing_halted, reason, updated_at)
      VALUES (1, ${halted}, ${reason}, now())
      ON CONFLICT (id) DO UPDATE SET
        delegated_signing_halted = EXCLUDED.delegated_signing_halted,
        reason = EXCLUDED.reason,
        updated_at = EXCLUDED.updated_at`;
  }
  const [row] = await sql`
    SELECT delegated_signing_halted, reason, updated_at
    FROM signing_controls WHERE id = 1`;
  console.log(
    JSON.stringify({
      halted: row ? row.delegated_signing_halted : true,
      reason: row?.reason ?? null,
      updatedAt: row?.updated_at ?? null,
    }),
  );
} finally {
  await sql.end({ timeout: 5 });
}
