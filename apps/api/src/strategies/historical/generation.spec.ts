import { saveDesignRound } from './design-output';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelError } from '../../agent-loop/errors';
import { emptyUsage } from '../../agent-loop/types';
import {
  BLIND_MODELS,
  BLIND_PROTOCOL,
  GenerationSetupError,
  designBatchSchema,
  requestDesign,
  type DesignAnswer,
} from './generation';

const code = '```js\n// name\n// idea\nfunction evaluate(ctx,p,state){}\n```';
const answer = (over: Partial<DesignAnswer> = {}): DesignAnswer => ({
  content: code,
  finishReason: 'stop',
  toolCalls: 0,
  servedModel: 'gpt-5.5',
  usage: emptyUsage(),
  ...over,
});

/** Plays one scripted outcome per call and counts the calls. */
function scripted(steps: (DesignAnswer | Error)[]) {
  let calls = 0;
  let clock = 0;
  const waits: number[] = [];
  const run = () =>
    requestDesign(
      'gpt-5.5',
      () => {
        const step = steps[calls++];
        clock += 1000;
        return step instanceof Error
          ? Promise.reject(step)
          : Promise.resolve(step);
      },
      {
        sleep: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
        now: () => clock,
      },
    );
  return { run, calls: () => calls, waits };
}

const down = () => new ModelError('unavailable', '503', { status: 503 });

it('retries a provider error twice for any model, then records it with its reason', async () => {
  const recovered = scripted([down(), answer()]);
  expect(await recovered.run()).toMatchObject({ ok: true, retries: 1 });

  const dead = scripted([down(), down(), down(), answer()]);
  expect(await dead.run()).toMatchObject({
    ok: false,
    reason: 'provider_error',
    detail: 'unavailable:503',
    retries: BLIND_PROTOCOL.providerRetries,
  });
  expect(dead.calls()).toBe(3);
  expect(dead.waits).toHaveLength(2);
});

it('never asks again after the model itself failed', async () => {
  const cases: [DesignAnswer | Error, string][] = [
    [new ModelError('timeout', 'slow'), 'timeout'],
    [answer({ finishReason: 'length' }), 'truncated'],
    [answer({ servedModel: 'gpt-5-mini' }), 'unverified_model'],
    [new ModelError('model_mismatch', 'other'), 'unverified_model'],
    [answer({ content: 'I would rather not write code.' }), 'no_code'],
  ];
  for (const [step, reason] of cases) {
    const once = scripted([step, answer()]);
    expect(await once.run()).toMatchObject({ ok: false, reason, retries: 0 });
    expect(once.calls()).toBe(1);
  }
});

it('stops the round on a setup fault instead of blaming the model', async () => {
  const refused = scripted([new ModelError('auth', '401', { status: 401 })]);
  await expect(refused.run()).rejects.toBeInstanceOf(GenerationSetupError);
});

describe('batch files', () => {
  const attempt = { retries: 0, ms: 1200, cost: 0.01 };
  const usage = { inputTokens: 300, outputTokens: 900, reasoningTokens: 0 };
  const [failed, ...accepted] = BLIND_MODELS;
  const batch = {
    version: 2,
    protocol: { ...BLIND_PROTOCOL },
    system: 'system',
    brief: 'brief',
    startedAt: '2026-12-13T10:00:00.000Z',
    createdAt: '2026-12-13T10:03:00.000Z',
    entries: accepted.map((id) => ({
      ...attempt,
      id,
      served: id,
      source: 'function evaluate(){}',
      responseHash: 'abc',
      usage,
    })),
    failures: [
      { ...attempt, id: failed, cost: null, reason: 'timeout', detail: 'x' },
    ],
  };

  it('reads a round whose failure carries a reason and rejects one that does not', () => {
    expect(designBatchSchema.parse(batch).failures[0].reason).toBe('timeout');
    // The first cohort recorded a failure as a bare model id.
    expect(
      designBatchSchema.safeParse({ ...batch, failures: [failed] }).success,
    ).toBe(false);
    expect(
      designBatchSchema.safeParse({
        ...batch,
        failures: [{ ...batch.failures[0], reason: 'bad_luck' }],
      }).success,
    ).toBe(false);
  });

  it('rejects a round that leaves a model out or ran under other limits', () => {
    expect(
      designBatchSchema.safeParse({ ...batch, failures: [] }).success,
    ).toBe(false);
    expect(
      designBatchSchema.safeParse({
        ...batch,
        protocol: { ...BLIND_PROTOCOL, maxOutputTokens: 6000 },
      }).success,
    ).toBe(false);
  });
});

it('reserves both output paths before spending and preserves aborted evidence on retry', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oren-design-'));
  const path = join(dir, 'batch.json');
  let paid = 0;
  const generate = () => Promise.resolve({ body: { round: ++paid } });
  try {
    await saveDesignRound(path, async () => {
      await expect(saveDesignRound(path, generate)).rejects.toMatchObject({
        code: 'EEXIST',
      });
      return generate();
    });
    await expect(saveDesignRound(path, generate)).rejects.toMatchObject({
      code: 'EEXIST',
    });
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ round: 1 });
    const next = join(dir, 'next.json');
    await expect(
      saveDesignRound(next, () =>
        Promise.resolve({
          body: { round: ++paid },
          failure: new Error('stopped'),
        }),
      ),
    ).rejects.toThrow('stopped');
    await expect(saveDesignRound(next, generate)).rejects.toMatchObject({
      code: 'EEXIST',
    });
    expect(existsSync(next)).toBe(false);
    expect(JSON.parse(readFileSync(next + '.aborted.json', 'utf8'))).toEqual({
      round: 2,
    });
    expect(paid).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
