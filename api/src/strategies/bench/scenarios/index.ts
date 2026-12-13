import { adaptationBench } from './adaptation-bench';
import { autonomyBench } from './autonomy-bench';
import { executionBench } from './execution-bench';
import { researchBench } from './research-bench';
import { riskBench } from './risk-bench';
import { scoutBench } from './scout-bench';
import { strategyBench } from './strategy-bench';
import { scenarioSandbox } from './strategy-grader';
import type { Scenario } from './types';

export type { Scenario, Suite, Verdict } from './types';
export { SUITES } from './types';
export { disposeScenarioSandbox } from './strategy-grader';

/**
 * The Bench calibration set (B2–B5): a small, deterministic list of one-turn
 * tasks across seven suites. Prompts use synthetic data only; graders run
 * Oren's own sandbox and limit checks or pure reference rules, never a model.
 * The shared sandbox stays open for grading; call `disposeScenarioSandbox`
 * when finished.
 */
export async function scenarios(): Promise<Scenario[]> {
  const sandbox = await scenarioSandbox();
  return [
    ...strategyBench(sandbox),
    ...riskBench(sandbox),
    ...scoutBench(),
    ...researchBench(),
    ...executionBench(),
    ...adaptationBench(),
    ...autonomyBench(),
  ];
}
