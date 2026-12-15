import { z } from "zod";

/**
 * The Watcher's findings on a paper run (`apps/api/types/strategy-watch.ts`),
 * parsed before the page trusts them. A finding may carry a change the user
 * applies with a tap; the server checks it again when it is applied.
 */

const value = z.union([z.number(), z.string()]);

const proposalSchema = z.object({
  params: z.array(z.object({ name: z.string(), label: z.string(), from: value.nullable(), to: value })),
  limits: z.object({ from: z.array(z.string()), to: z.array(z.string()) }).nullable(),
  reason: z.string(),
});

const findingSchema = z.object({
  id: z.string(),
  kind: z.string(),
  status: z.enum(["open", "dismissed", "applied", "resolved"]),
  facts: z.record(z.string(), z.union([z.number(), z.string(), z.null()])),
  note: z.string(),
  noteModel: z.string(),
  proposal: proposalSchema.nullable(),
  openedAt: z.string(),
});

export type RunFinding = z.infer<typeof findingSchema>;
export type FindingProposal = z.infer<typeof proposalSchema>;

export const parseFindings = (body: unknown): RunFinding[] =>
  z.object({ findings: z.array(findingSchema) }).parse(body).findings;

export const parseFinding = (body: unknown): RunFinding =>
  z.object({ finding: findingSchema }).parse(body).finding;

/** Plain "from → to" lines for a proposed change: settings first, then each limit that changes. */
export function proposalLines(p: FindingProposal): string[] {
  const params = p.params.map((c) => `${c.label}: ${c.from ?? "—"} → ${c.to}`);
  const limits: string[] = [];
  p.limits?.to.forEach((after, i) => {
    const before = p.limits!.from[i] ?? ""; // forEach index: from and to list the same limits in order
    if (after === before) return;
    const cut = after.indexOf(": ");
    limits.push(cut < 0 ? after : `${after.slice(0, cut)}: ${before.slice(cut + 2)} → ${after.slice(cut + 2)}`);
  });
  return [...params, ...limits];
}

/** The saved strategy test a monthly retest ran, when the finding came from one. */
export const retestId = (f: RunFinding): string | null =>
  f.kind === "drift" && typeof f.facts.testId === "string" ? f.facts.testId : null;

/** True when the agent wrote the note rather than the template. */
export const writtenByAgent = (f: RunFinding) => f.noteModel !== "template";
