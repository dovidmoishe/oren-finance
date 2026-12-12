import type { FactoryProvider } from '@nestjs/common';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import type { McpPlaybooks } from '../../mcp-auth/tools/playbooks/playbook-access';
import { strategiesEnabledFor } from '../../strategies/enabled';
import { PaperRunStarter } from '../../strategies/paper-run-starter';
import { StrategyDraftService } from '../../strategies/strategy-drafts.service';
import { StrategyRunStore } from '../../strategies/strategy-runs.store';
import { StrategyTestService } from '../../strategies/strategy-tests.service';
import { StrategyTestStore } from '../../strategies/strategy-tests.store';
import { StrategyVersionStore } from '../../strategies/strategy-versions.store';
import { StrategyWatchStore } from '../../strategies/strategy-watch.store';

/** Playbooks and paper agents for MCP tools, gated like the app's strategy routes. */
export const MCP_PLAYBOOKS = Symbol('MCP_PLAYBOOKS');

export const mcpPlaybooksProvider: FactoryProvider<McpPlaybooks> = {
  provide: MCP_PLAYBOOKS,
  inject: [
    APP_ENV,
    StrategyVersionStore,
    StrategyRunStore,
    PaperRunStarter,
    StrategyDraftService,
    StrategyTestService,
    StrategyTestStore,
    StrategyWatchStore,
  ],
  useFactory: (
    env: AppEnv,
    versions: StrategyVersionStore,
    runs: StrategyRunStore,
    starter: PaperRunStarter,
    drafts: StrategyDraftService,
    tests: StrategyTestService,
    testRecords: StrategyTestStore,
    watch: StrategyWatchStore,
  ): McpPlaybooks => ({
    enabledFor: (userId) => strategiesEnabledFor(env, userId),
    versions,
    runs,
    starter,
    drafts,
    tests,
    testRecords,
    watch,
  }),
};
