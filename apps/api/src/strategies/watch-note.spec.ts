import type { ChatModel, ModelRequest } from '../agent-loop/types';
import { defaultLimits } from './limits';
import { loosensLoss, writeWatchNote } from './watch-note';
import type { Finding } from './watch';

const finding: Finding = {
  kind: 'idle_cash',
  facts: {
    tradingDays: 18,
    check: 'NVDA above its 80-day average',
    value: 170.5,
    threshold: 176.9,
  },
  note: 'In cash for 18 trading days: NVDA above its 80-day average (170.5 vs 176.9) is not met. It buys once it is.',
};
const run = {
  id: 'run-1',
  name: 'NVDA above its average',
  summary: 'Holds NVDA while it closes above its average.',
  assets: ['NVDA'],
  params: { days: 80 },
  paramsSchema: {
    days: {
      type: 'integer' as const,
      label: 'Average length in trading days',
      min: 20,
      max: 250,
      default: 50,
    },
  },
  limits: defaultLimits(['NVDA']),
};

function model(answers: Record<string, unknown>[]) {
  const requests: ModelRequest[] = [];
  const m: ChatModel = {
    id: 'fake/m',
    model: 'm',
    parallelToolCalls: false,
    turn(request) {
      requests.push(request);
      const answer = answers[Math.min(requests.length - 1, answers.length - 1)];
      return Promise.resolve({
        message: {
          role: 'assistant',
          content: '',
          toolCalls: [
            { id: 'c', name: 'review_run', arguments: JSON.stringify(answer) },
          ],
        },
        finishReason: 'tool_calls',
        usage: {
          inputTokens: 1,
          outputTokens: 1,
          cachedInputTokens: 0,
          reasoningTokens: 0,
          costUsd: 0,
        },
        servedModel: 'm',
        requestId: null,
      } as Awaited<ReturnType<ChatModel['turn']>>);
    },
  };
  return { m, requests };
}
const none = { params: null, limits: null, reason: null };

describe('writeWatchNote', () => {
  it('sends only the finding and relevant controls without private run identifiers or descriptions', async () => {
    const { m, requests } = model([{ ...none, note: finding.note }]);
    await writeWatchNote(
      finding,
      {
        ...run,
        id: 'private-id',
        name: 'private-name',
        summary: 'private-thesis',
      },
      [],
      m,
    );
    expect(JSON.stringify(requests)).not.toContain('private-');
    expect(requests[0].messages[0].content).toContain('idle_cash');
  });

  it('uses the template without a model', async () => {
    const out = await writeWatchNote(finding, run, [], null);
    expect(out).toMatchObject({
      text: finding.note,
      model: 'template',
      proposal: null,
    });
  });

  it('keeps a note that uses only numbers from the facts, with a valid change', async () => {
    const { m } = model([
      {
        note: 'It has waited in cash for 18 trading days. A shorter average would react sooner.',
        params: [{ name: 'days', value: 50 }],
        limits: null,
        reason: 'React sooner.',
      },
    ]);
    const out = await writeWatchNote(finding, run, [], m);
    expect(out.model).toBe('fake/m');
    expect(out.proposal?.params).toEqual([
      {
        name: 'days',
        label: 'Average length in trading days',
        from: 80,
        to: 50,
      },
    ]);
  });

  it('asks again when the note invents a number, then falls back to the template', async () => {
    const { m, requests } = model([
      { note: 'It would have made 12% more.', ...none },
    ]);
    const out = await writeWatchNote(finding, run, [], m);
    expect(requests).toHaveLength(2);
    expect(out.model).toBe('template');
    expect(out.fallback).toMatch(/not in the facts: 12/);
  });

  it('refuses a setting outside its bounds', async () => {
    const { m } = model([
      {
        note: 'Try a longer average.',
        params: [{ name: 'days', value: 400 }],
        limits: null,
        reason: 'x',
      },
    ]);
    const out = await writeWatchNote(finding, run, [], m);
    expect(out.proposal).toBeNull();
    expect(out.fallback).toMatch(/cannot be applied/);
  });
});

describe('loosensLoss', () => {
  const p = (limits: Partial<typeof run.limits>) => ({
    runId: 'r',
    name: 'n',
    params: [],
    nextParams: null,
    limits: { from: [], to: [] },
    reason: '',
    nextLimits: { ...run.limits, ...limits },
  });
  it('catches a higher drawdown limit and a removed one-day limit', () => {
    expect(
      loosensLoss(p({ maxDrawdownPct: run.limits.maxDrawdownPct + 5 }), run),
    ).toBe(true);
    expect(
      loosensLoss(p({ maxDailyLossPct: null }), {
        ...run,
        limits: { ...run.limits, maxDailyLossPct: 5 },
      }),
    ).toBe(true);
    expect(
      loosensLoss(p({ maxDrawdownPct: run.limits.maxDrawdownPct - 5 }), run),
    ).toBe(false);
  });
});
