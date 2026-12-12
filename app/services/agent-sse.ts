import { z } from 'zod';
import type { AgentStreamEvent } from '../types/agent';

// Validate frame envelopes here. The service normalizes individual artifact payloads.
const text = z.string();
const artifact = z.object({ type: text, data: z.nonoptional(z.unknown()) });
const artifacts = z.array(artifact).optional();
const message = z.object({
  id: text, role: z.enum(['user', 'assistant']), content: text, createdAt: text, artifacts,
});
const tool = { callId: text, toolName: text };
const envelope = z.intersection(
  z.object({ turnId: text, sequence: z.int(), timestamp: text }),
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('assistant_delta'), delta: text }),
    z.object({ type: z.literal('assistant_reset') }),
    z.object({ type: z.literal('tool_started'), ...tool }),
    z.object({ type: z.literal('tool_completed'), ...tool, artifact: artifact.optional() }),
    z.object({ type: z.literal('tool_failed'), ...tool, error: text }),
    z.object({ type: z.literal('turn_started'), threadId: text, message }),
    z.object({ type: z.literal('turn_completed'), threadId: text, message, artifacts }),
    z.object({ type: z.literal('turn_failed'), error: z.object({ code: text, message: text, retryable: z.boolean() }) }),
  ]),
);

function validFrame(value: unknown): value is AgentStreamEvent {
  return envelope.safeParse(value).success;
}

/** Parse complete SSE frames and retain any arbitrary partial frame suffix. */
export function parseAgentSseChunk(
  previousBuffer: string,
  chunk: string,
  final = false,
): { buffer: string; events: AgentStreamEvent[] } {
  let buffer = `${previousBuffer}${chunk}`
    .replaceAll('\r\n', '\n')
    .replace(/\r(?!$)/g, '\n');
  if (final) buffer = buffer.replaceAll('\r', '\n');

  const frames: string[] = [];
  let boundary = buffer.indexOf('\n\n');
  while (boundary >= 0) {
    frames.push(buffer.slice(0, boundary));
    buffer = buffer.slice(boundary + 2);
    boundary = buffer.indexOf('\n\n');
  }
  if (final && buffer.trim()) {
    frames.push(buffer);
    buffer = '';
  }

  const events = frames.flatMap((frame) => {
    const data = frame
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (!data) return [];
    try {
      const event: unknown = JSON.parse(data);
      if (validFrame(event)) return [event];
    } catch {
      // A broken frame must not discard adjacent events or log chat content.
    }
    console.warn('Skipped malformed agent stream frame');
    return [];
  });

  return { buffer, events };
}
