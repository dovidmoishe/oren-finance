import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  AgentChatRequest,
  AgentChatResponse,
  AgentMessage,
  AgentStreamEvent,
  AgentThread,
  AgentThreadMessagesResponse,
} from '../../types/agent';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { AgentUnavailableError } from '../common/errors/provider.errors';
import { ModelError } from '../agent-loop/errors';
import { PostgresRunSink } from '../agent-loop/recorder';
import type {
  ChatModel,
  ModelResponse,
  StopReason,
  ToolSpec,
} from '../agent-loop/types';
import { isSameReply, previousAssistantContent } from './agent-followup';
import { buildInstructions, portfolioToContext } from './agent-context';
import {
  findUnansweredUser,
  historyToMessages,
  toDisplayHistory,
  toDisplayMessage,
} from './agent-history';
import {
  linkCompanyCitations,
  priorDripToolNote,
  stripEmptyDetailsFences,
  stripUnsolicitedTradeOffer,
} from './agent-reply';
import {
  runToolCalls,
  type ToolRoundDeps,
  type TurnToolState,
} from './agent-tool-round';
import {
  assertNonEmpty,
  chatErrorMessage,
  isAbortError,
  throwIfAborted,
  toToolSpec,
  TurnEvents,
} from './agent-turn';
import { AgentRepository } from './agent.repository';
import { outputTokensWithin, type AgentModelEntry } from './models/catalog';
import { ChatRun } from './models/chat-run';
import {
  AgentModelService,
  type ChatModelSource,
} from './models/agent-models.service';
import { streamTurn } from './models/stream-turn';
import { PortfolioService } from '../portfolio/portfolio.service';
import {
  AgentToolRegistry,
  type AgentToolContext,
} from './tools/agent-tool.registry';
import type { AgentTool } from './tools/agent-tool';
import { GrowthRecorder } from '../admin/reporting/growth-recorder.service';
import { loadTaggedAgent, type TaggedAgent } from './tagged-agent';

const MAX_TOOL_ROUNDS = 5;
const HISTORY_LIMIT = 100;
const NO_RESPONSE = 'I could not produce a response.';
const TOOL_LIMIT_MESSAGE =
  'I hit my tool limit before I could complete that. Try narrowing the request.';
const BUDGET_MESSAGE =
  'I reached the spending cap for one message before I could complete that. Try narrowing the request.';

/**
 * The tools the terminal may use: reads and quotes. Anything that builds a wallet transaction
 * stays in the web app, and writer opinions stay off MCP clients, as on the MCP server itself.
 * A tool added to the registry is off here until it's listed.
 */
export const TERMINAL_TOOLS = new Set([
  'getPortfolio',
  'getPortfolioActivity',
  'getTradingCalendar',
  'getTradingCalendarDay',
  'isMarketOpen',
  'getMarketCalendar',
  'getMarketDayRecap',
  'getStock',
  'getStockChart',
  'getStockNews',
  'analyzeStock',
  'searchStocks',
  'findOpportunities',
  'getSignals',
  'getSwapQuote',
  'getLimitOrders',
  'getVaults',
  'getLeaderboard',
  'getTraderProfile',
  'getCompanyBrief',
  'getStockResearch',
]);

/**
 * Where a turn comes from. The app gets every tool; the terminal and Telegram
 * get the read-and-quote allowlist, plus any tools the caller brings (Telegram's trade tools).
 */
export type AgentSurface = 'app' | 'terminal' | 'telegram';

/** A caller whose session and wallet were already verified upstream. */
export interface VerifiedAgentCaller {
  userId: string;
  email?: string;
  surface: AgentSurface;
  /**
   * Tools only this caller gets, bound to it on the server (Telegram's trade
   * tools carry the chat's connection). Offered and run on this turn only.
   */
  extraTools?: readonly AgentTool[];
}

/** A turn after its checks: who asks, with which model, in which thread, about which agent. */
interface OpenTurn {
  walletAddress: string;
  surface: VerifiedAgentCaller['surface'];
  extraTools: ReadonlyMap<string, AgentTool>;
  entry: AgentModelEntry;
  caller: AgentToolContext;
  tagged?: TaggedAgent;
  thread: AgentThread;
  /** The history already read, when an unanswered message was reused. */
  history?: AgentMessage[];
  userMessage: AgentMessage;
}

interface TurnContext {
  history: AgentMessage[];
  instructions: string;
  toolSpecs: ToolSpec[];
}

/** The reply as it builds up across rounds. */
interface ReplyState {
  content: string;
  system: string;
  echoRetries: number;
  toolsRan: boolean;
  tools: TurnToolState;
}

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);

  constructor(
    private readonly repository: AgentRepository,
    private readonly tools: AgentToolRegistry,
    private readonly portfolioService: PortfolioService,
    @Inject(AgentModelService) private readonly models: ChatModelSource,
    @Optional() private readonly auth?: PrivyWalletAuth,
    @Optional() private readonly growth?: GrowthRecorder,
    @Optional() private readonly runs?: PostgresRunSink,
  ) {}

  async message(
    body: AgentChatRequest,
    access?: string | VerifiedAgentCaller,
  ): Promise<AgentChatResponse> {
    const events: AgentStreamEvent[] = [];
    let completed: Extract<
      AgentStreamEvent,
      { type: 'turn_completed' }
    > | null = null;
    let failed: Extract<AgentStreamEvent, { type: 'turn_failed' }> | null =
      null;

    for await (const event of this.streamMessage(body, undefined, access)) {
      if (event.type !== 'assistant_delta') events.push(event);
      if (event.type === 'turn_completed') completed = event;
      if (event.type === 'turn_failed') failed = event;
    }

    if (!completed) {
      // A refused request (a bad tag, thread or model) stays a 400, not an outage.
      if (failed?.error.code === 'bad_request')
        throw new BadRequestException(failed.error.message);
      throw new AgentUnavailableError(
        failed?.error.message ?? 'Oren could not complete the response',
      );
    }

    return {
      threadId: completed.threadId,
      message: completed.message,
      artifacts: completed.artifacts,
      events,
    };
  }

  async *streamMessage(
    body: AgentChatRequest,
    signal?: AbortSignal,
    access?: string | VerifiedAgentCaller,
  ): AsyncGenerator<AgentStreamEvent> {
    const events = new TurnEvents(randomUUID());
    let run: ChatRun | undefined;
    try {
      const turn = await this.openTurn(body, access);
      yield events.next({
        type: 'turn_started',
        threadId: turn.thread.id,
        message: toDisplayMessage(turn.userMessage),
      });
      const chatModel = this.models.chatModel(turn.entry);
      if (!chatModel) {
        throw new AgentUnavailableError('OPENAI_API_KEY is required for Agent');
      }
      const context = await this.turnContext(turn, body, signal);
      run = new ChatRun(this.runs, this.logger, events.turnId, chatModel.id, {
        catalogId: turn.entry.id,
        ownerId: turn.caller.userId,
        threadId: turn.thread.id,
        surface: turn.surface,
      });
      await run.start();
      yield* this.runRounds(turn, context, chatModel, run, events, signal);
    } catch (error) {
      const aborted = isAbortError(error) || Boolean(signal?.aborted);
      const message = chatErrorMessage(error);
      if (error instanceof ModelError)
        this.logger.warn(`chat model error (${error.kind}): ${error.message}`);
      await run?.finish(
        aborted ? 'aborted' : 'model_error',
        '',
        aborted ? null : message,
      );
      if (aborted) return;
      const badRequest = error instanceof BadRequestException;
      yield events.next({
        type: 'turn_failed',
        error: {
          code: badRequest ? 'bad_request' : 'agent_error',
          message,
          retryable: !badRequest,
        },
      });
    }
  }

  /**
   * Everything checked before the turn starts: the input, the model, who is
   * asking, the tagged agent and the thread. Then the user's message is saved,
   * or the unanswered one from a failed try is reused. A bad tag or thread
   * fails here and leaves nothing behind.
   */
  private async openTurn(
    body: AgentChatRequest,
    access?: string | VerifiedAgentCaller,
  ): Promise<OpenTurn> {
    const verified = typeof access === 'object' ? access : undefined;
    const authorization = typeof access === 'string' ? access : undefined;
    const walletAddress = assertNonEmpty(body.walletAddress, 'walletAddress');
    const content = assertNonEmpty(body.message, 'message');
    const entry = await this.models.resolve(verified?.userId, body.model);
    const caller: AgentToolContext = verified
      ? {
          walletAddress,
          userId: verified.userId,
          ...(verified.email ? { email: verified.email } : {}),
        }
      : await this.callerFor(walletAddress, authorization);
    const tagged = body.agentId
      ? await loadTaggedAgent(this.tools, caller, body.agentId)
      : undefined;
    const thread = body.threadId
      ? await this.loadThread(body.threadId, walletAddress)
      : await this.repository.createThread(walletAddress);
    const existingHistory = body.threadId
      ? await this.repository.listMessages(thread.id, HISTORY_LIMIT)
      : [];
    const unansweredUser = findUnansweredUser(
      existingHistory,
      content,
      tagged?.tag.id,
    );
    const userMessage =
      unansweredUser ??
      (await this.repository.insertMessage({
        threadId: thread.id,
        role: 'user',
        content,
        agent: tagged?.tag,
      }));
    return {
      walletAddress,
      surface: verified?.surface ?? 'app',
      extraTools: new Map(
        (verified?.extraTools ?? []).map((tool) => [tool.name, tool]),
      ),
      entry,
      caller,
      tagged,
      thread,
      history: unansweredUser ? existingHistory : undefined,
      userMessage,
    };
  }

  /** The history, tools and system prompt the model sees on this turn. */
  private async turnContext(
    turn: OpenTurn,
    body: AgentChatRequest,
    signal?: AbortSignal,
  ): Promise<TurnContext> {
    const history =
      turn.history ??
      (await this.repository.listMessages(turn.thread.id, HISTORY_LIMIT));
    const portfolio = await this.loadPortfolioContext(turn.walletAddress);
    const { caller, surface } = turn;
    if (signal) caller.signal = signal;
    caller.threadId = turn.thread.id;
    caller.chatModel = turn.entry.id;
    const toolSpecs = [
      ...this.tools
        .getSchemas(caller)
        .filter(
          (schema) => surface === 'app' || this.terminalAllows(schema.name),
        ),
      ...[...turn.extraTools.values()].flatMap((tool) =>
        tool.definition ? [tool.definition] : [],
      ),
    ].map(toToolSpec);
    let instructions = buildInstructions(
      turn.walletAddress,
      body.context,
      portfolio,
      {
        includeDrip: surface === 'app' && this.tools.dripEnabledFor(caller),
        surface,
      },
    );
    const priorDrip = priorDripToolNote(history);
    if (priorDrip) instructions += `\n\n${priorDrip}`;
    if (turn.tagged) instructions += `\n\n${turn.tagged.instructions}`;
    return { history, instructions, toolSpecs };
  }

  /**
   * Model rounds until the model answers without tools, within the round and
   * spending caps. Each tool round's output goes back to the model.
   */
  private async *runRounds(
    turn: OpenTurn,
    context: TurnContext,
    chatModel: ChatModel,
    run: ChatRun,
    events: TurnEvents,
    signal?: AbortSignal,
  ): AsyncGenerator<AgentStreamEvent> {
    const state = replyState(context);
    const maxUsd = this.models.maxMessageUsd;
    let limitMessage = TOOL_LIMIT_MESSAGE;
    let stopReason: StopReason = 'max_turns';
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      throwIfAborted(signal);
      const spent = run.costUsd ?? 0;
      if (spent >= maxUsd) {
        limitMessage = BUDGET_MESSAGE;
        stopReason = 'budget';
        break;
      }
      const before = state.content;
      const { response, streamed } = yield* this.modelRound(
        turn,
        context,
        chatModel,
        state,
        events,
        maxUsd - spent,
        signal,
      );
      const calls = response.message.toolCalls ?? [];
      if (calls.length === 0) {
        await run.turn(response, []);
        const echo = this.retryEcho(context, state, before);
        if (echo) {
          if (echo.streamed) yield events.next({ type: 'assistant_reset' });
          continue;
        }
        yield* this.completeReply(turn, run, state, events);
        return;
      }
      if (streamed) {
        state.content = before;
        yield events.next({ type: 'assistant_reset' });
      }
      // A new array: the request just sent keeps the messages it was sent with.
      state.tools.messages = [...state.tools.messages, response.message];
      state.toolsRan = true;
      const records = yield* runToolCalls(
        this.toolRoundDeps(turn),
        calls,
        turn.caller,
        turn.thread.id,
        state.tools,
        events,
        signal,
      );
      await run.turn(response, records);
    }
    yield* this.limitReply(turn, run, state, events, stopReason, limitMessage);
  }

  /** Stopped at the round or spending cap: what streamed so far, then why it stopped. */
  private async *limitReply(
    turn: OpenTurn,
    run: ChatRun,
    state: ReplyState,
    events: TurnEvents,
    stopReason: StopReason,
    limitMessage: string,
  ): AsyncGenerator<AgentStreamEvent> {
    const tail = `${state.content.trim() ? '\n\n' : ''}${limitMessage}`;
    state.content += tail;
    yield events.next({ type: 'assistant_delta', delta: tail });
    const finalText = stripEmptyDetailsFences(state.content);
    yield* this.saveReply(
      turn,
      run,
      state,
      events,
      finalText,
      stopReason,
      limitMessage,
    );
  }

  /**
   * One model call, streamed as deltas. When the adapter retries the call,
   * what streamed so far is void and the client is told to reset.
   * Returns the response and the text this round streamed.
   */
  private async *modelRound(
    turn: OpenTurn,
    context: TurnContext,
    chatModel: ChatModel,
    state: ReplyState,
    events: TurnEvents,
    budgetUsd: number,
    signal?: AbortSignal,
  ): AsyncGenerator<
    AgentStreamEvent,
    { response: ModelResponse; streamed: string }
  > {
    const before = state.content;
    let streamed = '';
    const stream = streamTurn(chatModel, {
      system: state.system,
      messages: state.tools.messages,
      tools: context.toolSpecs,
      toolChoice: 'auto',
      maxCostUsd: budgetUsd,
      // A hard output bound from the budget left, for gateways that do
      // not enforce maxCostUsd themselves.
      maxOutputTokens: outputTokensWithin(budgetUsd, turn.entry.prices),
      traceId: events.turnId,
      ...(turn.caller.userId ? { endUserId: turn.caller.userId } : {}),
      signal,
    });
    for (;;) {
      const next = await stream.next();
      if (next.done) return { response: next.value, streamed };
      throwIfAborted(signal);
      if (next.value.type === 'text') {
        streamed += next.value.delta;
        state.content += next.value.delta;
        yield events.next({ type: 'assistant_delta', delta: next.value.delta });
      } else if (streamed) {
        streamed = '';
        state.content = before;
        yield events.next({ type: 'assistant_reset' });
      }
    }
  }

  /**
   * A reply that repeats the previous answer word for word gets one more
   * try, with a system note rather than the echo plus a nudge: a transcript
   * ending on an assistant turn reads as a prefill to some providers.
   * Leaves the content as it was before the round when it retries, and
   * says whether the echo had streamed, so the client resets it.
   */
  private retryEcho(
    context: TurnContext,
    state: ReplyState,
    before: string,
  ): { streamed: boolean } | null {
    const previous = previousAssistantContent(context.history);
    if (
      state.echoRetries >= 1 ||
      !previous ||
      !isSameReply(state.content, previous)
    )
      return null;
    state.echoRetries += 1;
    const streamed = state.content !== before;
    state.content = before;
    state.system = `${context.instructions}\n\n${
      state.toolsRan
        ? 'Your last draft repeated your previous message verbatim. Write a new answer from the tool results already in this turn. Do not repeat that message.'
        : 'Your last draft repeated your previous message verbatim. Call a read-only tool if the question still needs data, then write a new answer. Do not repeat that message.'
    }`;
    return { streamed };
  }

  /** The final answer: never empty, without an unasked trade offer, with company citations linked. */
  private async *completeReply(
    turn: OpenTurn,
    run: ChatRun,
    state: ReplyState,
    events: TurnEvents,
  ): AsyncGenerator<AgentStreamEvent> {
    if (!state.content.trim()) {
      state.content = NO_RESPONSE;
      yield events.next({ type: 'assistant_delta', delta: state.content });
    }
    const cleaned = linkCompanyCitations(
      stripUnsolicitedTradeOffer(state.content, state.tools.activities),
      state.tools.companySources,
    );
    if (cleaned !== state.content) {
      state.content = cleaned;
      yield events.next({ type: 'assistant_reset' });
      yield events.next({ type: 'assistant_delta', delta: cleaned });
    }
    yield* this.saveReply(
      turn,
      run,
      state,
      events,
      stripEmptyDetailsFences(state.content) || NO_RESPONSE,
      'end_turn',
      null,
    );
  }

  /** Saves the reply under the tagged agent, if any, and closes the run. */
  private async *saveReply(
    turn: OpenTurn,
    run: ChatRun,
    state: ReplyState,
    events: TurnEvents,
    finalText: string,
    stopReason: StopReason,
    limitMessage: string | null,
  ): AsyncGenerator<AgentStreamEvent> {
    const assistant = await this.repository.insertMessage({
      threadId: turn.thread.id,
      role: 'assistant',
      content: finalText,
      model: turn.entry.id,
      agent: turn.tagged?.tag,
    });
    await run.finish(stopReason, finalText, limitMessage);
    const { activities, artifacts } = state.tools;
    yield events.next({
      type: 'turn_completed',
      threadId: turn.thread.id,
      message: toDisplayMessage(assistant, activities, artifacts),
      artifacts: artifacts.length > 0 ? artifacts : undefined,
    });
  }

  async getThreadMessages(
    threadId: string,
    walletAddress: string,
  ): Promise<AgentThreadMessagesResponse> {
    const wallet = assertNonEmpty(walletAddress, 'walletAddress');
    const thread = await this.loadThread(threadId, wallet);
    const messages = await this.repository.listMessages(
      thread.id,
      HISTORY_LIMIT,
    );
    return {
      thread,
      messages: toDisplayHistory(
        messages,
        (name, output) => this.tools.artifactFromOutput(name, output),
        (name, status) => this.tools.activityLabel(name, status),
      ),
    };
  }

  private async loadThread(id: string, walletAddress: string) {
    const thread = await this.repository.getThread(id);
    if (!thread) throw new BadRequestException('threadId not found');
    if (thread.walletAddress !== walletAddress) {
      throw new BadRequestException(
        'threadId does not belong to walletAddress',
      );
    }
    return thread;
  }

  private toolRoundDeps({ surface, extraTools }: OpenTurn): ToolRoundDeps {
    return {
      tools: this.tools,
      extraTools,
      repository: this.repository,
      growth: this.growth,
      allows: (name) => surface === 'app' || this.terminalAllows(name),
    };
  }

  /** Terminal and Telegram tools: the fixed allowlist plus registry tools marked terminal-safe. */
  private terminalAllows(name: string): boolean {
    return TERMINAL_TOOLS.has(name) || this.tools.terminalSafe(name);
  }

  private async callerFor(
    walletAddress: string,
    authorization?: string,
  ): Promise<AgentToolContext> {
    const caller: AgentToolContext = { walletAddress };
    if (authorization && this.auth) {
      const identity = await this.auth.requireResearchIdentity(
        authorization,
        walletAddress,
      );
      caller.userId = identity.userId;
      if (identity.email) caller.email = identity.email;
    }
    return caller;
  }

  private async loadPortfolioContext(walletAddress: string) {
    try {
      return portfolioToContext(
        await this.portfolioService.getPortfolio(walletAddress),
      );
    } catch (error) {
      this.logger.warn(
        `Portfolio context unavailable for ${walletAddress}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return undefined;
    }
  }
}

function replyState(context: TurnContext): ReplyState {
  return {
    content: '',
    system: context.instructions,
    echoRetries: 0,
    toolsRan: false,
    tools: {
      messages: historyToMessages(context.history),
      activities: [],
      artifacts: [],
      companySources: [],
    },
  };
}
