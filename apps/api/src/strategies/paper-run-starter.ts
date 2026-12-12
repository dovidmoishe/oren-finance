import { BadRequestException, Injectable } from '@nestjs/common';
import type { Params, PriceMode } from '../../types/strategies';
import { PriceSourceError, StrategyPriceSources } from './price-sources';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyTestStore } from './strategy-tests.store';
import { compareSources } from './test-records';

export interface StartPaperRunInput {
  versionId: string;
  assets: string[];
  params?: Params;
  /** Parsed and bounded by `parseLimits` in the store. */
  limits?: unknown;
  name?: string;
  /** How the agent's daily closes are priced, fixed for its life. Default `stock`. */
  priceMode?: PriceMode;
  /** Require the same price series as this completed test of the user's playbook. */
  sourceTestId?: string;
}

/**
 * Starts an agent: a paper run of one playbook version. The app route and
 * MCP clients both start agents here, so they refuse the same things.
 */
@Injectable()
export class PaperRunStarter {
  constructor(
    private readonly store: StrategyRunStore,
    private readonly prices: StrategyPriceSources,
    private readonly tests: StrategyTestStore,
  ) {}

  async start(ownerId: string, input: StartPaperRunInput) {
    const assets = [...new Set(input.assets.map((a) => a.toUpperCase()))];
    // Refuse foreign versions and full slots before spending provider calls.
    await this.store.assertCanStart(ownerId, input.versionId, 'paper');
    const refs = await this.prices
      .forRun(assets, input.priceMode ?? 'stock', new Date())
      .catch((e: unknown) => {
        if (e instanceof PriceSourceError)
          throw new BadRequestException(e.message);
        throw e;
      });
    if (input.sourceTestId) {
      const test = await this.tests.get(input.sourceTestId, ownerId);
      if (
        test.versionId !== input.versionId ||
        test.status !== 'done' ||
        !test.result ||
        !compareSources(test.result.sources, assets, refs)
      ) {
        throw new BadRequestException(
          'The prices no longer match this test. Try the playbook on history again before starting.',
        );
      }
    }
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
