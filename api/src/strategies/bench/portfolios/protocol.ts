import { PAPER_MODEL } from '../../../../types/paper';
import { canonicalJson, sha256 } from './dataset';
import type { CostScenario, ExecutionRules } from './execution';

/**
 * Fixed before any result is read: capital, clock, fill rules, cost
 * scenarios, the primary metric, minimum samples and the bootstrap. The
 * report carries this hash, so a later change to any of them is visible.
 */
export const PROTOCOL = {
  version: 'portfolio-baselines-v2',
  capitalUsdcRaw: PAPER_MODEL.startingUsdcRaw,
  clock:
    'Decide after each session close is published (close + 15 min); fill at the next session open against that session’s token quote.',
  execution: {
    quoteReference:
      'Opening print at or before fill, exact match on synthetic quotes',
    maxSpreadBps: 150,
    maxQuoteAgeMs: 10 * 60_000,
    bandBps: 200,
    minOrderUsdcRaw: '1000000',
  },
  costs: {
    feeBps: 5,
    fixedFeeUsdcRaw: PAPER_MODEL.fixedCostUsdcRaw,
    scenarios: [
      { id: 'base', multiplier: 1 },
      { id: 'stress_2x', multiplier: 2 },
    ],
  },
  primaryMetric:
    'Mean paired daily log-return difference, Oren rules minus baseline, with a moving-block bootstrap interval.',
  reference: 'oren_rules',
  minPairedDays: 120,
  minBlocks: 6,
  bootstrap: {
    blockLength: 21,
    resamples: 2000,
    seed: 20_311,
    confidence: 0.95,
  },
} as const;

export const PROTOCOL_HASH = sha256(canonicalJson(PROTOCOL));

export const EXECUTION_RULES: ExecutionRules = {
  maxSpreadBps: PROTOCOL.execution.maxSpreadBps,
  maxQuoteAgeMs: PROTOCOL.execution.maxQuoteAgeMs,
  bandBps: PROTOCOL.execution.bandBps,
  minOrderUsdcRaw: BigInt(PROTOCOL.execution.minOrderUsdcRaw),
};

export const COST_SCENARIOS: CostScenario[] = PROTOCOL.costs.scenarios.map(
  (s) => ({
    id: s.id,
    multiplier: s.multiplier,
    feeBps: PROTOCOL.costs.feeBps,
    fixedFeeUsdcRaw: BigInt(PROTOCOL.costs.fixedFeeUsdcRaw),
  }),
);
