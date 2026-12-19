import type {
  AgentMessage,
  AgentStreamEvent,
  AgentThread,
} from '../../types/agent';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ModelError } from '../agent-loop/errors';
import type {
  ModelRequest,
  ModelResponse,
  ToolCall,
} from '../agent-loop/types';
import { tooManyRequests } from '../common/rate-limit';
import type { AgentModelEntry } from './models/catalog';
import type { AgentTool } from './tools/agent-tool';
import { AgentService } from './agent.service';
import { CompanyBriefService } from './company-brief.service';
import { agentToolRegistryForTest } from './tools/agent-tool.registry.testing';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

type Turn = (request: ModelRequest) => Promise<ModelResponse>;

/** A model turn that streams `deltas` (or the whole text) and answers with it. */
function textTurn(content: string, deltas: string[] = [content]): Turn {
  return (request) => {
    for (const delta of deltas) request.onText?.(delta);
    return Promise.resolve(response({ role: 'assistant', content }));
  };
}

/** A model turn that asks for tools, optionally after a streamed preamble. */
function toolTurn(toolCalls: ToolCall[], deltas: string[] = []): Turn {
  return (request) => {
    for (const delta of deltas) request.onText?.(delta);
    return Promise.resolve(
      response({ role: 'assistant', content: deltas.join(''), toolCalls }),
    );
  };
}

function response(message: ModelResponse['message']): ModelResponse {
  return {
    message,
    finishReason: message.toolCalls?.length ? 'tool_calls' : 'stop',
    usage: {
      inputTokens: 100,
      outputTokens: 10,
      cachedInputTokens: 0,
      reasoningTokens: 0,
      costUsd: 0.001,
    },
    servedModel: 'gpt-5-mini',
    requestId: null,
    retries: 0,
    ms: 1,
  };
}

const fast: AgentModelEntry = {
  id: 'fast',
  label: 'Fast',
  provider: 'openai',
  gatewayModel: 'gpt-5-mini',
  weight: 1,
  canAuthor: false,
  prices: { inputPerMTok: 0.15, outputPerMTok: 0.6 },
  enabled: true,
};

describe('AgentService', () => {
  const thread: AgentThread = {
    id: 'thread-1',
    walletAddress: 'wallet-1',
    createdAt: new Date('2026-09-13T10:00:00Z'),
    updatedAt: new Date('2026-09-13T10:00:00Z'),
  };

  const repository = {
    createThread: jest.fn(),
    getThread: jest.fn(),
    insertMessage: jest.fn(),
    listMessages: jest.fn(),
  };
  const tools = {
    getSchemas: jest.fn(),
    dispatch: jest.fn(),
    dripEnabledFor: jest.fn(),
    terminalSafe: jest.fn(),
    artifactFromOutput: jest.fn(),
    activityLabel: (name: string, status: string) =>
      status === 'completed' ? `Did ${name}` : `Doing ${name}`,
  };
  const portfolioService = {
    getPortfolio: jest.fn(),
  };
  const model = {
    id: 'openai/gpt-5-mini',
    model: 'gpt-5-mini',
    parallelToolCalls: true,
    turn: jest.fn<Promise<ModelResponse>, [ModelRequest]>(),
  };
  const models = {
    resolve: jest.fn(),
    chatModel: jest.fn(),
    maxMessageUsd: 1,
  };

  let service: AgentService;
  let nextMessage = 0;

  beforeEach(() => {
    jest.clearAllMocks();
    nextMessage = 0;
    repository.createThread.mockResolvedValue(thread);
    repository.getThread.mockResolvedValue(thread);
    repository.insertMessage.mockImplementation((input) =>
      Promise.resolve({
        id: `msg-${++nextMessage}`,
        createdAt: new Date('2026-09-13T10:00:00Z'),
        ...input,
      } satisfies AgentMessage),
    );
    repository.listMessages.mockResolvedValue([
      {
        id: 'msg-1',
        threadId: 'thread-1',
        role: 'user',
        content: 'Analyze NVDA',
        createdAt: new Date('2026-09-13T10:00:00Z'),
      },
    ]);
    models.resolve.mockResolvedValue(fast);
    models.chatModel.mockReturnValue(model);
    models.maxMessageUsd = 1;
    tools.getSchemas.mockReturnValue([]);
    tools.dripEnabledFor.mockReturnValue(false);
    tools.terminalSafe.mockReturnValue(false);
    tools.artifactFromOutput.mockReturnValue(undefined);
    portfolioService.getPortfolio.mockResolvedValue({
      walletAddress: 'wallet-1',
      totalValueUsd: 10_000,
      absoluteChangeUsd: 120,
      percentChange: 1.2,
      availableValueUsd: 8_000,
      lockedValueUsd: 500,
      cashValueUsd: 1_500,
      positions: [
        {
          assetId: 'nvda',
          ticker: 'NVDA',
          name: 'NVIDIA',
          quantity: 10,
          valueUsd: 2_000,
          allocationPercent: 20,
        },
      ],
      updatedAt: new Date('2026-09-13T10:00:00Z'),
    });
    service = new AgentService(
      repository as never,
      tools as never,
      portfolioService as never,
      models,
    );
  });

  it('streams text, executes a tool, persists the answer, and extracts artifacts', async () => {
    model.turn
      .mockImplementationOnce(
        toolTurn([
          {
            id: 'call-1',
            name: 'analyzeStock',
            arguments: '{"assetIdOrTicker":"NVDA"}',
          },
        ]),
      )
      .mockImplementationOnce(
        textTurn('NVDA has a strong Oren Score.', [
          'NVDA has ',
          'a strong Oren Score.',
        ]),
      );
    tools.dispatch.mockResolvedValue({
      output: { assetId: 'nvda', ticker: 'NVDA', opportunityScore: 90 },
      artifact: {
        type: 'analysis',
        data: { assetId: 'nvda', ticker: 'NVDA', opportunityScore: 90 },
      },
    });

    const streamed: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'Analyze NVDA',
      context: { page: 'stock', assetId: 'nvda' },
    })) {
      streamed.push(event);
    }

    expect(repository.createThread).toHaveBeenCalledWith('wallet-1');
    expect(portfolioService.getPortfolio).toHaveBeenCalledWith('wallet-1');
    expect(model.turn).toHaveBeenCalledWith(
      expect.objectContaining({
        system: expect.stringContaining('Top holdings: NVDA 20.0%') as string,
        toolChoice: 'auto',
      }),
    );
    expect(tools.dispatch).toHaveBeenCalledWith(
      'analyzeStock',
      { assetIdOrTicker: 'NVDA' },
      { walletAddress: 'wallet-1', threadId: 'thread-1', chatModel: 'fast' },
    );
    expect(tools.dripEnabledFor).toHaveBeenCalledWith(
      expect.objectContaining({ walletAddress: 'wallet-1' }),
    );
    expect(streamed.map((event) => event.type)).toEqual([
      'turn_started',
      'tool_started',
      'tool_completed',
      'assistant_delta',
      'assistant_delta',
      'turn_completed',
    ]);
    expect(streamed.map((event) => event.sequence)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(
      streamed.flatMap((event) =>
        event.type === 'tool_started' || event.type === 'tool_completed'
          ? [event.label]
          : [],
      ),
    ).toEqual(['Doing analyzeStock', 'Did analyzeStock']);
    expect(repository.insertMessage).toHaveBeenLastCalledWith({
      threadId: 'thread-1',
      role: 'assistant',
      content: 'NVDA has a strong Oren Score.',
      model: 'fast',
    });
    const done = streamed.at(-1);
    expect(done?.type === 'turn_completed' && done.message.model).toBe('fast');
  });

  it('sends the concise tool view to the model and persists the full output', async () => {
    model.turn
      .mockImplementationOnce(
        toolTurn([
          {
            id: 'call-1',
            name: 'analyzeStock',
            arguments: '{"assetIdOrTicker":"NVDA"}',
          },
        ]),
      )
      .mockImplementationOnce(textTurn('NVIDIA has been climbing.'));
    tools.dispatch.mockResolvedValue({
      output: {
        ticker: 'NVDA',
        opportunityScore: 90,
        technicalBrief: { regime: 'uptrend' },
      },
      modelOutput: {
        speak: {
          lead: 'NVIDIA has been climbing.',
          bullets: ['The trend is up.'],
        },
      },
      artifact: {
        type: 'analysis',
        data: { ticker: 'NVDA', opportunityScore: 90 },
      },
    });

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'Analyze NVDA',
    })) {
      events.push(event);
    }
    expect(events.at(-1)?.type).toBe('turn_completed');

    const inserts = repository.insertMessage.mock.calls as unknown as Array<
      [{ role: string; content: string }]
    >;
    const toolSave = inserts
      .map((call) => call[0])
      .find((message) => message.role === 'tool');
    expect(JSON.parse(toolSave?.content ?? '{}')).toMatchObject({
      opportunityScore: 90,
    });
    const modelInput = JSON.stringify(model.turn.mock.calls[1]?.[0].messages);
    expect(modelInput).toContain('NVIDIA has been climbing.');
    expect(modelInput).not.toContain('opportunityScore');
  });

  it('keeps the JSON endpoint in parity with the streaming runner', async () => {
    model.turn.mockImplementation(textTurn('Hello', ['Hel', 'lo']));

    const result = await service.message({
      walletAddress: 'wallet-1',
      threadId: 'thread-1',
      message: 'Hi',
    });

    expect(repository.getThread).toHaveBeenCalledWith('thread-1');
    expect(repository.createThread).not.toHaveBeenCalled();
    expect(result.message.content).toBe('Hello');
    expect(result.events?.map((event) => event.type)).toEqual([
      'turn_started',
      'turn_completed',
    ]);
  });

  it('reuses an unanswered trailing user message on retry', async () => {
    const unanswered = {
      id: 'user-existing',
      threadId: 'thread-1',
      role: 'user' as const,
      content: 'Analyze NVDA',
      createdAt: new Date('2026-09-13T10:00:00Z'),
    };
    repository.listMessages.mockResolvedValue([unanswered]);
    model.turn.mockImplementation(textTurn('MU is ready.'));

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      threadId: 'thread-1',
      message: 'Analyze NVDA',
    })) {
      events.push(event);
    }

    expect(repository.insertMessage).toHaveBeenCalledTimes(1);
    expect(repository.insertMessage).toHaveBeenCalledWith({
      threadId: 'thread-1',
      role: 'assistant',
      content: 'MU is ready.',
      model: 'fast',
    });
    expect(events[0]).toMatchObject({
      type: 'turn_started',
      message: { id: 'user-existing' },
    });
  });

  it('continues after a tool failure and reports the real failure state', async () => {
    model.turn
      .mockImplementationOnce(
        toolTurn([
          {
            id: 'call-1',
            name: 'getStock',
            arguments: '{"assetIdOrTicker":"NOPE"}',
          },
        ]),
      )
      .mockImplementationOnce(textTurn('I could not load that stock.'));
    tools.dispatch.mockRejectedValue(new Error('Unknown stock'));

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'Analyze NOPE',
    })) {
      events.push(event);
    }

    expect(events.some((event) => event.type === 'tool_failed')).toBe(true);
    expect(events.at(-1)?.type).toBe('turn_completed');
  });

  it('surfaces a paid-tool limit as a tool failure and still finishes the turn', async () => {
    model.turn
      .mockImplementationOnce(
        toolTurn([
          {
            id: 'call-1',
            name: 'getStockNews',
            arguments: '{"assetIdOrTicker":"NVDA"}',
          },
        ]),
      )
      .mockImplementationOnce(textTurn('I could not fetch more headlines.'));
    tools.dispatch.mockRejectedValue(tooManyRequests(1));

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'News on NVDA',
    })) {
      events.push(event);
    }

    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'tool_failed',
        toolName: 'getStockNews',
        error: 'Too many requests. Try again shortly.',
      }),
    );
    expect(events.at(-1)?.type).toBe('turn_completed');
  });

  it('reconstructs display history and marks a trailing user turn interrupted', async () => {
    repository.listMessages.mockResolvedValue([
      {
        id: 'user-1',
        threadId: 'thread-1',
        role: 'user',
        content: 'Analyze NVDA',
        createdAt: new Date('2026-09-13T10:00:00Z'),
      },
      {
        id: 'tool-1',
        threadId: 'thread-1',
        role: 'tool',
        toolName: 'analyzeStock',
        content: '{"ticker":"NVDA","opportunityScore":90}',
        createdAt: new Date('2026-09-13T10:00:01Z'),
      },
      {
        id: 'assistant-1',
        threadId: 'thread-1',
        role: 'assistant',
        content: 'NVDA looks strong.',
        createdAt: new Date('2026-09-13T10:00:02Z'),
      },
      {
        id: 'user-2',
        threadId: 'thread-1',
        role: 'user',
        content: 'And the news?',
        createdAt: new Date('2026-09-13T10:00:03Z'),
      },
    ]);

    const result = await service.getThreadMessages('thread-1', 'wallet-1');

    expect(result.messages[1]).toMatchObject({
      role: 'assistant',
      activities: [{ toolName: 'analyzeStock', status: 'completed' }],
      artifacts: [{ type: 'analysis' }],
    });
    expect(result.messages.at(-1)).toMatchObject({ interrupted: true });
  });

  it('rebuilds registry tool cards, such as strategy drafts, when a thread reopens', async () => {
    const draft = {
      type: 'strategy_draft',
      data: { draftId: 'draft-1', status: 'drafting' },
    };
    tools.artifactFromOutput.mockImplementation((name: string) =>
      name === 'draftStrategy' ? draft : undefined,
    );
    repository.listMessages.mockResolvedValue([
      {
        id: 'user-1',
        threadId: 'thread-1',
        role: 'user',
        content: 'Hold QQQ above its 200-day',
        createdAt: new Date('2026-09-13T10:00:00Z'),
      },
      {
        id: 'tool-1',
        threadId: 'thread-1',
        role: 'tool',
        toolName: 'draftStrategy',
        content: '{"draftId":"draft-1","status":"drafting"}',
        createdAt: new Date('2026-09-13T10:00:01Z'),
      },
      {
        id: 'assistant-1',
        threadId: 'thread-1',
        role: 'assistant',
        content: 'Drafting it now.',
        createdAt: new Date('2026-09-13T10:00:02Z'),
      },
    ]);

    const result = await service.getThreadMessages('thread-1', 'wallet-1');

    expect(result.messages[1]).toMatchObject({ artifacts: [draft] });
  });

  it('gives tools the thread and chat model, and lets terminal-safe registry tools run there', async () => {
    tools.getSchemas.mockReturnValue([
      { type: 'function', name: 'listMyStrategies' },
      { type: 'function', name: 'draftStrategy' },
    ]);
    tools.terminalSafe.mockImplementation(
      (name: string) => name === 'listMyStrategies',
    );
    tools.dispatch.mockResolvedValue({ output: { strategies: [] } });
    model.turn
      .mockImplementationOnce(
        toolTurn([{ id: 'call-1', name: 'listMyStrategies', arguments: '{}' }]),
      )
      .mockImplementationOnce(textTurn('You have no strategies yet.'));

    for await (const _event of service.streamMessage(
      { walletAddress: 'wallet-1', message: 'What strategies do I have?' },
      undefined,
      { userId: 'user-1', surface: 'terminal' },
    ))
      void _event;

    const [[request]] = model.turn.mock.calls;
    expect(request.tools.map((tool) => tool.name)).toEqual([
      'listMyStrategies',
    ]);
    expect(tools.dispatch).toHaveBeenCalledWith(
      'listMyStrategies',
      {},
      expect.objectContaining({ threadId: 'thread-1', chatModel: fast.id }),
    );
  });

  it('stops after max tool rounds', async () => {
    model.turn.mockImplementation(
      toolTurn([
        {
          id: 'call-1',
          name: 'getStock',
          arguments: '{"assetIdOrTicker":"NVDA"}',
        },
      ]),
    );
    tools.dispatch.mockResolvedValue({ output: { id: 'nvda' } });

    const result = await service.message({
      walletAddress: 'wallet-1',
      message: 'Keep looking',
    });

    expect(model.turn).toHaveBeenCalledTimes(5);
    expect(result.message.content).toContain('tool limit');
  });

  it('leaves tool choice on auto when the user sends a short agreement', async () => {
    const prior = [
      {
        id: 'user-1',
        threadId: 'thread-1',
        role: 'user' as const,
        content: 'What are people saying about SPCX?',
        createdAt: new Date('2026-09-13T10:00:00Z'),
      },
      {
        id: 'assistant-1',
        threadId: 'thread-1',
        role: 'assistant' as const,
        content:
          'I can pull the negative posts with quotes and links if you want them.',
        createdAt: new Date('2026-09-13T10:00:01Z'),
      },
    ];
    repository.listMessages.mockResolvedValueOnce(prior).mockResolvedValueOnce([
      ...prior,
      {
        id: 'user-2',
        threadId: 'thread-1',
        role: 'user',
        content: 'yh',
        createdAt: new Date('2026-09-13T10:00:02Z'),
      },
    ]);
    model.turn.mockImplementation(
      textTurn('Here are the negative posts, with the points they made.'),
    );

    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      threadId: 'thread-1',
      message: 'yh',
    })) {
      void event;
    }

    const creates = model.turn.mock.calls;
    expect(creates[0]?.[0].toolChoice).toBe('auto');
    expect(creates[0]?.[0].system).toContain('Any short agreement');
    expect(tools.dispatch).not.toHaveBeenCalled();
  });

  it('drops a repeated reply and answers again instead of sending it twice', async () => {
    const repeated =
      "I'll fetch and paste the nine negative SPCX posts with short quotes and direct links. Ready for me to pull?";
    const prior = [
      {
        id: 'user-1',
        threadId: 'thread-1',
        role: 'user' as const,
        content: 'List the negative SPCX posts',
        createdAt: new Date('2026-09-13T10:00:00Z'),
      },
      {
        id: 'assistant-1',
        threadId: 'thread-1',
        role: 'assistant' as const,
        content: repeated,
        createdAt: new Date('2026-09-13T10:00:01Z'),
      },
    ];
    repository.listMessages.mockResolvedValueOnce(prior).mockResolvedValueOnce([
      ...prior,
      {
        id: 'user-2',
        threadId: 'thread-1',
        role: 'user',
        content: "so what's the inference",
        createdAt: new Date('2026-09-13T10:00:02Z'),
      },
    ]);
    model.turn
      .mockImplementationOnce(textTurn(repeated, [repeated]))
      .mockImplementationOnce(
        textTurn('The bear case is dilution, and Za is the one saying it.'),
      );

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      threadId: 'thread-1',
      message: "so what's the inference",
    })) {
      events.push(event);
    }

    expect(events.some((event) => event.type === 'assistant_reset')).toBe(true);
    expect(events.at(-1)).toMatchObject({
      type: 'turn_completed',
      message: {
        content: 'The bear case is dilution, and Za is the one saying it.',
      },
    });
    const [first, second] = model.turn.mock.calls;
    expect(first?.[0].system).not.toContain('repeated your previous message');
    expect(second?.[0].system).toContain('repeated your previous message');
    // The echo is not replayed: a transcript ending on an assistant turn reads as a prefill.
    expect(second?.[0].messages.at(-1)).toMatchObject({ role: 'user' });
  });

  it('discards a tool-round preamble so the saved answer is the post-tool text', async () => {
    model.turn
      .mockImplementationOnce(
        toolTurn(
          [
            {
              id: 'call-1',
              name: 'getStock',
              arguments: '{"assetIdOrTicker":"NVDA"}',
            },
          ],
          ["I'll fetch that."],
        ),
      )
      .mockImplementationOnce(
        textTurn('NVDA is up today.', ['NVDA is up today.']),
      );
    tools.dispatch.mockResolvedValue({ output: { ticker: 'NVDA' } });

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'Analyze NVDA',
    })) {
      events.push(event);
    }

    expect(events.map((event) => event.type)).toEqual([
      'turn_started',
      'assistant_delta',
      'assistant_reset',
      'tool_started',
      'tool_completed',
      'assistant_delta',
      'turn_completed',
    ]);
    expect(events.at(-1)).toMatchObject({
      type: 'turn_completed',
      message: { content: 'NVDA is up today.' },
    });
  });

  it('puts an earlier Drip quote back into the next turn', async () => {
    const prior = [
      {
        id: 'user-1',
        threadId: 'thread-1',
        role: 'user' as const,
        content: 'What are people saying about SPCX?',
        createdAt: new Date('2026-09-13T10:00:00Z'),
      },
      {
        id: 'tool-1',
        threadId: 'thread-1',
        role: 'tool' as const,
        toolName: 'getDripOpinions',
        content: JSON.stringify({
          available: true,
          source: 'drip',
          queried: 'SPCX',
          ticker: 'SPCX',
          truncated: false,
          windowComplete: true,
          summary: {
            calls: 1,
            analysts: 1,
            bullish: 0,
            bearish: 1,
            neutral: 0,
            byAction: { OPINION: 1 },
          },
          opinions: [
            {
              author: 'Za',
              sourceLabel: 'Newsletter',
              stance: 'BEARISH',
              quote: 'Dilution is the real risk.',
              url: 'https://zastocks.com/spcx',
              date: '2026-10-30T00:00:00.000Z',
            },
          ],
          disclaimer: 'Opinions, not facts, and not financial advice.',
        }),
        createdAt: new Date('2026-09-13T10:00:01Z'),
      },
      {
        id: 'assistant-1',
        threadId: 'thread-1',
        role: 'assistant' as const,
        content: 'Mostly bullish: 31 of 40 recent opinions are positive.',
        createdAt: new Date('2026-09-13T10:00:02Z'),
      },
    ];
    repository.listMessages.mockResolvedValueOnce(prior).mockResolvedValueOnce([
      ...prior,
      {
        id: 'user-2',
        threadId: 'thread-1',
        role: 'user',
        content: "so what's the inference",
        createdAt: new Date('2026-09-13T10:00:03Z'),
      },
    ]);
    model.turn.mockImplementation(textTurn('The bear case is dilution.'));

    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      threadId: 'thread-1',
      message: "so what's the inference",
    })) {
      void event;
    }

    const creates = model.turn.mock.calls;
    expect(creates[0]?.[0].system).toContain('Dilution is the real risk.');
    expect(creates[0]?.[0].system).not.toContain('not financial advice');
  });

  it('streams sourced company research for "research NVIDIA"', async () => {
    const message = 'research NVIDIA';
    const stock = { id: 'nvda', ticker: 'NVDA', name: 'NVIDIA' };
    const env = { OPENAI_MODEL: 'gpt-5-mini' } as never;
    const market = { getStock: jest.fn().mockResolvedValue(stock) };
    const research = { getStock: jest.fn() };
    const openai = { responses: { create: jest.fn() } };
    const companyBrief = new CompanyBriefService(openai as never, env);
    const registry = agentToolRegistryForTest({
      market,
      research,
      companyBrief,
    });
    service = new AgentService(
      repository as never,
      registry,
      portfolioService as never,
      models,
    );
    repository.listMessages.mockResolvedValue([
      {
        id: 'user-research',
        threadId: 'thread-1',
        role: 'user',
        content: message,
        createdAt: thread.createdAt,
      },
    ]);

    const sections = [
      {
        title: 'NVIDIA Form 10-Q',
        url: 'https://investor.nvidia.com/files/doc_financials/2027/NVDA-2027-Q2-10Q-Final-including-exhibits.pdf',
        text: 'NVIDIA sells GPUs, networking and software to cloud providers and other buyers.',
      },
      {
        title: 'NVIDIA Q2 FY2027 results',
        url: 'https://investor.nvidia.com/news/press-release-details/2026/NVIDIA-Announces-Financial-Results-for-Second-Quarter-Fiscal-2027/',
        text: 'In Q2 FY2027, reported August 26, revenue was $96.2 billion, up 106% year over year.',
      },
      {
        title: 'NVIDIA Q3 earnings date',
        url: 'https://investor.nvidia.com/news/press-release-details/2026/NVIDIA-Sets-Conference-Call-for-Third-Quarter-Financial-Results/',
        text: 'The November 17 results are the next checkpoint for demand after rapid data-center growth.',
      },
    ];
    const modelAnswer = sections
      .map(({ text, title }) => `${text} [${title}]`)
      .join('\n\n');
    const answer = sections
      .map(({ text, title, url }) => `${text} [${title}](<${url}>)`)
      .join('\n\n');
    model.turn
      .mockImplementationOnce(
        toolTurn([
          {
            id: 'public-research',
            name: 'getCompanyBrief',
            arguments: '{"assetIdOrTicker":"NVDA"}',
          },
        ]),
      )
      .mockImplementationOnce(textTurn(modelAnswer, [modelAnswer]));
    openai.responses.create.mockResolvedValueOnce({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: sections.map(({ text, title, url }) => ({
            type: 'output_text',
            text,
            annotations: [{ type: 'url_citation', title, url }],
          })),
        },
      ],
    });

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message,
    })) {
      events.push(event);
    }

    const [initial, synthesis] = model.turn.mock.calls;
    // jest.fn() records untyped calls; this one is the Responses API web search body.
    const [publicLookup] = openai.responses.create.mock.calls as [
      { input: unknown },
    ][];
    expect(initial?.[0]).toMatchObject({
      messages: [{ role: 'user', content: message }],
      tools: expect.arrayContaining([
        expect.objectContaining({ name: 'getCompanyBrief' }),
      ]) as unknown,
    });
    expect(publicLookup?.[0]).toMatchObject({
      tool_choice: 'required',
      tools: [expect.objectContaining({ type: 'web_search' })],
    });
    expect(JSON.parse(publicLookup?.[0].input as string)).toEqual({
      company: 'NVIDIA',
      ticker: 'NVDA',
      asOf: expect.any(String) as unknown,
    });
    const toolResult = synthesis?.[0].messages.find(
      (item) => item.role === 'tool',
    );
    const evidence = JSON.parse(
      toolResult?.role === 'tool' ? toolResult.content : '',
    ) as { evidence: unknown };
    expect(evidence.evidence).toEqual(
      sections.map(({ text, title, url }) => ({
        text,
        sources: [{ title, url }],
      })),
    );
    expect(research.getStock).not.toHaveBeenCalled();
    expect(events.at(-1)).toMatchObject({
      type: 'turn_completed',
      message: { content: answer },
    });
  });

  it('tells a sentiment mix not to relabel opportunity scores', async () => {
    model.turn.mockImplementation(
      textTurn(
        'Writer opinions are not available on this turn, so this cannot be ranked by sentiment.',
      ),
    );

    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message:
        'i want a stock mix for 100 on tech and ai companies that have the best sentiment in the market',
    })) {
      void event;
    }

    const instructions = model.turn.mock.calls[0]?.[0].system;
    expect(instructions).toMatch(/an opportunity score is momentum/i);
    expect(instructions).toContain('do not substitute a ranked list');
    expect(instructions).toContain('Do not offer to prepare a buy quote');
  });

  it('drops an unsolicited limit-order offer from the saved answer', async () => {
    const offered =
      'Mastercard has been climbing, with selling interest near ~$668. Recent trend up.\nWant me to propose a Jupiter Trigger limit buy around ~$605.84?';
    model.turn.mockImplementation(textTurn(offered, [offered]));

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'can we go over the mastercard bro ?',
    })) {
      events.push(event);
    }

    expect(events.some((event) => event.type === 'assistant_reset')).toBe(true);
    expect(events.at(-1)).toMatchObject({
      type: 'turn_completed',
      message: {
        content:
          'Mastercard has been climbing, with selling interest near ~$668. Recent trend up.',
      },
    });
  });
  it('runs as a verified terminal caller without wallet-transaction tools', async () => {
    tools.getSchemas.mockReturnValue([
      { type: 'function', name: 'getSwapQuote' },
      { type: 'function', name: 'prepareSwap' },
      { type: 'function', name: 'proposeLimitOrder' },
      { type: 'function', name: 'getDripOpinions' },
      { type: 'function', name: 'prepareSomethingNew' },
    ]);
    tools.dripEnabledFor.mockReturnValue(true);
    model.turn
      .mockImplementationOnce(
        toolTurn([
          { id: 'call-1', name: 'prepareSwap', arguments: '{"quoteId":"q-1"}' },
        ]),
      )
      .mockImplementationOnce(textTurn('Here is a quote.'));

    const streamed: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage(
      { walletAddress: 'wallet-1', message: 'Buy $50 of NVDA' },
      undefined,
      { userId: 'user-1', surface: 'terminal' },
    )) {
      streamed.push(event);
    }

    const [[request]] = model.turn.mock.calls;
    expect(request.tools.map((tool) => tool.name)).toEqual(['getSwapQuote']);
    expect(request.system).toContain('Oren terminal app');
    expect(request.system).toContain(
      'Writer opinions are not available on this turn',
    );
    expect(tools.dispatch).not.toHaveBeenCalled();
    expect(streamed).toContainEqual(
      expect.objectContaining({
        type: 'tool_failed',
        toolName: 'prepareSwap',
      }),
    );
    expect(tools.getSchemas).toHaveBeenCalledWith(
      expect.objectContaining({ walletAddress: 'wallet-1', userId: 'user-1' }),
    );
  });

  // Catches a caller's own tools (Telegram's trade tools) being refused as
  // app-only, sent to the registry, or opening up the registry's app tools.
  it("offers and runs a caller's own tools without widening the registry", async () => {
    tools.getSchemas.mockReturnValue([
      { type: 'function', name: 'getSwapQuote' },
      { type: 'function', name: 'prepareSwap' },
    ]);
    const execute = jest
      .fn()
      .mockResolvedValue({ output: { intentId: 'i-1' } });
    const prepareTrade = {
      name: 'prepareTrade',
      definition: { type: 'function', name: 'prepareTrade' },
      activity: { running: 'Preparing the trade', done: 'Prepared the trade' },
      execute,
    } as unknown as AgentTool;
    model.turn
      .mockImplementationOnce(
        toolTurn([
          { id: 'call-1', name: 'prepareTrade', arguments: '{"side":"buy"}' },
          { id: 'call-2', name: 'prepareSwap', arguments: '{}' },
        ]),
      )
      .mockImplementationOnce(textTurn('Confirm to buy.'));

    const streamed: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage(
      { walletAddress: 'wallet-1', message: 'Buy $5 of NVDA' },
      undefined,
      { userId: 'user-1', surface: 'telegram', extraTools: [prepareTrade] },
    ))
      streamed.push(event);

    const [[request]] = model.turn.mock.calls;
    expect(request.tools.map((tool) => tool.name)).toEqual([
      'getSwapQuote',
      'prepareTrade',
    ]);
    expect(execute).toHaveBeenCalledWith(
      { side: 'buy' },
      expect.objectContaining({ walletAddress: 'wallet-1', userId: 'user-1' }),
    );
    expect(tools.dispatch).not.toHaveBeenCalled();
    expect(
      streamed.flatMap((event) =>
        event.type === 'tool_completed' || event.type === 'tool_failed'
          ? [[event.type, event.toolName, event.label]]
          : [],
      ),
    ).toEqual([
      ['tool_completed', 'prepareTrade', 'Prepared the trade'],
      ['tool_failed', 'prepareSwap', 'Doing prepareSwap'],
    ]);
  });

  it('runs the resolved catalog model for the verified user', async () => {
    model.turn.mockImplementation(textTurn('Hello'));
    for await (const event of service.streamMessage(
      { walletAddress: 'wallet-1', message: 'Hi', model: 'claude-sonnet' },
      undefined,
      { userId: 'user-1', surface: 'app' },
    ))
      void event;

    expect(models.resolve).toHaveBeenCalledWith('user-1', 'claude-sonnet');
    expect(models.chatModel).toHaveBeenCalledWith(fast);
    expect(model.turn).toHaveBeenCalledWith(
      expect.objectContaining({ endUserId: 'user-1', maxCostUsd: 1 }),
    );
  });

  it('refuses an unknown model before a thread is created', async () => {
    models.resolve.mockRejectedValue(
      new BadRequestException('model must be one of: fast'),
    );
    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'Hi',
      model: 'gpt-4o',
    }))
      events.push(event);

    expect(events).toEqual([
      expect.objectContaining({
        type: 'turn_failed',
        error: expect.objectContaining({ code: 'bad_request' }) as unknown,
      }),
    ]);
    expect(repository.createThread).not.toHaveBeenCalled();
    expect(model.turn).not.toHaveBeenCalled();
  });

  it('resets streamed text when the gateway retries a turn', async () => {
    model.turn.mockImplementation((request) => {
      request.onText?.('Half a');
      request.onRetry?.(1, 10, 'the stream broke off');
      request.onText?.('Whole answer.');
      return Promise.resolve(
        response({ role: 'assistant', content: 'Whole answer.' }),
      );
    });
    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'Hi',
    }))
      events.push(event);

    expect(events.map((event) => event.type)).toEqual([
      'turn_started',
      'assistant_delta',
      'assistant_reset',
      'assistant_delta',
      'turn_completed',
    ]);
    expect(events.at(-1)).toMatchObject({
      message: { content: 'Whole answer.' },
    });
  });

  it('stops a message at its USD cap', async () => {
    models.maxMessageUsd = 0.0015;
    model.turn.mockImplementation(
      toolTurn([
        {
          id: 'call-1',
          name: 'getStock',
          arguments: '{"assetIdOrTicker":"NVDA"}',
        },
      ]),
    );
    tools.dispatch.mockResolvedValue({ output: { id: 'nvda' } });

    const result = await service.message({
      walletAddress: 'wallet-1',
      message: 'Keep looking',
    });

    // Each scripted turn costs $0.001: the second runs with what is left, the third never starts.
    expect(model.turn).toHaveBeenCalledTimes(2);
    expect(model.turn.mock.calls[1]?.[0].maxCostUsd).toBeCloseTo(0.0005);
    expect(result.message.content).toContain('spending cap');
  });

  it('reports gateway failures in plain words', async () => {
    model.turn.mockRejectedValue(
      new ModelError('auth', '401 invalid_api_key: Incorrect API key csk_x'),
    );
    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'Hi',
    }))
      events.push(event);

    expect(events.at(-1)).toMatchObject({
      type: 'turn_failed',
      error: {
        code: 'agent_error',
        message: 'The model could not complete the response',
      },
    });
  });

  it('fails the turn as before when no gateway key is set', async () => {
    models.chatModel.mockReturnValue(null);
    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage({
      walletAddress: 'wallet-1',
      message: 'Hi',
    }))
      events.push(event);

    expect(events.map((event) => event.type)).toEqual([
      'turn_started',
      'turn_failed',
    ]);
    expect(events.at(-1)).toMatchObject({
      error: { message: 'OPENAI_API_KEY is required for Agent' },
    });
  });

  it('records the model, tokens and cost of each message as a chat run', async () => {
    const sink = {
      start: jest.fn().mockResolvedValue(undefined),
      turn: jest.fn().mockResolvedValue(undefined),
      finish: jest.fn().mockResolvedValue(undefined),
    };
    service = new AgentService(
      repository as never,
      tools as never,
      portfolioService as never,
      models,
      undefined,
      undefined,
      sink as never,
    );
    model.turn
      .mockImplementationOnce(
        toolTurn([
          {
            id: 'call-1',
            name: 'getStock',
            arguments: '{"assetIdOrTicker":"NVDA"}',
          },
        ]),
      )
      .mockImplementationOnce(textTurn('NVDA is up.'));
    tools.dispatch.mockResolvedValue({ output: { ticker: 'NVDA' } });

    for await (const event of service.streamMessage(
      { walletAddress: 'wallet-1', message: 'NVDA?' },
      undefined,
      { userId: 'user-1', surface: 'terminal' },
    ))
      void event;

    expect(sink.start).toHaveBeenCalledWith(
      expect.any(String),
      'openai/gpt-5-mini',
      expect.objectContaining({
        kind: 'chat',
        ownerId: 'user-1',
        meta: { catalogId: 'fast', threadId: 'thread-1', surface: 'terminal' },
      }),
    );
    expect(sink.turn).toHaveBeenCalledTimes(2);
    expect(sink.finish).toHaveBeenCalledWith(
      expect.objectContaining({
        stopReason: 'end_turn',
        toolCalls: 1,
        usage: expect.objectContaining({
          inputTokens: 200,
          outputTokens: 20,
        }) as unknown,
      }),
    );
  });

  it('still answers when the run record cannot be written', async () => {
    const sink = {
      start: jest.fn().mockRejectedValue(new Error('db down')),
      turn: jest.fn(),
      finish: jest.fn(),
    };
    service = new AgentService(
      repository as never,
      tools as never,
      portfolioService as never,
      models,
      undefined,
      undefined,
      sink as never,
    );
    model.turn.mockImplementation(textTurn('Hello'));
    const result = await service.message({
      walletAddress: 'wallet-1',
      message: 'Hi',
    });
    expect(result.message.content).toBe('Hello');
    expect(sink.finish).not.toHaveBeenCalled();
  });

  it('lets a tagged agent answer from its own records, under its name', async () => {
    const runId = '7f3c2a10-0000-4000-8000-000000000001';
    tools.dispatch.mockResolvedValue({
      output: {
        runId,
        name: 'Steady SPY',
        status: 'running',
        events: [
          {
            type: 'fill',
            explanation: 'Bought SPY: it closed above its 200-day average.',
          },
        ],
      },
    });
    model.turn.mockImplementation(
      textTurn('I bought SPY because it closed above its 200-day average.'),
    );

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage(
      {
        walletAddress: 'wallet-1',
        message: '@Steady SPY why did you buy?',
        agentId: runId,
      },
      undefined,
      { userId: 'user-1', surface: 'app' },
    ))
      events.push(event);

    expect(tools.dispatch).toHaveBeenCalledWith(
      'getStrategyRun',
      { runId },
      expect.objectContaining({ userId: 'user-1' }),
    );
    const [[request]] = model.turn.mock.calls;
    expect(request.system).toContain(
      'Answer as Steady SPY, in the first person',
    );
    expect(request.system).toContain(
      'Bought SPY: it closed above its 200-day average.',
    );
    const tag = { id: runId, name: 'Steady SPY' };
    expect(repository.insertMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'user', agent: tag }),
    );
    expect(repository.insertMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'assistant', agent: tag }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'turn_completed',
        message: expect.objectContaining({ agent: tag }) as unknown,
      }),
    );
  });

  it("refuses a tag for an agent that is not the user's before saving anything", async () => {
    tools.dispatch.mockRejectedValue(new NotFoundException('run not found'));
    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage(
      {
        walletAddress: 'wallet-1',
        message: '@Someone how are you doing?',
        agentId: '7f3c2a10-0000-4000-8000-000000000002',
      },
      undefined,
      { userId: 'user-1', surface: 'app' },
    ))
      events.push(event);

    expect(events).toEqual([
      expect.objectContaining({
        type: 'turn_failed',
        error: expect.objectContaining({
          code: 'bad_request',
          message: 'agentId is not one of your agents',
        }) as unknown,
      }),
    ]);
    expect(repository.createThread).not.toHaveBeenCalled();
    expect(repository.insertMessage).not.toHaveBeenCalled();
    expect(model.turn).not.toHaveBeenCalled();
  });

  it('answers a bad tag on the JSON endpoint with a 400, not an outage', async () => {
    tools.dispatch.mockRejectedValue(new NotFoundException('run not found'));
    await expect(
      service.message(
        {
          walletAddress: 'wallet-1',
          message: '@Someone how are you?',
          agentId: '7f3c2a10-0000-4000-8000-000000000003',
        },
        { userId: 'user-1', surface: 'app' },
      ),
    ).rejects.toThrow(
      new BadRequestException('agentId is not one of your agents'),
    );
  });

  it('asks a different agent anew instead of reusing an unanswered question', async () => {
    const first = '7f3c2a10-0000-4000-8000-000000000004';
    const second = '7f3c2a10-0000-4000-8000-000000000005';
    tools.dispatch.mockResolvedValue({
      output: { runId: second, name: 'Second' },
    });
    const unanswered: AgentMessage = {
      id: 'msg-unanswered',
      threadId: 'thread-1',
      role: 'user',
      content: 'How are you doing?',
      agent: { id: first, name: 'First' },
      createdAt: new Date('2026-09-13T10:00:00Z'),
    };
    repository.listMessages.mockResolvedValue([unanswered]);
    model.turn.mockImplementation(textTurn('I am holding cash.'));

    const events: AgentStreamEvent[] = [];
    for await (const event of service.streamMessage(
      {
        walletAddress: 'wallet-1',
        threadId: 'thread-1',
        message: 'How are you doing?',
        agentId: second,
      },
      undefined,
      { userId: 'user-1', surface: 'app' },
    ))
      events.push(event);

    expect(repository.insertMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'user',
        agent: { id: second, name: 'Second' },
      }),
    );
    expect(events[0]).toEqual(
      expect.objectContaining({
        type: 'turn_started',
        message: expect.objectContaining({
          agent: { id: second, name: 'Second' },
        }) as unknown,
      }),
    );
  });

  it('still reuses an unanswered question sent again to the same agent', async () => {
    const agent = { id: '7f3c2a10-0000-4000-8000-000000000006', name: 'Same' };
    tools.dispatch.mockResolvedValue({
      output: { runId: agent.id, name: 'Same' },
    });
    repository.listMessages.mockResolvedValue([
      {
        id: 'msg-unanswered',
        threadId: 'thread-1',
        role: 'user',
        content: 'Why cash?',
        agent,
        createdAt: new Date('2026-09-13T10:00:00Z'),
      },
    ]);
    model.turn.mockImplementation(
      textTurn('Because QQQ closed below its average.'),
    );
    for await (const event of service.streamMessage(
      {
        walletAddress: 'wallet-1',
        threadId: 'thread-1',
        message: 'Why cash?',
        agentId: agent.id,
      },
      undefined,
      { userId: 'user-1', surface: 'app' },
    ))
      void event;

    expect(repository.insertMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ role: 'user' }),
    );
  });
});
