import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { McpOAuthRuntime } from '../mcp-auth/oauth-runtime';
import { MCP_OAUTH_RUNTIME, type McpOAuth } from './mcp-oauth.provider';

/** A route that needs MCP OAuth ran while it is off. The guard prevents this. */
export class McpOAuthDisabledError extends Error {
  constructor() {
    super('MCP OAuth is not enabled');
    this.name = 'McpOAuthDisabledError';
  }
}

export function requireOAuth(oauth: McpOAuth): McpOAuthRuntime {
  if (!oauth) throw new McpOAuthDisabledError();
  return oauth;
}

/**
 * With MCP OAuth off these routes do not exist. Answer exactly as Nest does
 * for an unknown route, so turning the feature off looks the same as before.
 */
@Injectable()
export class McpOAuthEnabledGuard implements CanActivate {
  constructor(@Inject(MCP_OAUTH_RUNTIME) private readonly oauth: McpOAuth) {}

  canActivate(context: ExecutionContext): boolean {
    if (this.oauth) return true;
    const request = context.switchToHttp().getRequest<Request>();
    throw new NotFoundException(
      `Cannot ${request.method} ${request.originalUrl}`,
    );
  }
}
