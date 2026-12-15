import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../../database/schema';
import { testStrategySecrets } from '../../test/strategy-secrets';
import { BUILTINS } from '../builtin';
import { StrategySandbox } from '../sandbox';
import { StrategyDraftStore } from '../strategy-drafts.store';
import { sha256, StrategyVersionStore } from '../strategy-versions.store';
import { parseKeyring } from './envelope';
import { SealedFieldsRepository } from './sealed-fields.repository';
import {
  StrategySecretPlaintextError,
  StrategySecretUnreadableError,
} from './strategy-secrets.errors';
import { StrategySecretsMaintenance } from './strategy-secrets.maintenance';
import {
  RETIRED_KEY_GRACE_MS,
  type StrategySecrets,
  type StrategySecretsConfig,
} from './strategy-secrets.service';

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;

const migration = (name: string) =>
  readFileSync(
    resolve(__dirname, '../../../lib/db/migrations', name),
    'utf8',
  ).replaceAll('--> statement-breakpoint', '');

const keyring = (spec: string, active?: string) => parseKeyring(spec, active);
const k1 = `k1:${randomBytes(32).toString('base64')}`;
const k2 = `k2:${randomBytes(32).toString('base64')}`;

(url ? describe : describe.skip)(
  'strategy secrets on isolated PostgreSQL',
  () => {
    let admin: ReturnType<typeof postgres>;
    let client: ReturnType<typeof postgres>;
    let db: ReturnType<typeof drizzle<typeof schema>>;
    let sandbox: StrategySandbox;
    const namespace = 'secrets_test_' + randomUUID().replaceAll('-', '');
    const code = BUILTINS['market-switch'].source;
    let marker = 0;
    /** Plaintext that must never appear at rest. */
    const secret = (label: string) =>
      `MARKER-${label}-${++marker}-${randomUUID().slice(0, 8)}`;

    /** A fresh service (empty key cache) and stores over one keyring. */
    const stack = async (config: Partial<StrategySecretsConfig> = {}) => {
      const secrets = await testStrategySecrets(db, {
        STRATEGY_KEYRING: keyring(k1),
        ...config,
      });
      return {
        secrets,
        versions: new StrategyVersionStore(db, sandbox, secrets),
        drafts: new StrategyDraftStore(db, secrets),
        maintenance: new StrategySecretsMaintenance(
          secrets,
          new SealedFieldsRepository(db),
        ),
      };
    };

    const authored = async (
      versions: StrategyVersionStore,
      ownerId: string,
      tag: string,
    ) => {
      const thesis = secret(`${tag}-thesis`);
      const codeMarker = secret(`${tag}-code`);
      const source = `${code}\n// ${codeMarker}\n`;
      const v = await versions.createStrategy({
        ownerId,
        authorKind: 'agent',
        name: 'Switch',
        summary: 'A switch',
        thesis,
        source,
        authoring: { model: 'm', attempts: 1, thesis },
      });
      return { v, thesis, source, codeMarker };
    };

    /** Every text value in the test schema, as one string. */
    const everything = async () => {
      const tables = await client<{ table_name: string }[]>`
        select table_name from information_schema.tables where table_schema = ${namespace}`;
      const dumps: string[] = [];
      for (const { table_name } of tables) {
        const rows = await client.unsafe(
          `select row_to_json(t)::text as j from "${table_name}" t`,
        );
        dumps.push(...rows.map((r) => String(r.j)));
      }
      return dumps.join('\n');
    };

    beforeAll(async () => {
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
        throw new Error('Use a disposable local database');
      admin = postgres(url!, { onnotice: () => {} });
      await admin.unsafe('create schema ' + namespace);
      client = postgres(url!, {
        connection: { search_path: namespace },
        onnotice: () => {},
      });
      await client.unsafe(migration('0043_strategy_templates.sql'));
      await client.unsafe(migration('0045_strategy_drafts.sql'));
      await client.unsafe(migration('0057_agent_names.sql'));
      db = drizzle(client, { schema });
      sandbox = await StrategySandbox.create();
    });

    afterAll(async () => {
      sandbox?.dispose();
      await client?.end();
      await admin?.unsafe(`drop schema ${namespace} cascade`);
      await admin?.end();
    });

    it('stores code and theses sealed and reads them back open, built-ins stay open', async () => {
      const { versions, drafts } = await stack();
      const { v, thesis, source, codeMarker } = await authored(
        versions,
        'alice',
        'rest',
      );
      const draftThesis = secret('draft');
      const draft = await drafts.create({
        ownerId: 'alice',
        threadId: null,
        thesis: draftThesis,
        assets: ['QQQ'],
        cadence: null,
        revisesVersionId: null,
        authorModel: 'm',
      });
      expect(draft.thesis).toBe(draftThesis);
      expect(await versions.getVersion(v.id)).toMatchObject({
        source,
        authoring: { thesis },
      });
      expect((await versions.getVersionFor(v.id, 'alice')).source).toBe(source);
      expect((await drafts.get(draft.id, 'alice')).thesis).toBe(draftThesis);
      expect((await drafts.list('alice'))[0].thesis).toBe(draftThesis);
      const mine = await versions.listStrategies('alice');
      expect(mine.find((s) => s.versionId === v.id)?.thesis).toBe(thesis);
      await client`update strategies set visibility='public' where id=${v.strategyId}`;
      expect(await versions.getVersionFor(v.id, 'viewer')).toMatchObject({
        source,
        authoring: null,
      });
      expect(await versions.getVersionFor(v.id, 'alice')).toMatchObject({
        authoring: { thesis },
      });
      // Built-ins are public code and stay readable without a key.
      const builtin = mine.find((s) => s.slug === 'market-switch');
      const [raw] = await client<{ source: string }[]>`
        select source from strategy_versions where id = ${builtin!.versionId}`;
      expect(raw.source).toBe(code);

      const atRest = await everything();
      for (const plain of [thesis, draftThesis, codeMarker])
        expect(atRest).not.toContain(plain);
    });

    it('refuses to open a strategy moved to another account', async () => {
      // Catches sealing without the owner in the additional data: a row
      // re-pointed at another owner must not decrypt under their key.
      const { versions } = await stack();
      const { v } = await authored(versions, 'mallory-victim', 'move');
      await versions.getVersion(v.id);
      await (
        await stack()
      ).secrets.seal('mallory', 'strategy.thesis', 'x', 'test-row');
      await client`update strategies set owner_id = 'mallory' where id = ${v.strategyId}`;
      const fresh = (await stack()).versions;
      await expect(fresh.getVersionFor(v.id, 'mallory')).rejects.toMatchObject({
        name: 'StrategySecretUnreadableError',
        reason: 'authentication_failed',
      });
    });

    it('seals legacy plaintext once, keeps reads working meanwhile, and refuses plaintext after cut-over', async () => {
      const { versions, maintenance } = await stack();
      const thesis = secret('legacy');
      const source = `${code}\n// ${secret('legacy-code')}\n`;
      const [s] = await client<{ id: string }[]>`
        insert into strategies (author_kind, owner_id, name, thesis)
        values ('agent', 'lena', 'Old', ${thesis}) returning id`;
      const [v] = await client<{ id: string }[]>`
        insert into strategy_versions (strategy_id, version, source, sha256, params_schema, authoring)
        values (${s.id}, 1, ${source}, ${sha256(source)}, '{}'::jsonb,
          ${JSON.stringify({ model: null, attempts: 1, thesis })}::jsonb) returning id`;
      const [bad] = await client<{ id: string }[]>`
        insert into strategy_versions (strategy_id, version, source, sha256, params_schema)
        values (${s.id}, 2, ${'tampered'}, ${sha256('original')}, '{}'::jsonb) returning id`;
      const [d] = await client<{ id: string }[]>`
        insert into strategy_drafts (owner_id, thesis, assets, author_model)
        values ('lena', ${thesis}, '["QQQ"]'::jsonb, 'm') returning id`;

      // Before the backfill: legacy rows read as they are ...
      expect((await versions.getVersion(v.id)).source).toBe(source);
      // ... until the cut-over flag refuses plaintext.
      const strict = await stack({ STRATEGY_SECRETS_REQUIRE_SEALED: true });
      await expect(strict.versions.getVersion(v.id)).rejects.toBeInstanceOf(
        StrategySecretPlaintextError,
      );

      const first = await maintenance.sealLegacy(2);
      const rest = await maintenance.sealLegacy(200);
      // Code that no longer matches its gated hash is left for a person.
      expect(first.sealed + rest.sealed).toBe(4);
      expect(rest.skipped).toBe(1);
      expect((await maintenance.sealLegacy()).sealed).toBe(0);

      expect(await strict.versions.getVersion(v.id)).toMatchObject({
        source,
        authoring: { thesis },
      });
      expect((await strict.drafts.get(d.id, 'lena')).thesis).toBe(thesis);
      const [raw] = await client<
        { source: string }[]
      >`select source from strategy_versions where id = ${bad.id}`;
      expect(raw.source).toBe('tampered');
      expect(await everything()).not.toContain(thesis);

      // The trigger still refuses a code change dressed as sealing.
      await expect(
        client`update strategy_versions set source = 'oren:enc:v1:1:AAAA', sha256 = 'x' where id = ${v.id}`,
      ).rejects.toThrow('immutable');
      await expect(
        client`update strategy_versions set source = 'other code' where id = ${v.id}`,
      ).rejects.toThrow('immutable');
    });

    it('rotates an owner key: re-seals everything, keeps the old key for a write in flight, then destroys it', async () => {
      const { versions, drafts, maintenance, secrets } = await stack();
      const { v, source, thesis } = await authored(versions, 'rita', 'rot');
      const d = await drafts.create({
        ownerId: 'rita',
        threadId: null,
        thesis,
        assets: ['QQQ'],
        cadence: null,
        revisesVersionId: null,
        authorModel: 'm',
      });
      // A write in flight: sealed with key 1 just before the rotation, as the
      // stores seal before their insert transaction, and committed after it.
      const lateId = randomUUID();
      const lateThesis = secret('rot-late');
      const lateSealed = await secrets.seal(
        'rita',
        'strategy.thesis',
        lateThesis,
        lateId,
      );
      const report = await maintenance.rotateOwner('rita');
      // Catches destroying the retired key at once: the late row below would
      // be sealed with a key that no longer exists, and never open again.
      expect(report).toMatchObject({ version: 2, destroyed: [], skipped: 0 });
      await client`insert into strategies (id, author_kind, owner_id, name, thesis)
        values (${lateId}, 'agent', 'rita', 'Late', ${lateSealed})`;
      const late = async () => {
        const [row] = await client<{ thesis: string }[]>`
          select thesis from strategies where id = ${lateId}`;
        return row.thesis;
      };
      expect(
        await secrets.open('rita', 'strategy.thesis', await late(), lateId),
      ).toBe(lateThesis);
      // Inside the grace period nothing destroys key 1, even asked directly.
      expect(await secrets.destroyRetiredVersion('rita', 1)).toBe(false);
      expect(await secrets.retiredVersions('rita')).toEqual([1]);

      // After it, the follow-up pass re-seals the late row, then drops the key.
      const finished = await maintenance.finishOwnerRotation(
        'rita',
        200,
        new Date(Date.now() + RETIRED_KEY_GRACE_MS + 60_000),
      );
      expect(finished).toMatchObject({
        version: 2,
        sealed: 1,
        destroyed: [1],
        skipped: 0,
      });
      expect(await secrets.retiredVersions('rita')).toEqual([]);
      expect(await late()).toMatch(/^oren:enc:v1:2:/);
      expect(
        await secrets.open('rita', 'strategy.thesis', await late(), lateId),
      ).toBe(lateThesis);
      const [raw] = await client<
        { source: string }[]
      >`select source from strategy_versions where id = ${v.id}`;
      expect(String(raw.source)).toMatch(/^oren:enc:v1:2:/);

      const fresh = await stack();
      expect((await fresh.versions.getVersion(v.id)).source).toBe(source);
      expect((await fresh.drafts.get(d.id, 'rita')).thesis).toBe(thesis);
      // New values use the new key.
      const next = await authored(fresh.versions, 'rita', 'rot2');
      const [n] =
        await client`select source from strategy_versions where id = ${next.v.id}`;
      expect(String(n.source)).toMatch(/^oren:enc:v1:2:/);
    });

    it('rotates the master key by rewrapping owner keys, and fails closed without the old one', async () => {
      const { versions } = await stack();
      const { v, source } = await authored(versions, 'mona', 'kek');
      // k2 configured but k1 dropped too early: reads fail, never guess.
      const early = await stack({ STRATEGY_KEYRING: keyring(k2) });
      await expect(early.versions.getVersion(v.id)).rejects.toMatchObject({
        reason: 'master_key_missing',
      });

      const both = await stack({ STRATEGY_KEYRING: keyring(`${k2},${k1}`) });
      let pass = await both.secrets.rewrapOwnerKeys(1);
      while (pass.remaining) pass = await both.secrets.rewrapOwnerKeys(1);
      expect(pass.unreadable).toBe(0);
      const [{ count }] = await client`
        select count(*)::int as count from strategy_owner_keys where kek_id <> 'k2'`;
      expect(count).toBe(0);

      const after = await stack({ STRATEGY_KEYRING: keyring(k2) });
      expect((await after.versions.getVersion(v.id)).source).toBe(source);
    });

    it('destroys an owner’s keys: their text is unreadable, a restored copy needs a live master key', async () => {
      const keys = await stack({ STRATEGY_KEYRING: keyring(`${k2},${k1}`) });
      const { v, source } = await authored(keys.versions, 'dora', 'del');
      const d = await keys.drafts.create({
        ownerId: 'dora',
        threadId: null,
        thesis: secret('del-draft'),
        assets: ['QQQ'],
        cadence: null,
        revisesVersionId: null,
        authorModel: 'm',
      });
      // A backup taken before deletion.
      const backup =
        await client`select * from strategy_owner_keys where owner_id = 'dora'`;

      expect(await keys.secrets.destroyOwnerKeys('dora')).toBe(1);
      expect(await keys.secrets.destroyOwnerKeys('dora')).toBe(0);
      await expect(
        keys.secrets.seal('dora', 'strategy.thesis', 'late retry', 'test-row'),
      ).rejects.toMatchObject({ reason: 'owner_erased' });
      await expect(keys.versions.getVersion(v.id)).rejects.toBeInstanceOf(
        StrategySecretUnreadableError,
      );
      await expect(keys.versions.listStrategies('dora')).rejects.toBeInstanceOf(
        StrategySecretUnreadableError,
      );
      // A queued draft that cannot be read fails at claim instead of drafting.
      await client`update strategy_drafts set started_at = now() where owner_id <> 'dora' and status = 'drafting'`;
      expect(await keys.drafts.claimNext()).toBeNull();
      const [failed] =
        await client`select status from strategy_drafts where id = ${d.id}`;
      expect(failed.status).toBe('failed');

      // A backup from before deletion lacks the marker as well as the deletion.
      await client`delete from strategy_key_erasure`;
      // Restore from backup: opens again while its master key is configured ...
      await client`insert into strategy_owner_keys ${client(backup)}`;
      const restored = await stack({
        STRATEGY_KEYRING: keyring(`${k2},${k1}`),
      });
      expect((await restored.versions.getVersion(v.id)).source).toBe(source);
      // ... and stays shut once that master key is retired.
      const retired = await stack({ STRATEGY_KEYRING: keyring(k1) });
      await expect(retired.versions.getVersion(v.id)).rejects.toMatchObject({
        reason: 'master_key_missing',
      });
    });

    it('advances beyond a full page of unreadable theses and retries them after key recovery', async () => {
      const { maintenance } = await stack();
      const other = await stack({ STRATEGY_KEYRING: keyring(k2) });
      await other.secrets.seal('blocked', 'strategy.thesis', 'x', 'test-row');
      await client`
        insert into strategies (id, author_kind, owner_id, name, thesis) values
        ('00000000-0000-0000-0000-000000000001','agent','blocked','A','one'),
        ('00000000-0000-0000-0000-000000000002','agent','blocked','B','two'),
        ('00000000-0000-0000-0000-000000000003','agent','ready','C','three')`;
      const report = await maintenance.sealLegacy(2);
      expect(report.skipped).toBeGreaterThanOrEqual(2);
      const [ready] = await client<{ thesis: string }[]>`
        select thesis from strategies where owner_id = 'ready'`;
      expect(ready.thesis).toMatch(/^oren:enc:/);
      expect((await other.maintenance.sealLegacy(2)).sealed).toBe(2);
    });

    it('keeps sealing past owners it cannot seal for, and leaves no erased owner’s plaintext readable', async () => {
      // Catches the sealing job aborting on the first erased owner, so rows
      // after it are never sealed, and erasure leaving legacy plaintext that
      // still reads back.
      const { maintenance, secrets, versions } = await stack();
      const legacy = async (ownerId: string) => {
        const thesis = secret(`${ownerId}-thesis`);
        const codeMarker = secret(`${ownerId}-code`);
        const source = `${code}\n// ${codeMarker}\n`;
        const [s] = await client<{ id: string }[]>`
          insert into strategies (author_kind, owner_id, name, thesis)
          values ('agent', ${ownerId}, 'Old', ${thesis}) returning id`;
        const [v] = await client<{ id: string }[]>`
          insert into strategy_versions (strategy_id, version, source, sha256, params_schema, authoring)
          values (${s.id}, 1, ${source}, ${sha256(source)}, '{}'::jsonb,
            ${JSON.stringify({ model: null, attempts: 1, thesis })}::jsonb) returning id`;
        await client`
          insert into strategy_drafts (owner_id, thesis, assets, author_model)
          values (${ownerId}, ${thesis}, '["QQQ"]'::jsonb, 'm')`;
        return { thesis, codeMarker, source, versionId: v.id };
      };
      const rawSource = async (versionId: string) => {
        const [row] = await client<{ source: string }[]>`
          select source from strategy_versions where id = ${versionId}`;
        return row.source;
      };
      // Keys destroyed directly, as by a caller that skipped eraseOwner.
      const gone = await legacy('erin');
      await secrets.destroyOwnerKeys('erin');
      // An owner whose key this process cannot unwrap (another master key).
      const locked = await legacy('lock');
      const other = await stack({ STRATEGY_KEYRING: keyring(k2) });
      await other.secrets.seal('lock', 'strategy.thesis', 'x', 'test-row');
      const after = await legacy('zed');

      const report = await maintenance.sealLegacy();
      // Thesis, code, authoring thesis and draft thesis, for each owner.
      expect(report).toMatchObject({ erased: 4, sealed: 4 });
      expect(report.skipped).toBeGreaterThanOrEqual(4);
      expect(await rawSource(locked.versionId)).toBe(locked.source);
      expect((await versions.getVersion(after.versionId)).source).toBe(
        after.source,
      );
      expect(await rawSource(after.versionId)).toMatch(/^oren:enc:v1:1:/);
      await expect(versions.getVersion(gone.versionId)).rejects.toMatchObject({
        name: 'StrategySecretUnreadableError',
        reason: 'owner_erased',
      });

      // Erasure itself overwrites plaintext; it does not wait for the job.
      const due = await legacy('nora');
      const sealed = await authored(versions, 'nora', 'erase');
      expect(await maintenance.eraseOwner('nora')).toEqual({
        keys: 1,
        erased: 4,
      });
      const atRest = await everything();
      for (const plain of [
        gone.thesis,
        gone.codeMarker,
        due.thesis,
        due.codeMarker,
        after.thesis,
        after.codeMarker,
      ])
        expect(atRest).not.toContain(plain);
      for (const id of [due.versionId, sealed.v.id])
        await expect(versions.getVersion(id)).rejects.toBeInstanceOf(
          StrategySecretUnreadableError,
        );
      // Nothing of theirs is left for the sealing job to trip on.
      expect((await maintenance.sealLegacy()).erased).toBe(0);
    });

    it('creates one key when an owner’s first two writes race', async () => {
      const a = await stack();
      const b = await stack();
      const [x, y] = await Promise.all([
        a.secrets.seal('racer', 'strategy.thesis', 'one', 'test-row'),
        b.secrets.seal('racer', 'strategy.thesis', 'two', 'test-row'),
      ]);
      const [{ count }] = await client`
        select count(*)::int as count from strategy_owner_keys where owner_id = 'racer'`;
      expect(count).toBe(1);
      const c: StrategySecrets = (await stack()).secrets;
      expect(await c.open('racer', 'strategy.thesis', x, 'test-row')).toBe(
        'one',
      );
      expect(await c.open('racer', 'strategy.thesis', y, 'test-row')).toBe(
        'two',
      );
    });
  },
);
