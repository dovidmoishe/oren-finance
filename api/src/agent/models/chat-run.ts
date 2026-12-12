import type { Logger } from '@nestjs/common';
import type { RunSink } from '../../agent-loop/recorder';
import {
  addUsage,
  emptyUsage,
  type ModelResponse,
  type StopReason,
  type ToolRecord,
  type TurnRecord,
} from '../../agent-loop/types';

/**
 * Keeps one chat message on record as an agent run (`agent_runs` and
 * `agent_turns`, kind `chat`): which model answered, its tokens and its cost.
 * Recording is best effort here. Chat's own record is the thread, and a
 * failed write must not cost the user an answer, so failures are logged once.
 */
export class ChatRun {
  readonly usage = emptyUsage();
  private readonly turns: TurnRecord[] = [];
  private toolCalls = 0;
  private recording: boolean;
  private readonly started = Date.now();

  constructor(
    private readonly sink: RunSink | undefined,
    private readonly logger: Logger,
    readonly runId: string,
    private readonly model: string,
    private readonly meta: {
      catalogId: string;
      ownerId?: string;
      threadId: string;
      surface: string;
    },
  ) {
    this.recording = Boolean(sink);
  }

  async start() {
    await this.write(() =>
      this.sink!.start(this.runId, this.model, {
        kind: 'chat',
        ownerId: this.meta.ownerId ?? null,
        meta: {
          catalogId: this.meta.catalogId,
          threadId: this.meta.threadId,
          surface: this.meta.surface,
        },
      }),
    );
  }

  async turn(response: ModelResponse, tools: ToolRecord[]) {
    addUsage(this.usage, response.usage);
    this.toolCalls += tools.length;
    const record: TurnRecord = {
      turn: this.turns.length + 1,
      requestedModel: this.model,
      servedModel: response.servedModel,
      requestId: response.requestId,
      finishReason: response.finishReason,
      ms: response.ms,
      retries: response.retries,
      usage: response.usage,
      text: response.message.content,
      tools,
    };
    this.turns.push(record);
    await this.write(() => this.sink!.turn(this.runId, record));
  }

  /** USD spent so far; null when a turn's cost was unknown. */
  get costUsd(): number | null {
    return this.usage.costUsd;
  }

  async finish(stopReason: StopReason, text: string, error: string | null) {
    const ms = Date.now() - this.started;
    const { inputTokens, outputTokens, costUsd } = this.usage;
    this.logger.log(
      `chat run=${this.runId} model=${this.model} catalog=${this.meta.catalogId} stop=${stopReason} turns=${this.turns.length} tools=${this.toolCalls} in=${inputTokens} out=${outputTokens} cost=${costUsd === null ? 'unknown' : costUsd.toFixed(5)} ms=${ms}`,
    );
    await this.write(() =>
      this.sink!.finish({
        runId: this.runId,
        model: this.model,
        stopReason,
        ok: stopReason === 'end_turn',
        text,
        output: null,
        error,
        // The thread already holds the transcript.
        messages: [],
        turns: this.turns,
        usage: this.usage,
        toolCalls: this.toolCalls,
        ms,
      }),
    );
  }

  private async write(action: () => Promise<void>) {
    if (!this.recording) return;
    try {
      await action();
    } catch (error) {
      this.recording = false;
      this.logger.warn(
        `chat run ${this.runId} not recorded: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
