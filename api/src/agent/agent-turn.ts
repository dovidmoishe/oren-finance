import { BadRequestException } from '@nestjs/common';
import type { AgentStreamEvent } from '../../types/agent';
import { ModelError } from '../agent-loop/errors';
import type {
  AgentMessage as LoopMessage,
  ToolCall,
  ToolRecord,
  ToolSpec,
} from '../agent-loop/types';
import type { ToolDefinition } from './tools/agent-tool';

type StampedFields = 'turnId' | 'sequence' | 'timestamp';

/** One stream event without the fields every event shares. */
export type TurnEventBody = AgentStreamEvent extends infer E
  ? E extends AgentStreamEvent
    ? Omit<E, StampedFields>
    : never
  : never;

/** Numbers a turn's events in order and stamps each with the turn and time. */
export class TurnEvents {
  private sequence = 0;

  constructor(readonly turnId: string) {}

  next(body: TurnEventBody): AgentStreamEvent {
    return {
      ...body,
      turnId: this.turnId,
      sequence: this.sequence++,
      timestamp: new Date(),
    };
  }
}

export function toToolSpec(definition: ToolDefinition): ToolSpec {
  return {
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    ...(definition.strict !== undefined ? { strict: definition.strict } : {}),
  };
}

export function parseArguments(args: unknown): unknown {
  if (typeof args !== 'string' || !args.trim()) return {};
  return JSON.parse(args);
}

export function toolMessage(call: ToolCall, content: string): LoopMessage {
  return { role: 'tool', toolCallId: call.id, name: call.name, content };
}

export function toolRecord(
  call: ToolCall,
  input: unknown,
  started: number,
  output: string,
  isError: boolean,
): ToolRecord {
  return {
    id: call.id,
    name: call.name,
    input,
    ms: Date.now() - started,
    isError,
    denied: false,
    resultChars: output.length,
  };
}

/** Gateway details go to the log; the user sees a plain reason. */
export function chatErrorMessage(error: unknown): string {
  if (error instanceof ModelError)
    return error.kind === 'budget_exceeded'
      ? 'This message reached its spending cap. Try narrowing the request.'
      : 'The model could not complete the response';
  return error instanceof Error ? error.message : String(error);
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'AbortedError')
  );
}

export function assertNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException(`${field} is required`);
  }
  return value.trim();
}
