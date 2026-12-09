import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../../../config/constants';
import type { AppEnv } from '../../../config/env.schema';
import type { DripCaller } from '../../../drip/drip-access';
import { strategiesEnabled } from '../../../strategies/enabled';
import type { AgentToolContext } from '../agent-tool';

/**
 * Strategy tools are offered only when strategies are on and the caller is
 * signed in. The owner is the verified user from the session, the same key
 * `/me/strategies` uses; model arguments never choose it.
 */
@Injectable()
export class StrategyToolAccess {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  available(caller: DripCaller): boolean {
    return strategiesEnabled(this.env) && Boolean(caller.userId?.trim());
  }

  owner(context: AgentToolContext): string {
    const owner = context.userId?.trim();
    if (!owner || !strategiesEnabled(this.env))
      throw new ForbiddenException('Sign in to use strategies.');
    return owner;
  }
}

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Plain-language rule for every strategy tool reply the model reads. */
export const NO_CLAIMS =
  'Describe the rules and their trade-offs only. Never say or imply the strategy will make money or beat the market.';
