import type { FactoryProvider } from '@nestjs/common';
import { APP_ENV, DRIZZLE } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import type { Database } from '../database/database.provider';
import {
  createMcpOAuthRuntime,
  type McpOAuthRuntime,
} from '../mcp-auth/oauth-runtime';

/** The MCP OAuth server, or null when MCP_OAUTH_ENABLED is off. */
export const MCP_OAUTH_RUNTIME = Symbol('MCP_OAUTH_RUNTIME');
export type McpOAuth = McpOAuthRuntime | null;

/** Partial configuration throws here, so a misconfigured server fails at boot. */
export const mcpOAuthRuntimeProvider: FactoryProvider<Promise<McpOAuth>> = {
  provide: MCP_OAUTH_RUNTIME,
  inject: [DRIZZLE, APP_ENV],
  useFactory: async (db: Database, env: AppEnv) =>
    (await createMcpOAuthRuntime(db, env)) ?? null,
};
