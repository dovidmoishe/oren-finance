import { Injectable } from '@nestjs/common';
import type { Params } from '../../types/strategies';
import { TokensStrategyMarket } from './market';
import { StrategyRunStore } from './strategy-runs.store';

export interface StartPaperRunInput {
  versionId: string;
  assets: string[];
  params?: Params;
  /** Parsed and bounded by `parseLimits` in the store. */
  limits?: unknown;
  name?: string;
}

/**
 * Starts an agent: a paper run of one playbook version. The app route and
 * MCP clients both start agents here, so they refuse the same things.
 */
@Injectable()
export class PaperRunStarter {
  constructor(
    private readonly store: StrategyRunStore,
    private readonly market: TokensStrategyMarket,
  ) {}

  async start(ownerId: string, input: StartPaperRunInput) {
    const assets = [...new Set(input.assets.map((a) => a.toUpperCase()))];
    // Refuse foreign versions and full slots before spending provider calls.
    await this.store.assertCanStart(ownerId, input.versionId, 'paper');
    const refs = await this.market.resolve(assets);
    return this.store.startRun({
      ownerId,
      versionId: input.versionId,
      mode: 'paper',
      assets,
      params: input.params,
      limits: input.limits,
      refs,
      name: input.name,
    });
  }
}
