import { BUILTINS, MARKET_SWITCH } from '../../builtin';
import { StrategySandbox, type LoadedStrategy } from '../../sandbox';
import {
  type Arm,
  type RulesDecision,
  buildSchedule,
  buyAndHoldArm,
  cashArm,
  equalWeightArm,
  orenRulesArm,
} from './arms';
import {
  type Dataset,
  type Window,
  canonicalJson,
  decisionAt,
  openAt,
  datasetHash,
  sha256,
} from './dataset';
import { injectionCoverage } from './coverage';
import { syntheticDataset } from './synthetic';
import { type LeakageCheck, PointInTime, leakageChecks } from './point-in-time';
import { type PortfolioRun, runPortfolio } from './portfolio';
import {
  COST_SCENARIOS,
  EXECUTION_RULES,
  PROTOCOL,
  PROTOCOL_HASH,
} from './protocol';
import { type PairedComparison, pairedComparison } from './stats';
import { type RunSummary, equityCurve, round, summarizeRun } from './summary';

export { syntheticDataset } from './synthetic';
export type { Dataset } from './dataset';
export type { Arm, Decide, DecisionInput } from './arms';
export { PROTOCOL, PROTOCOL_HASH } from './protocol';

type WindowId = 'dev' | 'holdout';

export interface PortfolioBaselinesReport {
  schema: 'oren-bench-portfolio-baselines/v1';
  dataset: {
    id: string;
    sha256: string;
    source: Dataset['source'];
    publicFixtures: string;
    sessions: number;
    firstSession: string;
    lastSession: string;
    assets: string[];
    windows: Dataset['windows'];
    injections: ReturnType<typeof injectionCoverage>;
  };
  protocol: typeof PROTOCOL & { sha256: string };
  orenRules: {
    builtin: 'market-switch';
    strategySha256: string;
    asset: string;
  };
  arms: { id: string; description: string }[];
  methodology: string[];
  runs: RunSummary[];
  comparisons: ({
    window: WindowId;
    scenario: string;
    a: string;
    b: string;
  } & PairedComparison)[];
  costSensitivity: {
    window: WindowId;
    arm: string;
    baseReturnPct: number;
    stressReturnPct: number;
    baseCostUsdcRaw: string;
    stressCostUsdcRaw: string;
  }[];
  rulesActivity: {
    window: WindowId;
    decisions: number;
    sessionsInvestedPct: number;
    targetChanges: number;
  }[];
  leakage: LeakageCheck[];
  limitations: string[];
}

const METHODOLOGY = [
  'Every arm starts each window with the same USDC, decides on the same sessions from the same point-in-time view, and fills against the same opening token quotes with the same fill rules and costs.',
  'Windows are chronological and independent: development, then holdout. Sessions before the development window are history only. Sessions from the sealed forward date cannot be read.',
  'Decisions read closes only once published, first prints until a revision is published, split adjustments only once announced, and a universe that keeps delisted assets until the delisting is known.',
  'Orders skip, and are recorded with a reason, on a missing quote, a halted market, no route, a future quote, a quote older than 10 minutes, a quoted spread above 150 bps, or a quote mid different from the synthetic opening print. Size beyond quoted depth is left unfilled and recorded.',
  'Costs are half the quoted spread on each side, a 5 bps fee and a fixed fee per fill. The stress scenario doubles all three on identical decisions.',
  'Comparisons pair the Oren rules with each baseline by session date within a window and report a moving-block bootstrap interval of the mean daily log-return difference, the paired day and month counts, and months ahead. No interval is given below the protocol’s minimum sample.',
  'Each run’s cash and shares are rebuilt from its ledger and corporate events to confirm nothing went unrecorded.',
];

const LIMITATIONS = [
  'The dataset is synthetic. Its returns describe a generated path, not any real market, asset or Oren result, and must not be quoted as performance.',
  'No public point-in-time token quote history is committed to the repo; the cached Tiingo history the gates use is licensed and stays out of the repo, so it is not used here.',
  'One seeded path. The bootstrap covers sampling within this path, not uncertainty in how the path was generated or in other market histories.',
  'Daily clock only: no intraday latency, queueing or market impact beyond a hard depth cap; quotes are treated as executable at their stated depth.',
  'An unfilled or skipped order waits for the next decision; buy-and-hold and Oren rules re-decide every session, equal weight only monthly.',
  'Holdings are marked at the last close less half the quoted spread; the final equity is not net of fees to exit.',
  'Taxes, network fee funding, token mint and redemption, depegs and custody risk are not modelled.',
  'Model challengers, repeated trials and agent configurations are outside this report.',
];

async function withStrategy<T>(
  run: (strategy: LoadedStrategy) => T,
): Promise<T> {
  const sandbox = await StrategySandbox.create();
  try {
    return run(sandbox.load(MARKET_SWITCH));
  } finally {
    sandbox.dispose();
  }
}

/** The same dataset with every price after `after` halved and its revisions dropped. */
function perturbedAfter(ds: Dataset, after: string): Dataset {
  const copy = structuredClone(ds);
  for (const bars of Object.values(copy.bars))
    for (const b of bars)
      if (b.date > after)
        Object.assign(b, {
          open: b.open >> 1,
          high: b.high >> 1,
          low: b.low >> 1,
          close: b.close >> 1,
        });
  for (const book of Object.values(copy.quotes))
    for (const [date, q] of Object.entries(book)) if (date > after) q.mid >>= 1;
  const at = decisionAt(after);
  copy.revisions = copy.revisions.filter((r) => r.availableAt <= at);
  copy.news = copy.news.filter((n) => n.availableAt <= at);
  copy.splits = copy.splits.filter((s) => s.availableAt <= at);
  copy.listings = copy.listings.filter((l) => openAt(l.listedFrom) <= at);
  for (const l of copy.listings)
    if (l.delisting && l.delisting.availableAt > at) delete l.delisting;
  return copy;
}

/**
 * The rules' decisions in a window must not change when everything after
 * the window changes: the direct test that nothing later leaked in.
 */
function futureInvariance(
  ds: Dataset,
  strategy: LoadedStrategy,
  id: WindowId,
  window: Window,
): LeakageCheck {
  const decisions = (data: Dataset) => {
    const view = new PointInTime(data);
    return canonicalJson([
      ...buildSchedule(orenRulesArm(strategy, data.index), view, window),
      ...buildSchedule(equalWeightArm, view, window),
      ...data.sessions
        .filter((d) => d >= window.from && d <= window.to)
        .map((d) => {
          const t = decisionAt(d);
          return [
            view.news(t),
            view.universe(t).map((asset) => [asset, view.closes(asset, t)]),
          ];
        }),
    ]);
  };
  const same = decisions(ds) === decisions(perturbedAfter(ds, window.to));
  return {
    id: `future_invariance_${id}`,
    pass: same,
    detail: same
      ? `Rules, equal weights, visible closes and news in ${id} stayed identical after removing later events and halving later prices`
      : `Earlier decisions or observations changed in ${id}`,
  };
}

function compareRuns(
  windowId: WindowId,
  scenario: string,
  reference: PortfolioRun,
  other: PortfolioRun,
  a: string,
  b: string,
) {
  return {
    window: windowId,
    scenario,
    a,
    b,
    ...pairedComparison(equityCurve(reference), equityCurve(other), {
      ...PROTOCOL.bootstrap,
      minPairedDays: PROTOCOL.minPairedDays,
      minBlocks: PROTOCOL.minBlocks,
    }),
  };
}

/**
 * Cash, buy-and-hold, equal weight and Oren's approved rules on matched
 * capital, sessions, quotes and costs, over a development and a holdout
 * window of a frozen dataset, offline. Returns plain JSON: every amount is
 * a string of base units or a display number, never a bigint.
 */
export async function portfolioBaselines(
  options: { dataset?: Dataset } = {},
): Promise<PortfolioBaselinesReport> {
  const ds = options.dataset ?? syntheticDataset();
  return withStrategy((strategy) => {
    const view = new PointInTime(ds);
    const capital = BigInt(PROTOCOL.capitalUsdcRaw);
    const windows: [WindowId, Window][] = [
      ['dev', ds.windows.dev],
      ['holdout', ds.windows.holdout],
    ];
    const armsFor = (record: RulesDecision[]): Arm[] => [
      cashArm,
      buyAndHoldArm(ds.index),
      equalWeightArm,
      orenRulesArm(strategy, ds.index, {}, record),
    ];
    const runs: RunSummary[] = [];
    const baseRuns: PortfolioRun[] = [];
    const comparisons: PortfolioBaselinesReport['comparisons'] = [];
    const costSensitivity: PortfolioBaselinesReport['costSensitivity'] = [];
    const rulesActivity: PortfolioBaselinesReport['rulesActivity'] = [];
    let armList: Arm[] = [];

    for (const [windowId, window] of windows) {
      const record: RulesDecision[] = [];
      armList = armsFor(record);
      const schedules = armList.map((arm) => ({
        arm,
        schedule: buildSchedule(arm, view, window),
      }));
      const byScenario = COST_SCENARIOS.map((scenario) => ({
        scenario,
        runs: schedules.map(({ arm, schedule }) => ({
          arm: arm.id,
          run: runPortfolio(
            ds,
            window,
            schedule,
            scenario,
            EXECUTION_RULES,
            capital,
          ),
        })),
      }));
      const summaries = byScenario.flatMap(({ runs: r }) =>
        r.map((x) => summarizeRun(x.arm, windowId, x.run)),
      );
      runs.push(...summaries);
      for (const { scenario, runs: r } of byScenario)
        if (scenario.id === 'base') baseRuns.push(...r.map((x) => x.run));
      for (const { scenario, runs: r } of byScenario) {
        const reference = r.find((x) => x.arm === PROTOCOL.reference);
        if (!reference) continue;
        for (const other of r.filter((x) => x.arm !== PROTOCOL.reference))
          comparisons.push(
            compareRuns(
              windowId,
              scenario.id,
              reference.run,
              other.run,
              reference.arm,
              other.arm,
            ),
          );
      }
      for (const arm of armList) {
        const pick = (id: string) =>
          summaries.find((s) => s.arm === arm.id && s.scenario === id);
        const base = pick('base');
        const stress = pick('stress_2x');
        if (base && stress)
          costSensitivity.push({
            window: windowId,
            arm: arm.id,
            baseReturnPct: base.returnPct,
            stressReturnPct: stress.returnPct,
            baseCostUsdcRaw: base.costUsdcRaw,
            stressCostUsdcRaw: stress.costUsdcRaw,
          });
      }
      const invested = record.filter((d) =>
        Object.values(d.targets).some((w) => w > 0),
      ).length;
      rulesActivity.push({
        window: windowId,
        decisions: record.length,
        sessionsInvestedPct: record.length
          ? round((100 * invested) / record.length, 2)
          : 0,
        targetChanges: record.filter(
          (d, i) =>
            i > 0 &&
            canonicalJson(d.targets) !== canonicalJson(record[i - 1].targets),
        ).length,
      });
    }

    return {
      schema: 'oren-bench-portfolio-baselines/v1',
      dataset: {
        id: ds.id,
        sha256: datasetHash(ds),
        source: ds.source,
        publicFixtures:
          ds.source.kind === 'synthetic'
            ? 'None used: no public point-in-time token quote history is committed to the repo.'
            : 'Public fixture as described in source.',
        sessions: ds.sessions.length,
        firstSession: ds.sessions[0],
        lastSession: ds.sessions[ds.sessions.length - 1],
        assets: ds.assets,
        windows: ds.windows,
        injections: injectionCoverage(ds, baseRuns),
      },
      protocol: { ...PROTOCOL, sha256: PROTOCOL_HASH },
      orenRules: {
        builtin: 'market-switch',
        strategySha256: sha256(BUILTINS['market-switch'].source),
        asset: ds.index,
      },
      arms: armList.map((a) => ({ id: a.id, description: a.description })),
      methodology: METHODOLOGY,
      runs,
      comparisons,
      costSensitivity,
      rulesActivity,
      leakage: [
        ...leakageChecks(ds),
        ...windows.map(([id, w]) => futureInvariance(ds, strategy, id, w)),
      ],
      limitations: LIMITATIONS,
    };
  });
}
