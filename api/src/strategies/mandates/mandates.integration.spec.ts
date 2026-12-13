import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { StrategyVersionStore } from '../strategy-versions.store';
import { StrategySandbox } from '../sandbox';
import { testStrategySecrets } from '../../test/strategy-secrets';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../../database/schema';
import { MandateAuthority } from './mandate-authority';
import {
  MandateConflictError,
  MandateDeniedError,
  MandateNotFoundError,
  MandateStrategyError,
} from './mandates.errors';
import { MandateJobRepository } from './mandate-jobs.repository';
import { MandateRepository } from './mandates.repository';
import { MandateService, type MandateTermsInput } from './mandates.service';

jest.setTimeout(20000);
const url = process.env.PAPER_TEST_DATABASE_URL;

async function reason(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'allowed';
  } catch (e) {
    if (e instanceof MandateDeniedError) return e.reason;
    throw e;
  }
}

(url ? describe : describe.skip)('mandates on isolated PostgreSQL', () => {
  let admin: ReturnType<typeof postgres>;
  let client: ReturnType<typeof postgres>;
  let service: MandateService;
  let authority: MandateAuthority;
  let sandbox: StrategySandbox;
  let builtinId: string;
  let privateId: string;
  const namespace = 'mandates_' + randomUUID().replaceAll('-', '');
  const inDays = (d: number) =>
    new Date(Date.now() + d * 86_400_000).toISOString();

  const terms = (over: Partial<MandateTermsInput> = {}): MandateTermsInput => ({
    strategyVersionId: builtinId,
    assets: ['qqq'],
    dailyInferenceUsd: '1.00',
    dailyLossUsd: '5',
    cadenceSeconds: 60,
    maxConcurrent: 2,
    expiresAt: inDays(30),
    ...over,
  });

  /** An approved mandate for alice. */
  async function approved(over: Partial<MandateTermsInput> = {}) {
    const m = await service.create('alice', { name: 'Test', ...terms(over) });
    await service.approve('alice', m.id, 1);
    return m.id;
  }

  const job = (
    mandateId: string,
    over: Partial<Parameters<MandateAuthority['authorize']>[0]> = {},
  ) =>
    authority.authorize({
      ownerId: 'alice',
      mandateId,
      version: 1,
      permission: 'test',
      idempotencyKey: randomUUID(),
      ...over,
    });

  beforeAll(async () => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
      throw new Error('Use a disposable local database');
    admin = postgres(url!, { onnotice: () => {} });
    await admin.unsafe('create schema ' + namespace);
    client = postgres(url!, {
      connection: { search_path: namespace },
      onnotice: () => {},
      max: 12,
    });
    for (const file of ['0043_strategy_templates', '0063_strategy_mandates'])
      await client.unsafe(
        readFileSync(
          resolve(__dirname, `../../../lib/db/migrations/${file}.sql`),
          'utf8',
        ).replaceAll('--> statement-breakpoint', ''),
      );
    const db = drizzle(client, { schema });
    sandbox = await StrategySandbox.create();
    const versions = new StrategyVersionStore(
      db,
      sandbox,
      await testStrategySecrets(db),
    );
    const builtin = await versions.publishBuiltin('market-switch');
    builtinId = builtin.id;
    const privateVersion = await versions.createStrategy({
      ownerId: 'alice',
      authorKind: 'user',
      name: 'Test',
      summary: '',
      thesis: null,
      source: builtin.source,
      authoring: { model: 'fixture', attempts: 1, thesis: null },
    });
    if (!builtin.gateReport) throw new Error('Missing built-in gate report');
    privateId = (
      await versions.recordGates(privateVersion.id, builtin.gateReport)
    ).id;
    service = new MandateService(new MandateRepository(db), versions);
    authority = new MandateAuthority(new MandateJobRepository(db));
  });

  afterAll(async () => {
    sandbox?.dispose();
    await client?.end();
    await admin?.unsafe(`drop schema ${namespace} cascade`);
    await admin?.end();
  });

  beforeEach(async () => {
    await client`delete from strategy_mandates`;
  });

  it('runs nothing before approval, then research jobs only, bound to the owner', async () => {
    const m = await service.create('alice', { name: 'Switch', ...terms() });
    expect(m).toMatchObject({ status: 'pending', activeVersion: null });
    expect(m.versions[0]).toMatchObject({
      mode: 'research',
      permissions: ['test', 'compare'],
      assets: ['QQQ'],
      params: { average_days: 200 },
      dailyInferenceUsd: '1',
    });
    expect(await reason(job(m.id))).toBe('pending');

    await expect(service.approve('bob', m.id, 1)).rejects.toThrow(
      MandateNotFoundError,
    );
    const active = await service.approve('alice', m.id, 1);
    expect(active).toMatchObject({ status: 'active', activeVersion: 1 });

    const ran = await job(m.id);
    expect(ran).toMatchObject({
      status: 'running',
      mandateVersion: 1,
      rules: {
        strategyVersionId: builtinId,
        assets: ['QQQ'],
        params: { average_days: 200 },
      },
    });
    expect(await reason(job(m.id, { permission: 'start' }))).toBe('permission');
    expect(await reason(job(m.id, { ownerId: 'bob' }))).toBe('not_found');
    await expect(authority.checkpoint('bob', ran.id)).rejects.toThrow(
      MandateNotFoundError,
    );
  });

  it('keeps yesterday’s unfinished reservations and charges them on the day of completion', async () => {
    const id = await approved();
    const claim = await job(id, { estimateMicros: 900000n });
    await client`update strategy_mandate_jobs set started_at=now()-interval '1 day' where id=${claim.id}`;
    const attempt = () =>
      reason(job(id, { permission: 'compare', estimateMicros: 200000n }));
    expect(await attempt()).toBe('inference_budget');
    await authority.finish({
      ownerId: 'alice',
      jobId: claim.id,
      outcome: 'done',
      costMicros: 900000n,
    });
    expect(await attempt()).toBe('inference_budget');
  });

  it('stops a job before execution if its previously public rules become private', async () => {
    await client`update strategies set visibility='public' where owner_id='alice'`;
    const proposal = await service.create('bob', {
      name: 'Shared',
      ...terms({ strategyVersionId: privateId }),
    });
    await client`update strategies set visibility='private' where owner_id='alice'`;
    await expect(service.approve('bob', proposal.id, 1)).rejects.toThrow(
      'no longer available',
    );
    await client`update strategies set visibility='public' where owner_id='alice'`;
    await service.approve('bob', proposal.id, 1);
    const claim = await job(proposal.id, { ownerId: 'bob' });
    await client`update strategies set visibility='private' where owner_id='alice'`;
    expect(await reason(authority.checkpoint('bob', claim.id))).toBe(
      'stale_version',
    );
    expect(
      await reason(job(proposal.id, { ownerId: 'bob', permission: 'compare' })),
    ).toBe('stale_version');
  });

  it('refuses rules the owner may not use, params outside the schema and a live request at the database', async () => {
    await expect(
      service.create('bob', {
        name: 'X',
        ...terms({ strategyVersionId: privateId }),
      }),
    ).rejects.toThrow(MandateStrategyError);
    await expect(
      service.create('alice', {
        name: 'X',
        ...terms({ params: { average_days: 5 } }),
      }),
    ).rejects.toThrow(/average_days must be between 20 and/);
    const m = await service.create('alice', { name: 'X', ...terms() });
    // Even written straight to the table, a live mode or permission is refused.
    for (const [mode, perms] of [
      ['live', ['test']],
      ['paper', ['test', 'live']],
      ['research', ['start']],
    ])
      await expect(
        client`insert into strategy_mandate_versions (mandate_id, version, mode, permissions, strategy_version_id, assets, params, daily_inference_micros, daily_loss_micros, cadence_seconds, max_concurrent, expires_at, proposal_expires_at)
          values (${m.id}, 9, ${mode}, ${perms}, ${builtinId}, '[]', '{}', 0, 0, 60, 1, now() + interval '1 day', now() + interval '1 day')`,
      ).rejects.toThrow(/check constraint/);
  });

  it('lets exactly one of two racing jobs take the final slot', async () => {
    const id = await approved();
    await job(id, { permission: 'compare' });
    for (let round = 0; round < 3; round++) {
      await client`update strategy_mandate_jobs set started_at = started_at - interval '2 minutes'`;
      const results = await Promise.all([reason(job(id)), reason(job(id))]);
      expect(results.sort()).toEqual(['allowed', 'concurrency']);
      await client`update strategy_mandate_jobs set status = 'done', finished_at = now() where permission = 'test' and status = 'running'`;
    }
  });

  it('lets exactly one of two racing jobs spend the last of the inference budget, and a redelivered key never runs twice', async () => {
    const id = await approved({ maxConcurrent: 5 });
    const results = await Promise.all([
      reason(job(id, { permission: 'test', estimateMicros: 600_000n })),
      reason(job(id, { permission: 'compare', estimateMicros: 600_000n })),
    ]);
    expect(results.sort()).toEqual(['allowed', 'inference_budget']);

    const key = randomUUID();
    await client`update strategy_mandate_jobs set started_at = started_at - interval '2 minutes'`;
    const again = await Promise.all([
      reason(job(id, { idempotencyKey: key, permission: 'test' })),
      reason(job(id, { idempotencyKey: key, permission: 'test' })),
    ]);
    expect(again.sort()).toEqual(['allowed', 'duplicate']);
  });

  it('stops jobs prepared under a replaced version, and refuses stale revisions', async () => {
    const id = await approved();
    const running = await job(id);
    await service.revise('alice', id, { ...terms(), baseVersion: 1 });
    await service.revise('alice', id, {
      ...terms({ maxConcurrent: 3 }),
      baseVersion: 2,
    });
    // A proposal changes nothing until it is approved.
    expect((await authority.checkpoint('alice', running.id)).status).toBe(
      'running',
    );
    await expect(
      service.revise('alice', id, { ...terms(), baseVersion: 2 }),
    ).rejects.toThrow(MandateConflictError);
    await expect(service.approve('alice', id, 2)).rejects.toThrow(
      /not awaiting approval/,
    );
    const view = await service.approve('alice', id, 3);
    expect(view.versions.map((v) => [v.version, v.status])).toEqual([
      [3, 'approved'],
      [2, 'discarded'],
      [1, 'superseded'],
    ]);

    expect(await reason(authority.checkpoint('alice', running.id))).toBe(
      'stale_version',
    );
    expect(await reason(job(id, { version: 1 }))).toBe('stale_version');
    const usage = await service.usage('alice', id);
    expect(usage.jobs[0]).toMatchObject({
      status: 'failed',
      failure: 'stale_version',
    });
    expect(await reason(job(id, { version: 3, permission: 'compare' }))).toBe(
      'allowed',
    );
  });

  it('revocation wins over a racing job: it is refused or failed before it acts', async () => {
    const id = await approved();
    const before = await job(id);
    const [revoked, raced] = await Promise.all([
      service.revoke('alice', id),
      job(id, { permission: 'compare' }).then(
        (j) => j,
        (e: unknown) => e,
      ),
    ]);
    expect(revoked.status).toBe('revoked');
    for (const j of [before, raced])
      if (!(j instanceof MandateDeniedError)) {
        // Authorized just before the revocation committed: stopped at its checkpoint.
        expect(
          await reason(authority.checkpoint('alice', (j as { id: string }).id)),
        ).toBe('revoked');
      } else expect(j.reason).toBe('revoked');
    expect(await reason(job(id))).toBe('revoked');
    expect((await service.usage('alice', id)).running).toBe(0);
  });

  it('refuses an expired mandate and frees slots whose lease lapsed', async () => {
    const id = await approved({ maxConcurrent: 1 });
    const lapsed = await job(id, { estimateMicros: 250_000n });
    await client`update strategy_mandate_jobs set lease_until = now() - interval '1 second', started_at = started_at - interval '2 minutes'`;
    // The lapsed job no longer holds the only slot, and keeps its reservation as its charge.
    expect(await reason(job(id))).toBe('allowed');
    expect(await reason(authority.checkpoint('alice', lapsed.id))).toBe(
      'lease_lost',
    );
    const usage = await service.usage('alice', id);
    expect(usage.inferenceUsd).toBe('0.25');
    expect(usage.jobs.map((j) => j.status).sort()).toEqual([
      'abandoned',
      'running',
    ]);

    await client`update strategy_mandate_jobs set lease_until = now() - interval '1 second'`;
    await client.begin(async (tx) => {
      await tx`select id from strategy_mandates where id = ${id} for update`;
      expect(await authority.abandonLapsedJobs()).toBe(0);
    });
    expect(await authority.abandonLapsedJobs()).toBe(1);

    await client`update strategy_mandate_versions set created_at = now() - interval '2 days', expires_at = now() - interval '1 second'`;
    expect(await reason(job(id, { permission: 'compare' }))).toBe('expired');
    expect((await service.get('alice', id)).expired).toBe(true);
  });

  it('settles a lost lease once without reopening it or losing the daily loss cap', async () => {
    const id = await approved({
      mode: 'paper',
      permissions: ['test', 'start'],
    });
    const claim = await job(id, { estimateMicros: 200000n });
    await client`update strategy_mandate_jobs set lease_until=now()-interval '1 minute' where id=${claim.id}`;
    expect(await reason(authority.checkpoint('alice', claim.id))).toBe(
      'lease_lost',
    );
    const settle = (costMicros = 100000n) =>
      authority.finish({
        ownerId: 'alice',
        jobId: claim.id,
        outcome: 'failed',
        costMicros,
        lossMicros: 5000000n,
      });
    const results = await Promise.all([settle(), settle()]);
    expect(results.map((r) => r.status)).toEqual(['abandoned', 'abandoned']);
    await expect(settle(0n)).rejects.toThrow(MandateConflictError);
    expect(await service.usage('alice', id)).toMatchObject({
      running: 0,
      inferenceUsd: '0.1',
      lossUsd: '5',
    });
    expect(await reason(job(id, { permission: 'start' }))).toBe('loss_budget');
  });

  it('counts older running reservations and finished charges beyond the history limit', async () => {
    const id = await approved();
    const claim = await job(id, { estimateMicros: 100000n });
    await client`update strategy_mandate_jobs set started_at=now()-interval '1 hour' where id=${claim.id}`;
    await client`insert into strategy_mandate_jobs(mandate_id,mandate_version,owner_id,permission,idempotency_key,status,reserved_micros,cost_micros,loss_micros,lease_until,finished_at)
select ${id},1,'alice','test',i::text,'done',5000,1000,2000,now(),now() from generate_series(1,501) i`;
    const usage = await service.usage('alice', id);
    expect(usage.jobs).toHaveLength(500);
    expect(usage).toMatchObject({
      running: 1,
      inferenceUsd: '0.601',
      lossUsd: '1.002',
    });
  });

  it('records the actual cost and loss, and the loss cap stops new paper starts only', async () => {
    const id = await approved({
      mode: 'paper',
      permissions: ['test', 'start'],
      dailyLossUsd: '2.5',
      maxConcurrent: 3,
    });
    const started = await job(id, {
      permission: 'start',
      estimateMicros: 900_000n,
    });
    await authority.finish({
      ownerId: 'alice',
      jobId: started.id,
      outcome: 'done',
      costMicros: 120_000n,
      lossMicros: 2_500_000n,
    });
    await expect(
      authority.finish({
        ownerId: 'alice',
        jobId: started.id,
        outcome: 'done',
        costMicros: 0n,
      }),
    ).rejects.toThrow(MandateConflictError);
    const usage = await service.usage('alice', id);
    expect(usage).toMatchObject({
      inferenceUsd: '0.12',
      lossUsd: '2.5',
      running: 0,
    });

    await client`update strategy_mandate_jobs set started_at = started_at - interval '2 minutes'`;
    expect(await reason(job(id, { permission: 'start' }))).toBe('loss_budget');
    expect(
      await reason(job(id, { permission: 'test', estimateMicros: 880_000n })),
    ).toBe('allowed');
  });
});
