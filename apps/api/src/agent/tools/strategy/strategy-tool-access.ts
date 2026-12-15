import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../../../config/constants';
import type { AppEnv } from '../../../config/env.schema';
import type { DripCaller } from '../../../drip/drip-access';
import { strategiesEnabledFor } from '../../../strategies/enabled';
import type { AgentToolContext } from '../agent-tool';

/**
 * Strategy tools are offered only when strategies are on for the signed-in
 * caller. The owner is the verified user from the session, the same key
 * `/me/strategies` uses; model arguments never choose it.
 */
@Injectable()
export class StrategyToolAccess {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  available(caller: DripCaller): boolean {
    return strategiesEnabledFor(this.env, caller.userId);
  }

  isTester(caller: DripCaller): boolean {
    const id = caller.userId?.trim();
    return !!id && this.env.STRATEGY_USERS.includes(id);
  }

  owner(context: AgentToolContext): string {
    const owner = context.userId?.trim();
    if (!owner || !strategiesEnabledFor(this.env, owner))
      throw new ForbiddenException('Sign in to use strategies.');
    return owner;
  }
}

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Plain-language rule for every strategy tool reply the model reads. */
export const NO_CLAIMS =
  'Describe the rules and their trade-offs only. Never say or imply the strategy will make money or beat the market.';
