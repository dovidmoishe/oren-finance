import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { cencori } from './cencori';
import { ModelError, ToolFatalError } from './errors';
import { RequestLimiter } from './limiter';
import { query, runAgent } from './loop';
import { openAICompatibleModel, sameModel } from './openai-compatible';
import { recordedRun, type RunSink } from './recorder';
import { subagentTool } from './subagent';
import { defineTool, toolSpec } from './tools';
import type {
  AgentEvent,
  AgentMessage,
  ChatModel,
  ModelRequest,
  ModelResponse,
  ToolCall,
  TurnRecord,
} from './types';

// ---------------------------------------------------------------- fake gateway

type Handler = (
  body: Record<string, unknown>,
  req: IncomingMessage,
) => {
  status?: number;
  headers?: Record<string, string>;
  json?: unknown;
  sse?: unknown[];
};

async function gateway(handler: Handler) {
  const seen: {
    body: Record<string, unknown>;
    headers: IncomingMessage['headers'];
  }[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      const body = JSON.parse(raw) as Record<string, unknown>;
      seen.push({ body, headers: req.headers });
      const r = handler(body, req);
      if (r.sse) {
        res.writeHead(r.status ?? 200, {
          'content-type': 'text/event-stream',
          ...r.headers,
        });
        // Split frames mid-line to exercise the parser.
        const text = r.sse
          .map(
            (c) => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`,
          )
          .join('');
        const mid = Math.floor(text.length / 2);
        res.write(text.slice(0, mid));
        setTimeout(() => res.end(text.slice(mid)), 5);
        return;
      }
      res.writeHead(r.status ?? 200, {
        'content-type': 'application/json',
        ...r.headers,
      });
      res.end(JSON.stringify(r.json ?? {}));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  return {
    url,
    seen,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const chunk = (
  delta: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) => ({
  id: 'req_1',
  model: 'gpt-5.5-2026-04-23',
  choices: [{ index: 0, delta, finish_reason: null }],
  ...extra,
});

const baseRequest = (over: Partial<ModelRequest> = {}): ModelRequest => ({
  system: 'sys',
  messages: [{ role: 'user', content: 'hi' }],
  tools: [],
  ...over,
});

describe('OpenAI-compatible adapter', () => {
  it('streams text, assembles split tool calls and reads usage from the last chunk', async () => {
    const gw = await gateway(() => ({
      sse: [
        chunk({ role: 'assistant', content: 'Look' }),
        chunk({ content: 'ing up.' }),
        chunk({
          tool_calls: [
            {
              index: 0,
              id: 'c1',
              type: 'function',
              function: { name: 'quote', arguments: '{"tic' },
            },
          ],
        }),
        chunk({
          tool_calls: [
            {
              index: 1,
              id: 'c2',
              type: 'function',
              function: { name: 'quote', arguments: '' },
              extra_content: { google: { thought_signature: 'sig' } },
            },
          ],
        }),
        chunk({
          tool_calls: [{ index: 0, function: { arguments: 'ker":"QQQ"}' } }],
        }),
        chunk({
          tool_calls: [
            { index: 1, function: { arguments: '{"ticker":"SPY"}' } },
          ],
        }),
        {
          id: 'req_1',
          model: 'gpt-5.5-2026-04-23',
          choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
        },
        {
          id: 'req_1',
          model: 'gpt-5.5-2026-04-23',
          choices: [],
          usage: {
            prompt_tokens: 100,
            completion_tokens: 20,
            prompt_tokens_details: { cached_tokens: 40 },
            completion_tokens_details: { reasoning_tokens: 5 },
          },
        },
        '[DONE]',
      ],
    }));
    const model = openAICompatibleModel({
      model: 'gpt-5.5',
      baseURL: gw.url,
      apiKey: 'k',
      prices: { inputPerMTok: 1, outputPerMTok: 10, cachedInputPerMTok: 0.1 },
    });
    const texts: string[] = [];
    const r = await model.turn(baseRequest({ onText: (d) => texts.push(d) }));
    await gw.close();
    expect(texts.join('')).toBe('Looking up.');
    expect(r.finishReason).toBe('tool_calls');
    expect(r.message.toolCalls).toEqual([
      { id: 'c1', name: 'quote', arguments: '{"ticker":"QQQ"}' },
      {
        id: 'c2',
        name: 'quote',
        arguments: '{"ticker":"SPY"}',
        extra: { extra_content: { google: { thought_signature: 'sig' } } },
      },
    ]);
    expect(r.usage).toEqual({
      inputTokens: 100,
      outputTokens: 20,
      cachedInputTokens: 40,
      reasoningTokens: 5,
      costUsd: (60 * 1 + 40 * 0.1 + 20 * 10) / 1e6,
    });
    expect(r.servedModel).toBe('gpt-5.5-2026-04-23');
    expect(gw.seen[0].body).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  it('sends Cencori extras, echoes provider fields on tool calls and maps tool results', async () => {
    const gw = await gateway(() => ({
      json: {
        id: 'r',
        model: 'claude-opus-5-5',
        choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 3, completion_tokens: 1 },
        cost_usd: 0.0021,
      },
    }));
    const model = cencori({
      apiKey: 'csk_test',
      baseURL: gw.url,
      stream: false,
      tags: ['test'],
    })('claude-opus-5-5');
    const call: ToolCall = {
      id: 'c1',
      name: 'quote',
      arguments: '{"ticker":"QQQ"}',
      extra: { extra_content: { google: { thought_signature: 'sig' } } },
    };
    const r = await model.turn(
      baseRequest({
        messages: [
          { role: 'user', content: 'hi' },
          { role: 'assistant', content: '', toolCalls: [call] },
          { role: 'tool', toolCallId: 'c1', name: 'quote', content: '612.40' },
        ],
        tools: [
          toolSpec(
            defineTool({
              name: 'quote',
              description: 'Price',
              input: z.object({ ticker: z.string() }),
              run: () => '',
            }),
          ),
        ],
        toolChoice: 'required',
        parallelToolCalls: false,
        maxCostUsd: 0.5,
        traceId: 'run-1',
        endUserId: 'u-1',
        reasoningEffort: 'low',
      }),
    );
    await gw.close();
    expect(r.usage.costUsd).toBe(0.0021);
    expect(model.id).toBe('cencori/claude-opus-5-5');
    const { body, headers } = gw.seen[0];
    expect(headers.authorization).toBe('Bearer csk_test');
    expect(headers['x-cencori-trace-id']).toBe('run-1');
    expect(headers['x-cencori-user-id']).toBe('u-1');
    expect(headers['x-cencori-tags']).toBe('test');
    expect(headers['x-skip-cache']).toBe('true');
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      max_cost_usd: 0.5,
      timeout_ms: 180000,
      tool_choice: 'required',
      parallel_tool_calls: false,
      reasoning_effort: 'low',
      user: 'u-1',
    });
    expect(body.stream).toBeUndefined();
    expect(body.messages).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            extra_content: { google: { thought_signature: 'sig' } },
            id: 'c1',
            type: 'function',
            function: { name: 'quote', arguments: '{"ticker":"QQQ"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'c1', content: '612.40' },
    ]);
    expect((body.tools as unknown[])[0]).toEqual({
      type: 'function',
      function: {
        name: 'quote',
        description: 'Price',
        parameters: {
          type: 'object',
          properties: { ticker: { type: 'string' } },
          required: ['ticker'],
        },
      },
    });
  });

  it('waits out a 429 as the gateway asks, and pauses the shared limiter', async () => {
    let calls = 0;
    const gw = await gateway(() =>
      ++calls === 1
        ? {
            status: 429,
            json: {
              error: { message: 'Too many requests', code: 'rate_limited' },
              retry_after_ms: 50,
            },
          }
        : {
            json: {
              model: 'gpt-5.5',
              choices: [{ message: { content: 'ok' } }],
            },
          },
    );
    const limiter = new RequestLimiter(10, 1000);
    const pause = jest.spyOn(limiter, 'pause');
    const model = openAICompatibleModel({
      model: 'gpt-5.5',
      baseURL: gw.url,
      apiKey: 'k',
      stream: false,
      limiter,
    });
    const retries: [number, number][] = [];
    const r = await model.turn(
      baseRequest({ onRetry: (a, w) => retries.push([a, w]) }),
    );
    await gw.close();
    expect(r.retries).toBe(1);
    expect(retries).toEqual([[1, 50]]);
    expect(pause).toHaveBeenCalledWith(50);
  });

  it('does not retry a request over its cost cap, a blocked request or a fallback model', async () => {
    const replies = [
      {
        status: 402,
        json: {
          error: {
            code: 'budget_exceeded',
            message: 'Request would exceed max_cost_usd',
          },
        },
      },
      {
        status: 403,
        json: {
          error: { code: 'security_violation', message: 'PII detected' },
        },
      },
      {
        json: {
          model: 'gemini-3.1-pro-preview',
          choices: [{ message: { content: 'hi' } }],
        },
      },
    ];
    let i = 0;
    const gw = await gateway(() => replies[i++]);
    const model = openAICompatibleModel({
      model: 'gpt-5.5',
      baseURL: gw.url,
      apiKey: 'k',
      stream: false,
    });
    const kinds: string[] = [];
    for (let n = 0; n < 3; n++)
      await model
        .turn(baseRequest())
        .catch((e: ModelError) => kinds.push(e.kind));
    await gw.close();
    expect(kinds).toEqual(['budget_exceeded', 'blocked', 'model_mismatch']);
    expect(i).toBe(3);
  });

  it('keeps provider error text, which can echo secrets, out of the error', async () => {
    const gw = await gateway(() => ({
      status: 401,
      json: {
        error: {
          code: 'sk-live-SECRET',
          message: 'Invalid key sk-live-SECRET for https://internal.example',
        },
      },
    }));
    const model = openAICompatibleModel({
      model: 'gpt-5.5',
      baseURL: gw.url,
      apiKey: 'k',
      stream: false,
    });
    const e = (await model
      .turn(baseRequest())
      .catch((x: unknown) => x)) as ModelError;
    await gw.close();
    expect(e.kind).toBe('auth');
    expect(e.message).toBe('401: the model provider refused the credentials');
    expect(JSON.stringify(e)).not.toContain('SECRET');
  });

  it('retries a stream that breaks off before the reply finishes', async () => {
    let calls = 0;
    const gw = await gateway(() =>
      ++calls === 1
        ? { sse: [chunk({ content: 'Half a rep' })] }
        : {
            sse: [
              chunk({ content: 'Whole.' }),
              {
                model: 'gpt-5.5',
                choices: [{ delta: {}, finish_reason: 'stop' }],
              },
              '[DONE]',
            ],
          },
    );
    const waits: number[] = [];
    const model = openAICompatibleModel({
      model: 'gpt-5.5',
      baseURL: gw.url,
      apiKey: 'k',
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });
    const why: string[] = [];
    const r = await model.turn(
      baseRequest({ onRetry: (_a, _w, w) => why.push(w) }),
    );
    await gw.close();
    expect(r.message.content).toBe('Whole.');
    expect(why).toEqual(['the stream ended before the reply finished']);
    // First retry backs off about a second, with jitter.
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThanOrEqual(750);
    expect(waits[0]).toBeLessThanOrEqual(1250);
  });

  it('prices a reply from the table when the gateway reports a zero cost', async () => {
    const gw = await gateway(() => ({
      json: {
        model: 'gpt-5.5',
        choices: [{ message: { content: 'ok' } }],
        usage: { prompt_tokens: 1000, completion_tokens: 100 },
        cost_usd: 0,
      },
    }));
    const model = openAICompatibleModel({
      model: 'gpt-5.5',
      baseURL: gw.url,
      apiKey: 'k',
      stream: false,
      prices: { inputPerMTok: 5, outputPerMTok: 15 },
    });
    const r = await model.turn(baseRequest());
    await gw.close();
    expect(r.usage.costUsd).toBeCloseTo(0.0065);
  });

  it('matches served model ids with prefixes and dated suffixes only', () => {
    expect(sameModel('gpt-5.5', 'openai/gpt-5.5-2026-04-23')).toBe(true);
    expect(sameModel('claude-opus-5-5', 'claude-opus-5-5-20261001')).toBe(true);
    expect(sameModel('gpt-5', 'gpt-5-mini')).toBe(false);
    expect(sameModel('gpt-5.5', 'claude-opus-5-5')).toBe(false);
  });
});

describe('request limiter', () => {
  it('lets at most `limit` requests start in any window', async () => {
    let now = 0;
    const waits: number[] = [];
    const limiter = new RequestLimiter(
      2,
      1000,
      () => now,
      (ms) => {
        waits.push(ms);
        now += ms;
        return Promise.resolve();
      },
    );
    await limiter.acquire();
    now = 400;
    await limiter.acquire();
    expect(waits).toEqual([]);
    // The third waits until the first start leaves the window.
    await limiter.acquire();
    expect(waits).toEqual([600]);
    expect(now).toBe(1000);
  });
});

// ---------------------------------------------------------------- the loop

type Step = Partial<ModelResponse['message']> & {
  costUsd?: number | null;
  delayMs?: number;
};

function scripted(
  steps: (Step | ((req: ModelRequest) => Step))[],
  over: Partial<ChatModel> = {},
) {
  const requests: { messages: AgentMessage[]; maxCostUsd?: number }[] = [];
  const model: ChatModel = {
    id: 'test/scripted',
    model: 'scripted',
    parallelToolCalls: true,
    async turn(req) {
      requests.push({
        messages: req.messages.map((m) => ({ ...m })),
        maxCostUsd: req.maxCostUsd,
      });
      const s0 = steps[requests.length - 1];
      if (!s0) throw new Error('script ran out');
      const s = typeof s0 === 'function' ? s0(req) : s0;
      if (s.delayMs) await new Promise((r) => setTimeout(r, s.delayMs));
      if (s.content) req.onText?.(s.content);
      return {
        message: {
          role: 'assistant',
          content: s.content ?? '',
          ...(s.toolCalls ? { toolCalls: s.toolCalls } : {}),
        },
        finishReason: s.toolCalls ? 'tool_calls' : 'stop',
        usage: {
          inputTokens: 100,
          outputTokens: 10,
          cachedInputTokens: 0,
          reasoningTokens: 0,
          costUsd: s.costUsd === undefined ? 0.01 : s.costUsd,
        },
        servedModel: 'scripted',
        requestId: null,
        retries: 0,
        ms: 1,
      };
    },
    ...over,
  };
  return { model, requests };
}

const call = (id: string, name: string, args: unknown): ToolCall => ({
  id,
  name,
  arguments: typeof args === 'string' ? args : JSON.stringify(args),
});

const lastTool = (msgs: AgentMessage[]) =>
  msgs.filter((m) => m.role === 'tool');

describe('agent loop', () => {
  const quote = defineTool({
    name: 'quote',
    description: 'Latest close for a ticker.',
    readOnly: true,
    input: z.object({ ticker: z.string().regex(/^[A-Z]{1,5}$/) }),
    run: ({ ticker }) => `${ticker} 612.40`,
  });

  it('runs tools, feeds results back and ends on a plain answer', async () => {
    const { model, requests } = scripted([
      {
        content: 'Checking.',
        toolCalls: [call('c1', 'quote', { ticker: 'QQQ' })],
      },
      { content: 'QQQ closed at 612.40.' },
    ]);
    const events: AgentEvent['type'][] = [];
    const r = await runAgent({
      model,
      system: 's',
      prompt: 'QQQ?',
      tools: [quote],
      onEvent: (e) => events.push(e.type),
    });
    expect(r).toMatchObject({
      ok: true,
      stopReason: 'end_turn',
      text: 'QQQ closed at 612.40.',
      toolCalls: 1,
    });
    expect(r.usage).toMatchObject({ inputTokens: 200, outputTokens: 20 });
    expect(r.usage.costUsd).toBeCloseTo(0.02);
    expect(lastTool(requests[1].messages)).toEqual([
      { role: 'tool', toolCallId: 'c1', name: 'quote', content: 'QQQ 612.40' },
    ]);
    expect(events).toEqual([
      'start',
      'text',
      'assistant',
      'tool_start',
      'tool_end',
      'turn',
      'text',
      'assistant',
      'turn',
      'done',
    ]);
    expect(r.turns.map((t) => t.tools.map((x) => x.name))).toEqual([
      ['quote'],
      [],
    ]);
  });

  it('sends bad JSON, invalid input and unknown tools back to the model instead of running them', async () => {
    const ran = jest.fn(() => 'x');
    const tool = defineTool({
      name: 'quote',
      description: 'q',
      input: z.object({ ticker: z.string().regex(/^[A-Z]+$/) }),
      run: ran,
    });
    const { model, requests } = scripted([
      {
        toolCalls: [
          call('a', 'quote', '{"ticker": '),
          call('b', 'quote', { ticker: 'qqq' }),
          call('c', 'buy', {}),
        ],
      },
      { content: 'Sorry.' },
    ]);
    const r = await runAgent({
      model,
      system: 's',
      prompt: 'p',
      tools: [tool],
    });
    expect(ran).not.toHaveBeenCalled();
    const results = lastTool(requests[1].messages).map(
      (m) => m.role === 'tool' && m.content,
    );
    expect(results[0]).toMatch(/not valid JSON/);
    expect(results[1]).toMatch(/invalid input for quote:\n- ticker:/);
    expect(results[2]).toMatch(/no tool named buy. Tools: quote/);
    expect(r.turns[0].tools.every((t) => t.isError)).toBe(true);
  });

  it('runs read-only calls together and other calls alone, in order', async () => {
    const log: string[] = [];
    const slow = (name: string, readOnly: boolean) =>
      defineTool({
        name,
        description: name,
        readOnly,
        input: z.object({ n: z.number() }),
        run: async ({ n }) => {
          log.push(`start ${name}${n}`);
          await new Promise((r) => setTimeout(r, 30));
          log.push(`end ${name}${n}`);
          return 'ok';
        },
      });
    const { model } = scripted([
      {
        toolCalls: [
          call('1', 'read', { n: 1 }),
          call('2', 'read', { n: 2 }),
          call('3', 'write', { n: 3 }),
          call('4', 'read', { n: 4 }),
        ],
      },
      { content: 'done' },
    ]);
    await runAgent({
      model,
      system: 's',
      prompt: 'p',
      tools: [slow('read', true), slow('write', false)],
    });
    expect(log).toEqual([
      'start read1',
      'start read2',
      'end read1',
      'end read2',
      'start write3',
      'end write3',
      'start read4',
      'end read4',
    ]);
  });

  it('asks the permission hook, tells the model why a call was denied, and can stop the run', async () => {
    const trade = defineTool({
      name: 'trade',
      description: 't',
      input: z.object({ usd: z.number() }),
      run: () => 'filled',
    });
    const { model, requests } = scripted([
      { toolCalls: [call('a', 'trade', { usd: 5000 })] },
      {
        toolCalls: [
          call('b', 'trade', { usd: 50 }),
          call('c', 'trade', { usd: 1e6 }),
        ],
      },
    ]);
    const r = await runAgent({
      model,
      system: 's',
      prompt: 'p',
      tools: [trade],
      canUseTool: ({ input }) => {
        const usd = (input as { usd: number }).usd;
        return usd <= 100
          ? { behavior: 'allow' }
          : {
              behavior: 'deny',
              message: `$${usd} is over the $100 limit`,
              interrupt: usd > 1e5,
            };
      },
    });
    expect(lastTool(requests[1].messages)[0]).toMatchObject({
      content: 'Not allowed: $5000 is over the $100 limit',
      isError: true,
    });
    expect(r.stopReason).toBe('interrupted');
    expect(r.turns[1].tools.map((t) => [t.denied, t.isError])).toEqual([
      [false, false],
      [true, true],
    ]);
    // Every call has a result, so the transcript can be continued.
    expect(lastTool(r.messages)).toHaveLength(3);
  });

  it('ends on a finish tool with its output, nudging a model that answers in text first', async () => {
    const submit = defineTool({
      name: 'submit',
      description: 's',
      input: z.object({ answer: z.number() }),
      run: ({ answer }) => ({
        content: 'Submitted.',
        stop: true,
        output: { answer },
      }),
    });
    const { model, requests } = scripted([
      { content: 'It is 42.' },
      { toolCalls: [call('a', 'submit', { answer: 42 })] },
    ]);
    const r = await runAgent({
      model,
      system: 's',
      prompt: 'p',
      tools: [submit],
      finishTools: ['submit'],
    });
    expect(r).toMatchObject({
      ok: true,
      stopReason: 'output',
      output: { answer: 42 },
    });
    expect(requests[1].messages.at(-1)!.role).toBe('user');
    expect(requests[1].messages.at(-1)!.content).toMatch(/call submit/);

    const never = scripted([
      { content: 'a' },
      { content: 'b' },
      { content: 'c' },
    ]);
    const r2 = await runAgent({
      model: never.model,
      system: 's',
      prompt: 'p',
      tools: [submit],
      finishTools: ['submit'],
    });
    expect(r2).toMatchObject({
      ok: false,
      stopReason: 'end_turn',
      error: 'finished without calling submit',
    });
  });

  it('stops at the turn, tool-call, cost and token limits, warning on the last turn', async () => {
    const loop = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        toolCalls: [call(`c${i}`, 'quote', { ticker: 'QQQ' })],
      }));
    const fin = defineTool({
      name: 'fin',
      description: 'f',
      input: z.object({}),
      run: () => ({ content: 'ok', stop: true }),
    });

    const a = scripted(loop(3));
    const r = await runAgent({
      model: a.model,
      system: 's',
      prompt: 'p',
      tools: [quote, fin],
      finishTools: ['fin'],
      limits: { maxTurns: 3 },
    });
    expect(r).toMatchObject({ stopReason: 'max_turns', ok: false });
    expect(a.requests[2].messages.at(-1)!.content).toMatch(/last turn/);

    const b = scripted([
      {
        toolCalls: [
          call('1', 'quote', { ticker: 'A' }),
          call('2', 'quote', { ticker: 'B' }),
          call('3', 'quote', { ticker: 'C' }),
        ],
      },
    ]);
    const r2 = await runAgent({
      model: b.model,
      system: 's',
      prompt: 'p',
      tools: [quote],
      limits: { maxToolCalls: 2 },
    });
    expect(r2.stopReason).toBe('max_tool_calls');
    expect(lastTool(r2.messages).map((m) => m.content)).toEqual(
      Array(3).fill("Not run: the run's limit of 2 tool calls was reached."),
    );

    const c = scripted(loop(5).map((s) => ({ ...s, costUsd: 0.3 })));
    const r3 = await runAgent({
      model: c.model,
      system: 's',
      prompt: 'p',
      tools: [quote],
      limits: { maxCostUsd: 1 },
    });
    expect(r3.stopReason).toBe('budget');
    expect(r3.turns).toHaveLength(4);
    // Each request is capped at what is left of the budget.
    expect(c.requests.map((q) => q.maxCostUsd?.toFixed(2))).toEqual([
      '1.00',
      '0.70',
      '0.40',
      '0.10',
    ]);

    const d = scripted(loop(5));
    const r4 = await runAgent({
      model: d.model,
      system: 's',
      prompt: 'p',
      tools: [quote],
      limits: { maxTokens: 250 },
    });
    expect(r4).toMatchObject({
      stopReason: 'budget',
      error: 'used 330 of 250 tokens',
    });
  });

  it('stops a model that repeats the same failing call', async () => {
    const steps = Array.from({ length: 5 }, (_, i) => ({
      toolCalls: [call(`c${i}`, 'quote', { ticker: 'bad' })],
    }));
    const { model } = scripted(steps);
    const r = await runAgent({
      model,
      system: 's',
      prompt: 'p',
      tools: [quote],
    });
    expect(r).toMatchObject({
      stopReason: 'stuck',
      error: 'quote failed the same way 3 times',
    });
  });

  it('times out a slow tool, stops on a fatal tool error, and honours cancellation and the deadline', async () => {
    const hang = defineTool({
      name: 'hang',
      description: 'h',
      timeoutMs: 30,
      input: z.object({}),
      run: () => new Promise<string>(() => {}),
    });
    const boom = defineTool({
      name: 'boom',
      description: 'b',
      input: z.object({}),
      run: () => {
        throw new ToolFatalError('ledger unreachable');
      },
    });

    const a = scripted([
      { toolCalls: [call('1', 'hang', {})] },
      { content: 'gave up' },
    ]);
    const r = await runAgent({
      model: a.model,
      system: 's',
      prompt: 'p',
      tools: [hang],
    });
    expect(lastTool(r.messages)[0].content).toBe(
      'Error: hang timed out after 30 ms.',
    );
    expect(r.stopReason).toBe('end_turn');

    const b = scripted([{ toolCalls: [call('1', 'boom', {})] }]);
    expect(
      await runAgent({
        model: b.model,
        system: 's',
        prompt: 'p',
        tools: [boom],
      }),
    ).toMatchObject({ stopReason: 'tool_error', error: 'ledger unreachable' });

    const controller = new AbortController();
    const wait = defineTool({
      name: 'wait',
      description: 'w',
      timeoutMs: 10_000,
      input: z.object({}),
      run: () => new Promise<string>(() => {}),
    });
    const c = scripted([{ toolCalls: [call('1', 'wait', {})] }]);
    setTimeout(() => controller.abort(), 20);
    const r3 = await runAgent({
      model: c.model,
      system: 's',
      prompt: 'p',
      tools: [wait],
      signal: controller.signal,
    });
    expect(r3.stopReason).toBe('aborted');
    expect(lastTool(r3.messages)[0].content).toMatch(/cancelled/);

    const d = scripted([{ toolCalls: [call('1', 'wait', {})] }]);
    const r4 = await runAgent({
      model: d.model,
      system: 's',
      prompt: 'p',
      tools: [wait],
      limits: { deadlineMs: 30 },
    });
    expect(r4).toMatchObject({
      stopReason: 'deadline',
      error: 'stopped at the 30 ms deadline',
    });
  });

  it('turns model failures into a stop reason', async () => {
    const model: ChatModel = {
      id: 'x',
      model: 'x',
      parallelToolCalls: true,
      turn: () =>
        Promise.reject(
          new ModelError('model_mismatch', 'asked for a but b answered'),
        ),
    };
    expect(await runAgent({ model, system: 's', prompt: 'p' })).toMatchObject({
      ok: false,
      stopReason: 'model_error',
      error: 'model_mismatch: asked for a but b answered',
    });
  });

  it('replaces old tool results once the context passes its budget', async () => {
    const big = defineTool({
      name: 'big',
      description: 'b',
      readOnly: true,
      input: z.object({ n: z.number() }),
      run: ({ n }) => `${n}:` + 'x'.repeat(4000),
    });
    const { model, requests } = scripted([
      { toolCalls: [call('1', 'big', { n: 1 })] },
      { toolCalls: [call('2', 'big', { n: 2 })] },
      { toolCalls: [call('3', 'big', { n: 3 })] },
      { content: 'done' },
    ]);
    await runAgent({
      model,
      system: 's',
      prompt: 'p',
      tools: [big],
      limits: { contextTokens: 1500 },
    });
    const sent = lastTool(requests[3].messages).map((m) =>
      m.content.slice(0, 20),
    );
    expect(sent[0]).toMatch(/^\[Removed to save sp/);
    expect(sent[2]).toMatch(/^3:x/);
  });

  it('runs a subagent as a tool and charges its usage to the parent', async () => {
    const child = scripted([
      { content: 'QQQ is above its average.', costUsd: 0.05 },
    ]);
    const research = subagentTool({
      name: 'research',
      description: 'r',
      agent: { model: child.model, system: 'child' },
    });
    const parent = scripted([
      { toolCalls: [call('1', 'research', { task: 'Check QQQ' })] },
      { content: 'done' },
    ]);
    const r = await runAgent({
      model: parent.model,
      system: 's',
      prompt: 'p',
      tools: [research],
    });
    expect(lastTool(r.messages)[0].content).toBe('QQQ is above its average.');
    expect(r.usage.costUsd).toBeCloseTo(0.07);
    expect(r.usage.inputTokens).toBe(300);
    expect(child.requests[0].messages).toEqual([
      { role: 'user', content: 'Check QQQ' },
    ]);
  });

  it('continues an earlier transcript', async () => {
    const first = await runAgent({
      model: scripted([{ content: 'Hello.' }]).model,
      system: 's',
      prompt: 'hi',
    });
    const { model, requests } = scripted([{ content: 'Again.' }]);
    await runAgent({
      model,
      system: 's',
      messages: first.messages,
      prompt: 'more',
    });
    expect(requests[0].messages.map((m) => m.content)).toEqual([
      'hi',
      'Hello.',
      'more',
    ]);
  });

  it('streams events through the query generator', async () => {
    const { model } = scripted([{ content: 'hi' }]);
    const seen: string[] = [];
    const run = query({ model, system: 's', prompt: 'p' });
    for await (const e of run)
      seen.push(e.type === 'text' ? `text:${e.delta}` : e.type);
    expect(seen).toEqual(['start', 'text:hi', 'assistant', 'turn', 'done']);
  });
});

describe('run recording', () => {
  const memorySink = (failOnTurn = false) => {
    const log: string[] = [];
    const sink: RunSink = {
      start: (id, model, meta) => (
        log.push(`start ${model} ${meta.kind}`),
        Promise.resolve()
      ),
      turn: (id, rec: TurnRecord) =>
        failOnTurn
          ? Promise.reject(new Error('db down'))
          : (log.push(`turn ${rec.turn}`), Promise.resolve()),
      finish: (r) => (log.push(`finish ${r.stopReason}`), Promise.resolve()),
    };
    return { sink, log };
  };
  const echo = defineTool({
    name: 'echo',
    description: 'e',
    input: z.object({}),
    run: () => 'ok',
  });

  it('records the start, each turn and the result', async () => {
    const { sink, log } = memorySink();
    const { model } = scripted([
      { toolCalls: [call('1', 'echo', {})] },
      { content: 'done' },
    ]);
    const r = await recordedRun(
      sink,
      { kind: 'test' },
      { model, system: 's', prompt: 'p', tools: [echo] },
    );
    expect(r.ok).toBe(true);
    expect(log).toEqual([
      'start test/scripted test',
      'turn 1',
      'turn 2',
      'finish end_turn',
    ]);
  });

  it('stops the agent when its turns cannot be recorded', async () => {
    const { sink } = memorySink(true);
    const { model, requests } = scripted([
      { toolCalls: [call('1', 'echo', {})] },
      { content: 'done' },
    ]);
    await expect(
      recordedRun(
        sink,
        { kind: 'test' },
        { model, system: 's', prompt: 'p', tools: [echo] },
      ),
    ).rejects.toThrow('db down');
    expect(requests).toHaveLength(1);
  });
});
