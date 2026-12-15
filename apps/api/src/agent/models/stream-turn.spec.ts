import type { ChatModel, ModelResponse } from '../../agent-loop/types';
import { streamTurn, type TurnEvent } from './stream-turn';

const done = (content: string): ModelResponse => ({
  message: { role: 'assistant', content },
  finishReason: 'stop',
  usage: {
    inputTokens: 1,
    outputTokens: 1,
    cachedInputTokens: 0,
    reasoningTokens: 0,
    costUsd: 0,
  },
  servedModel: 'm',
  requestId: null,
  retries: 0,
  ms: 1,
});

function fakeModel(turn: ChatModel['turn']): ChatModel {
  return { id: 'test/m', model: 'm', parallelToolCalls: true, turn };
}

async function drain(model: ChatModel) {
  const events: TurnEvent[] = [];
  const turn = streamTurn(model, { system: '', messages: [], tools: [] });
  for (;;) {
    const next = await turn.next();
    if (next.done) return { events, response: next.value };
    events.push(next.value);
  }
}

describe('streamTurn', () => {
  it('yields text as it arrives, then returns the response', async () => {
    const model = fakeModel(async (request) => {
      request.onText?.('Hel');
      await new Promise((resolve) => setTimeout(resolve, 5));
      request.onText?.('lo');
      request.onRetry?.(1, 0, 'cut off');
      return done('Hello');
    });
    const { events, response } = await drain(model);
    expect(events).toEqual([
      { type: 'text', delta: 'Hel' },
      { type: 'text', delta: 'lo' },
      { type: 'retry' },
    ]);
    expect(response.message.content).toBe('Hello');
  });

  it('throws the model error after the text that came before it', async () => {
    const model = fakeModel((request) => {
      request.onText?.('partial');
      return Promise.reject(new Error('gateway down'));
    });
    const turn = streamTurn(model, { system: '', messages: [], tools: [] });
    await expect(turn.next()).resolves.toEqual({
      done: false,
      value: { type: 'text', delta: 'partial' },
    });
    await expect(turn.next()).rejects.toThrow('gateway down');
  });
});
