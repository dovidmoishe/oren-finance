import { BadRequestException, Injectable } from '@nestjs/common';
import { priceModeOf, runPriceSources } from '../../../strategies/price-modes';
import { describeLimits } from '../../../strategies/limits';
import { StrategyRunStore } from '../../../strategies/strategy-runs.store';
import { StrategyVersionStore } from '../../../strategies/strategy-versions.store';
import { StrategyTestStore } from '../../../strategies/strategy-tests.store';
import { StrategyWatchStore } from '../../../strategies/strategy-watch.store';
import { StrategyWhatIfStore } from '../../../strategies/strategy-what-if.store';
import { whatIfRecords } from '../../../strategies/what-if';
import { agentTestRecords } from '../../../strategies/test-records';
import {
  paperBookSummary,
  skipFacts,
  tradeRecord,
} from '../../../strategies/trade-record';
import type { DripCaller } from '../../../drip/drip-access';
import {
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { required } from '../tool-input';
import { NO_CLAIMS, StrategyToolAccess, UUID } from './strategy-tool-access';

const RECENT_EVENTS = 20;
/** Latest "Try on history" tests of the agent's playbook kept in its records. */
const RECENT_TESTS = 5;
/** Newest trades kept in the records, each with its result. */
const RECENT_TRADES = 20;
/** Newest trades and skipped orders listed with their what-if; the summary covers all of them. */
const RECENT_WHAT_IFS = 20;

@Injectable()
export class GetStrategyRunTool implements AgentTool {
  readonly name = 'getStrategyRun';
  readonly activity = {
    running: 'Checking your agent',
    done: 'Checked your agent',
  };
  readonly terminalSafe = true;
  readonly definition = tool(
    this.name,
    `Get one of the user's agents (a paper run of a strategy): status, params, limits, its recent decisions, each with the explanation Oren recorded when it happened, its paper money (start, latest value, cash, costs), each holding with what it cost and is worth at the last close it decided on, its trades newest first with what each sale made or lost, the Watcher's open findings (what needs the user's attention, with any change already proposed), and the latest Try on history tests of its playbook (replays of past prices with paper money, not live runs), each with its window, result and trades, and whatIfs: how each trade and skipped order compares with doing the opposite at daily closes 5, 20 and 60 sessions later, with totals by kind. Quote those explanations; do not invent reasons. Read-only. ${NO_CLAIMS}`,
    { runId: stringSchema },
  );

  constructor(
    private readonly access: StrategyToolAccess,
    private readonly runs: StrategyRunStore,
    private readonly versions: StrategyVersionStore,
    private readonly watch: StrategyWatchStore,
    private readonly tests: StrategyTestStore,
    private readonly whatIfs: StrategyWhatIfStore,
  ) {}

  availableFor(caller: DripCaller): boolean {
    return this.access.available(caller);
  }

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const ownerId = this.access.owner(context);
    const runId = required(input, 'runId');
    if (!UUID.test(runId))
      throw new BadRequestException('runId must be a run id');
    const run = await this.runs.getRun(runId, ownerId);
    const [events, fills, card, findings, tests, whatIfs] = await Promise.all([
      this.runs.events(runId, ownerId, RECENT_EVENTS),
      this.runs.fills(runId, ownerId),
      this.versions.card(run.versionId, ownerId),
      this.watch.open(runId),
      this.tests.list(ownerId, run.versionId, RECENT_TESTS),
      this.whatIfs.forRun(runId, ownerId),
    ]);
    const inputs = run.book?.lastDecisionInputs;
    const current =
      inputs && inputs.at === run.lastDecisionAt?.toISOString() ? inputs : null;
    const record = run.book
      ? tradeRecord({
          ...fills,
          book: run.book,
          refs: run.refs,
          prices: current?.prices ?? null,
          limit: RECENT_TRADES,
        })
      : null;
    const output = {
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
      lastDecisionInputs: current,
      paperBook: run.book
        ? {
            ...paperBookSummary(run.book),
            realizedUsd: record?.realizedUsd ?? null,
          }
        : null,
      holdings: record?.holdings ?? [],
      trades: record?.trades ?? [],
      moreTrades: record?.moreTrades ?? 0,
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
        ...(e.type === 'skip' ? skipFacts(e.payload) : {}),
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
      whatIfs: whatIfRecords(whatIfs, RECENT_WHAT_IFS),
    };
    return { output };
  }
}
