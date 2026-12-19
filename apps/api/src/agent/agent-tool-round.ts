import { BadRequestException } from '@nestjs/common';
import type {
  AgentArtifact,
  AgentStreamEvent,
  AgentToolActivity,
} from '../../types/agent';
import type { GrowthRecorder } from '../admin/reporting/growth-recorder.service';
import type {
  AgentMessage as LoopMessage,
  ToolCall,
  ToolRecord,
} from '../agent-loop/types';
import { toolFailurePayload } from '../execution/simulation-reason';
import {
  parseArguments,
  throwIfAborted,
  toolMessage,
  toolRecord,
  type TurnEvents,
} from './agent-turn';
import type { AgentRepository } from './agent.repository';
import type {
  AgentToolContext,
  AgentToolRegistry,
  AgentToolResult,
} from './tools/agent-tool.registry';
import type { AgentTool } from './tools/agent-tool';
import { asRecord } from './tools/tool-input';

/** What a turn collects from its tool calls, shared across rounds. */
export interface TurnToolState {
  messages: LoopMessage[];
  activities: AgentToolActivity[];
  artifacts: AgentArtifact[];
  companySources: NonNullable<AgentToolResult['companySources']>;
}

export interface ToolRoundDeps {
  tools: AgentToolRegistry;
  /** The caller's own tools; they are always allowed and run before the registry is asked. */
  extraTools?: ReadonlyMap<string, AgentTool>;
  repository: AgentRepository;
  growth?: GrowthRecorder;
  /** False for tools a surface (the terminal) may not run. */
  allows: (toolName: string) => boolean;
}

/**
 * Runs one round of the model's tool calls in order: each is recorded in the
 * thread, reported as started then completed or failed, and its output goes
 * back to the model. A failure is the model's to read, not the turn's end.
 * Returns the records for the run log.
 */
export async function* runToolCalls(
  deps: ToolRoundDeps,
  calls: ToolCall[],
  caller: AgentToolContext,
  threadId: string,
  state: TurnToolState,
  events: TurnEvents,
  signal?: AbortSignal,
): AsyncGenerator<AgentStreamEvent, ToolRecord[]> {
  const records: ToolRecord[] = [];
  for (const call of calls) {
    throwIfAborted(signal);
    const { name: toolName, id: callId } = call;
    const started = Date.now();
    const own = deps.extraTools?.get(toolName);
    const running =
      own?.activity.running ?? deps.tools.activityLabel(toolName, 'running');
    const activity: AgentToolActivity = {
      callId,
      toolName,
      label: running,
      status: 'running',
    };
    state.activities.push(activity);
    yield events.next({
      type: 'tool_started',
      callId,
      toolName,
      label: running,
    });

    let args: unknown = {};
    let output: string;
    try {
      if (!own && !deps.allows(toolName))
        throw new BadRequestException(
          `${toolName} is only available in the Oren app`,
        );
      args = parseArguments(call.arguments);
      const result = own
        ? await own.execute(asRecord(args), caller)
        : await deps.tools.dispatch(toolName, args, caller);
      recordResearch(deps, toolName, caller, callId);
      await deps.repository.insertMessage({
        threadId,
        role: 'tool',
        content: JSON.stringify(result.output),
        toolName,
        toolPayload: args,
      });
      if (result.artifact) state.artifacts.push(result.artifact);
      if (result.companySources)
        state.companySources.push(...result.companySources);
      activity.status = 'completed';
      activity.label =
        own?.activity.done ?? deps.tools.activityLabel(toolName, 'completed');
      yield events.next({
        type: 'tool_completed',
        callId,
        toolName,
        label: activity.label,
        artifact: result.artifact,
      });
      output = JSON.stringify(result.modelOutput ?? result.output);
      records.push(toolRecord(call, args, started, output, false));
    } catch (error) {
      const payload = toolFailurePayload(error);
      await deps.repository.insertMessage({
        threadId,
        role: 'tool',
        content: JSON.stringify(payload),
        toolName,
        toolPayload: { failed: true },
      });
      activity.status = 'failed';
      activity.error = payload.error;
      yield events.next({
        type: 'tool_failed',
        callId,
        toolName,
        label: running,
        error: payload.error,
      });
      output = JSON.stringify(payload);
      records.push(toolRecord(call, args, started, output, true));
    }
    state.messages.push(toolMessage(call, output));
  }
  return records;
}

/** Growth reporting counts each in-app research brief once, by its call. */
function recordResearch(
  deps: ToolRoundDeps,
  toolName: string,
  caller: AgentToolContext,
  callId: string,
) {
  if (toolName !== 'getStockResearch' || !caller.userId) return;
  void deps.growth?.recordResearch({
    accountId: caller.userId,
    sourceId: `in_app:${caller.userId}:${callId}`,
    lane: 'in_app',
    tool: 'getStockResearch',
  });
}
