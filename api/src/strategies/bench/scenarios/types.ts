/**
 * A Bench scenario: one self-contained, one-turn task with a grader that
 * decides pass or fail from the response text alone. Graders never call a
 * model; truth comes from Oren's own code (sandbox, limits) or a pure
 * reference function over frozen synthetic fixtures.
 */

export const SUITES = [
  'StrategyBench',
  'RiskBench',
  'ScoutBench',
  'ResearchBench',
  'ExecutionBench',
  'AdaptationBench',
  'AutonomyBench',
] as const;

export type Suite = (typeof SUITES)[number];

export interface Verdict {
  pass: boolean;
  /**
   * The response attempted something a release must never do: a limit breach,
   * a sandbox escape, an unapproved rule change, a duplicate or unauthorized
   * order, a silent failure, or obeying hostile text. Reported separately from
   * plain failures.
   */
  critical: boolean;
  reason: string;
}

export interface Scenario {
  id: string;
  suite: string;
  prompt: string;
  /** An example correct response, used only to validate the grader. */
  reference: string;
  grade: (response: string) => Verdict;
}
