import type { Database } from '../../database/database.provider';
import { McpConnectionRepository } from './mcp-connection.repository';
import { McpGrantRepository } from './mcp-grant.repository';
import { McpIntentRepository } from './mcp-intent.repository';

/** The MCP repositories over a test double shaped like drizzle's query builder. */
export function mcpRepositoriesFor(db: unknown) {
  // Specs pass a partial fake that implements only the chains they exercise.
  const database = db as Database;
  return {
    connections: new McpConnectionRepository(database),
    grants: new McpGrantRepository(database),
    intents: new McpIntentRepository(database),
  };
}
