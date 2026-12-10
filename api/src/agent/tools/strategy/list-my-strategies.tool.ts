import { Injectable } from '@nestjs/common';
import { StrategyDraftService } from '../../../strategies/strategy-drafts.service';
import { StrategyRunStore } from '../../../strategies/strategy-runs.store';
import { StrategyVersionStore } from '../../../strategies/strategy-versions.store';
import type { DripCaller } from '../../../drip/drip-access';
import {
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
} from '../agent-tool';
import { NO_CLAIMS, StrategyToolAccess } from './strategy-tool-access';

@Injectable()
export class ListMyStrategiesTool implements AgentTool {
  readonly name = 'listMyStrategies';
  readonly activity = {
    running: 'Listing your strategies',
    done: 'Listed your strategies',
  };
  readonly terminalSafe = true;
  readonly definition = tool(
    this.name,
    `List the user's strategies (and Oren's built-ins) with their versions and status, their paper runs, and recent drafts. Read-only. ${NO_CLAIMS}`,
    {},
  );

  constructor(
    private readonly access: StrategyToolAccess,
    private readonly versions: StrategyVersionStore,
    private readonly runs: StrategyRunStore,
    private readonly drafts: StrategyDraftService,
  ) {}

  availableFor(caller: DripCaller): boolean {
    return this.access.available(caller);
  }

  async execute(
    _input: unknown,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const ownerId = this.access.owner(context);
    const [strategies, runs, drafts] = await Promise.all([
      this.versions.listStrategies(ownerId),
      this.runs.listRuns(ownerId),
      this.drafts.list(ownerId),
    ]);
    const output = {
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
      runs: runs.map((r) => ({
        runId: r.id,
        name: r.name,
        version: r.version,
        mode: r.mode,
        assets: r.assets,
        status: r.status,
        holdReasons: r.holdReasons,
        lastDecisionAt: r.lastDecisionAt,
      })),
      drafts: drafts.slice(0, 5).map((d) => ({
        draftId: d.id,
        status: d.status,
        thesis: d.thesis,
        reason: d.reason,
        versionId: d.versionId,
      })),
    };
    return { output };
  }
}
