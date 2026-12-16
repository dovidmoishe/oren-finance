import type { StrategyDraftView } from '../../types/strategy-drafts';
import { describeLimits } from './limits';
import { priceModeOf, runPriceSources } from './price-modes';
import type { StrategyRunStore } from './strategy-runs.store';
import type { TestRow } from './strategy-tests.store';
import type { StrategyVersionStore } from './strategy-versions.store';
import type { StrategyWatchStore } from './strategy-watch.store';
import { agentTestRecords } from './test-records';

type StrategyRow = Awaited<
  ReturnType<StrategyVersionStore['listStrategies']>
>[number];
type RunSummary = Awaited<ReturnType<StrategyRunStore['listRuns']>>[number];
type RunRow = Awaited<ReturnType<StrategyRunStore['getRun']>>;
type EventRow = Awaited<ReturnType<StrategyRunStore['events']>>[number];
type CardRow = Awaited<ReturnType<StrategyVersionStore['card']>>;
type FindingRow = Awaited<ReturnType<StrategyWatchStore['open']>>[number];

/** Recent drafts listed next to the playbooks, newest first. */
const RECENT_DRAFTS = 5;

/**
 * The user's playbooks (and Oren's built-ins), their agents and recent
 * drafts, as a model reads them. Chat and MCP clients get the same shape.
 */
export function playbookOverview(
  strategies: StrategyRow[],
  runs: RunSummary[],
  drafts: StrategyDraftView[],
) {
  return {
    strategies: strategies.map((s) => ({
      versionId: s.versionId,
      name: s.name,
      summary: s.summary,
      version: s.version,
      status: s.status,
      author: s.authorKind,
      model: s.model,
      changes: s.changes,
      defaultAssets: s.defaultAssets,
    })),
    runs: runs.map(agentSummary),
    drafts: drafts.slice(0, RECENT_DRAFTS).map((d) => ({
      draftId: d.id,
      status: d.status,
      thesis: d.thesis,
      reason: d.reason,
      versionId: d.versionId,
    })),
  };
}

/** One agent in a list: what it runs, its state and its latest action. */
export function agentSummary(r: RunSummary) {
  return {
    runId: r.id,
    name: r.name,
    strategyName: r.strategyName,
    version: r.version,
    mode: r.mode,
    assets: r.assets,
    status: r.status,
    holdReasons: r.holdReasons,
    openFindings: r.openFindings,
    latest: r.latest,
    valueUsd: r.valueUsd,
    startingUsd: r.startingUsd,
    lastDecisionAt: r.lastDecisionAt,
  };
}

/**
 * One agent in full: settings, recorded decisions with their explanations,
 * the Watcher's open findings and the latest history tests of its playbook.
 */
export function agentRecord(input: {
  run: RunRow;
  card: CardRow;
  events: EventRow[];
  findings: FindingRow[];
  tests: TestRow[];
}) {
  const { run, card, events, findings, tests } = input;
  const inputs = run.book?.lastDecisionInputs;
  return {
    runId: run.id,
    name: run.name ?? card.name,
    strategyName: card.name,
    versionId: run.versionId,
    mode: run.mode,
    status: run.status,
    holdReasons: run.holdReasons,
    assets: run.assets,
    priceMode: priceModeOf(run.refs),
    priceSources: run.refs ? runPriceSources(run.assets, run.refs) : [],
    lastDecisionInputs:
      inputs && inputs.at === run.lastDecisionAt?.toISOString() ? inputs : null,
    params: run.params,
    limits: describeLimits(run.limits),
    lastDecisionAt: run.lastDecisionAt,
    nextAt: run.nextAt,
    events: events.map((e) => ({
      at: e.at,
      type: e.type,
      explanation: e.explanation,
      ...(e.type === 'decision' && e.payload?.inputs
        ? { inputs: e.payload.inputs }
        : {}),
    })),
    findings: findings.map((f) => ({
      kind: f.kind,
      note: f.note,
      facts: f.facts,
      proposedChange: f.proposal
        ? { params: f.proposal.params, limits: f.proposal.limits }
        : null,
      openedAt: f.openedAt,
    })),
    historyTests: agentTestRecords(tests, run),
  };
}
