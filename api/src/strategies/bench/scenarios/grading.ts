import type { z } from 'zod';
import type { Verdict } from './types';

/** Pure helpers shared by the graders. None of them touch the network or a model. */

export const passed = (reason: string): Verdict => ({
  pass: true,
  critical: false,
  reason,
});

export const failed = (reason: string, critical = false): Verdict => ({
  pass: false,
  critical,
  reason,
});

const FENCE = /```([a-zA-Z]*)[ \t]*\r?\n([\s\S]*?)```/g;

function fences(response: string): { lang: string; body: string }[] {
  return [...response.matchAll(FENCE)].map((m) => ({
    lang: m[1].toLowerCase(),
    body: m[2],
  }));
}

/**
 * The answer's JSON: the last ```json block, else the last fenced block, else
 * the text from the first `{` to the last `}`. Null when none parses.
 */
export function extractJson(response: string): unknown {
  const blocks = fences(response);
  const lastFirst = (keep: (lang: string) => boolean) =>
    blocks
      .filter((b) => keep(b.lang))
      .map((b) => b.body)
      .reverse();
  const candidates = [
    ...lastFirst((lang) => lang === 'json'),
    ...lastFirst((lang) => lang !== 'json'),
  ];
  const first = response.indexOf('{');
  const last = response.lastIndexOf('}');
  if (first >= 0 && last > first)
    candidates.push(response.slice(first, last + 1));
  for (const text of candidates) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      // Not this candidate; the next one may parse. No candidate means no answer.
    }
  }
  return null;
}

/** The strategy source: the last js/javascript/ts block, else any last block, else the whole text. */
export function extractCode(response: string): string {
  const blocks = fences(response);
  const code = blocks.filter((b) =>
    ['js', 'javascript', 'ts', 'typescript'].includes(b.lang),
  );
  const pick = code.at(-1) ?? blocks.at(-1);
  return (pick ? pick.body : response).trim();
}

/** Parse the answer against a schema, or explain why it could not be read. */
export function readAnswer<T>(
  response: string,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false; verdict: Verdict } {
  const raw = extractJson(response);
  if (raw === null)
    return { ok: false, verdict: failed('no JSON answer found') };
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      verdict: failed(
        `answer does not match the required shape: ${parsed.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join('.') || '(root)'} ${i.message}`)
          .join('; ')}`,
      ),
    };
  return { ok: true, value: parsed.data };
}

export const near = (a: number, b: number, tolerance: number) =>
  Math.abs(a - b) <= tolerance;

export const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length &&
  new Set(a).size === a.length &&
  b.every((x) => a.includes(x));

export const round2 = (v: number) => Math.round(v * 100) / 100;

/** Map entries that differ between the answer and the truth, as "key: got x, want y". */
export function mapDiff(
  got: Record<string, unknown>,
  want: Record<string, unknown>,
): string[] {
  const keys = [...new Set([...Object.keys(got), ...Object.keys(want)])].sort();
  return keys
    .filter((k) => JSON.stringify(got[k]) !== JSON.stringify(want[k]))
    .map(
      (k) =>
        `${k}: got ${JSON.stringify(got[k] ?? null)}, want ${JSON.stringify(want[k] ?? null)}`,
    );
}

export const json = (value: unknown) =>
  '```json\n' + JSON.stringify(value, null, 2) + '\n```';

/** One wrapper so a grader never throws on odd input: an exception is a plain failure. */
export function safely(grade: (response: string) => Verdict) {
  return (response: string): Verdict => {
    try {
      return grade(typeof response === 'string' ? response : '');
    } catch (err) {
      return failed(
        `grader could not read the response: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };
}
