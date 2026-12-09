import { Inject, Module } from '@nestjs/common';
import { APP_ENV, DRIZZLE } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import type { Database } from '../database/database.provider';
import { cencori, fetchCencoriPrices } from './cencori';
import { PostgresRunSink } from './recorder';

/**
 * Models for Oren's agent loop and the Postgres run record. `MODELS` is null
 * without a Cencori key. One factory per process, so every model shares the
 * project's rate limiter.
 */
export const AGENT_MODELS = Symbol('AGENT_MODELS');
export type AgentModels = ReturnType<typeof cencori> | null;
export const InjectAgentModels = () => Inject(AGENT_MODELS);

@Module({
  providers: [
    {
      provide: AGENT_MODELS,
      useFactory: async (env: AppEnv): Promise<AgentModels> => {
        if (!env.CENCORI_API_KEY?.trim()) return null;
        // Without prices cost is unknown and USD budgets cannot hold; start anyway.
        // Bounded, so a slow catalog cannot hold up boot.
        const prices = await fetchCencoriPrices((url, init) =>
          fetch(url, { ...init, signal: AbortSignal.timeout(5_000) }),
        ).catch(() => ({}));
        return cencori({
          apiKey: env.CENCORI_API_KEY,
          baseURL: env.CENCORI_BASE_URL,
          prices,
        });
      },
      inject: [APP_ENV],
    },
    {
      provide: PostgresRunSink,
      useFactory: (db: Database) => new PostgresRunSink(db),
      inject: [DRIZZLE],
    },
  ],
  exports: [AGENT_MODELS, PostgresRunSink],
})
export class AgentLoopModule {}
