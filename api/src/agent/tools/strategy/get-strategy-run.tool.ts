import { BadRequestException, Injectable } from '@nestjs/common';
import { agentRecord } from '../../../strategies/playbook-views';
import { StrategyRunStore } from '../../../strategies/strategy-runs.store';
import { StrategyVersionStore } from '../../../strategies/strategy-versions.store';
import { StrategyTestStore } from '../../../strategies/strategy-tests.store';
import { StrategyWatchStore } from '../../../strategies/strategy-watch.store';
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
    `Get one of the user's agents (a paper run of a strategy): status, params, limits, its recent decisions, each with the explanation Oren recorded when it happened, the Watcher's open findings (what needs the user's attention, with any change already proposed), and the latest Try on history tests of its playbook (replays of past prices with paper money, not live runs), each with its window, result and trades. Quote those explanations; do not invent reasons. Read-only. ${NO_CLAIMS}`,
    { runId: stringSchema },
  );

  constructor(
    private readonly access: StrategyToolAccess,
    private readonly runs: StrategyRunStore,
    private readonly versions: StrategyVersionStore,
    private readonly watch: StrategyWatchStore,
    private readonly tests: StrategyTestStore,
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
    const [events, card, findings, tests] = await Promise.all([
      this.runs.events(runId, ownerId, RECENT_EVENTS),
      this.versions.card(run.versionId, ownerId),
      this.watch.open(runId),
      this.tests.list(ownerId, run.versionId, RECENT_TESTS),
    ]);
    const output = agentRecord({ run, card, events, findings, tests });
    return { output };
  }
}
