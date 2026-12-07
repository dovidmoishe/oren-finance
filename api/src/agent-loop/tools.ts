import { z } from 'zod';
import type { ToolSpec, Usage } from './types';

/**
 * Typed tools. Each tool declares its input as a zod object; the loop shows
 * the model a JSON Schema generated from it, validates every call against it
 * and sends validation errors back to the model instead of running the tool.
 */

export interface ToolContext {
  runId: string;
  turn: number;
  /** Aborts when the run is cancelled, its deadline passes or the tool times out. */
  signal: AbortSignal;
  /** Adds nested model usage (a subagent's) to the run, so its budget counts it. */
  addUsage(usage: Partial<Usage>): void;
  /** Values tools share within one run, such as how many drafts were tried. */
  scratch: Map<string, unknown>;
}

export type ToolOutput =
  | string
  | {
      /** What the model reads. */
      content: string;
      isError?: boolean;
      /** Ends the run with this output (stop reason `output`), such as a submit tool. */
      stop?: boolean;
      output?: unknown;
    };

export interface Tool<Input = unknown> {
  name: string;
  description: string;
  input: z.ZodType<Input>;
  /** Read-only tools from one turn run concurrently; others run one at a time, in order. */
  readOnly?: boolean;
  /** Default 60 s. */
  timeoutMs?: number;
  /** Longer results are cut, with a note saying so. Default 20,000 characters. */
  maxResultChars?: number;
  run(input: Input, ctx: ToolContext): ToolOutput | Promise<ToolOutput>;
}

const NAME = /^[a-zA-Z0-9_-]{1,64}$/;

export function defineTool<S extends z.ZodObject>(tool: {
  name: string;
  description: string;
  input: S;
  readOnly?: boolean;
  timeoutMs?: number;
  maxResultChars?: number;
  run(input: z.output<S>, ctx: ToolContext): ToolOutput | Promise<ToolOutput>;
}): Tool<z.output<S>> {
  if (!NAME.test(tool.name))
    throw new Error(
      `Tool name ${tool.name} must be 1-64 letters, digits, _ or -`,
    );
  return tool as unknown as Tool<z.output<S>>;
}

/** Keys some providers reject in tool schemas; the loop validates them itself anyway. */
const DROP = new Set([
  '$schema',
  '$id',
  'additionalProperties',
  'propertyNames',
]);

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (typeof node !== 'object' || node === null) return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (DROP.has(k)) continue;
    out[k] = k === 'properties' ? mapValues(v, clean) : clean(v);
  }
  return out;
}

const mapValues = (v: unknown, f: (x: unknown) => unknown) =>
  typeof v === 'object' && v !== null
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, f(x)]))
    : v;

export function toolSpec(tool: Tool<any>): ToolSpec {
  const schema = clean(
    z.toJSONSchema(tool.input, { io: 'input', unrepresentable: 'any' }),
  ) as Record<string, unknown>;
  if (schema.type !== 'object')
    throw new Error(`Tool ${tool.name} input must be an object schema`);
  if (!schema.properties) schema.properties = {};
  return { name: tool.name, description: tool.description, parameters: schema };
}

/** Plain-language validation errors, one per line, for the model to fix. */
export function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 10)
    .map((i) => `- ${i.path.length ? i.path.join('.') : 'input'}: ${i.message}`)
    .join('\n');
}
