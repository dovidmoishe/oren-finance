import { z } from 'zod';
import { runAgent, type AgentOptions } from './loop';
import { defineTool, type Tool } from './tools';

/**
 * A whole agent as one tool: the parent hands it a task, it runs its own loop
 * with its own tools and limits, and only its final answer comes back. Its
 * usage counts against the parent's budget, it stops when the parent is
 * cancelled, and its run id is derived from the parent's for the record.
 */
export function subagentTool(options: {
  name: string;
  description: string;
  /** Everything but the prompt, signal and run id. */
  agent: Omit<AgentOptions, 'prompt' | 'messages' | 'signal' | 'runId'>;
  readOnly?: boolean;
  timeoutMs?: number;
}): Tool<{ task: string }> {
  return defineTool({
    name: options.name,
    description: options.description,
    readOnly: options.readOnly ?? true,
    timeoutMs: options.timeoutMs ?? 300_000,
    input: z.object({
      task: z
        .string()
        .min(1)
        .describe('The task, with everything the agent needs to know.'),
    }),
    async run({ task }, ctx) {
      const result = await runAgent({
        ...options.agent,
        prompt: task,
        signal: ctx.signal,
        runId: `${ctx.runId}/${options.name}-${ctx.turn}`,
      });
      ctx.addUsage(result.usage);
      const answer =
        result.output !== null
          ? JSON.stringify(result.output)
          : result.text || '(no answer)';
      return result.ok
        ? answer
        : {
            content: `The ${options.name} agent stopped (${result.stopReason}: ${result.error}). Partial answer: ${answer}`,
            isError: true,
          };
    },
  });
}
