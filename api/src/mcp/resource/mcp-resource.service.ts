import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AgentService } from '../../agent/agent.service';
import { AgentModelService } from '../../agent/models/agent-models.service';
import {
  AgentUsageLimit,
  clientIp,
  SlidingWindowLimiter,
} from '../../common/rate-limit';
import {
  handleMcpAgentRequest,
  type McpAgentDeps,
} from '../../mcp-auth/mcp-agent';
import {
  handleMcpRequest,
  requireMcpAccess,
  type McpResourceDeps,
} from '../../mcp-auth/mcp-resource';
import { mcpClientKind } from '../../mcp-auth/oauth-runtime';
import { errorName } from '../http/reply';
import { McpOAuthDisabledError } from '../mcp-oauth-enabled.guard';
import { McpSettings } from '../mcp-settings';
import {
  MCP_RESOURCE_DEPS,
  type McpResourceDepsOrNull,
} from './mcp-resource-deps.provider';

/** Answers 429 with Retry-After when the caller is over its per-minute cap. */
function overLimit(
  limiter: SlidingWindowLimiter,
  req: Request,
  res: Response,
): boolean {
  const retryAfter = limiter.hit(clientIp(req));
  if (!retryAfter) return false;
  res.setHeader('Retry-After', String(retryAfter));
  res.sendStatus(429);
  return true;
}

/**
 * The MCP resource server: POST /mcp (tools) and POST /mcp/agent (the Oren
 * Terminal's hosted agent). Both authenticate with an MCP OAuth access token
 * and write their own responses, including the agent's SSE stream.
 */
@Injectable()
export class McpResourceService {
  private readonly logger = new Logger(McpResourceService.name);
  private readonly mcpRequests = new SlidingWindowLimiter(120, 60_000);
  private readonly agentRequests = new SlidingWindowLimiter(30, 60_000);

  constructor(
    @Inject(MCP_RESOURCE_DEPS) private readonly resource: McpResourceDepsOrNull,
    private readonly settings: McpSettings,
    private readonly agent: AgentService,
    // One daily allowance per wallet across the app and the terminal.
    private readonly usage: AgentUsageLimit,
    // The terminal chats on the user's saved model and spends its weight.
    @Optional() private readonly models?: AgentModelService,
  ) {}

  private get deps(): McpResourceDeps {
    if (!this.resource) throw new McpOAuthDisabledError();
    return this.resource;
  }

  /** RFC 9728 metadata for the MCP resource. */
  protectedResourceMetadata() {
    const { oauth } = this.deps;
    return {
      resource: oauth.resource,
      authorization_servers: [oauth.issuer],
      scopes_supported: [
        'oren.read',
        'oren.trade.prepare',
        ...(this.settings.tradesEnabled ? ['oren.trade.execute'] : []),
        'oren.agent',
      ],
    };
  }

  private agentDeps(): McpAgentDeps {
    const deps = this.deps;
    const { oauth } = deps;
    return {
      appOrigin: oauth.appOrigin,
      resourceMetadataUrl: `${oauth.issuer.replace(/\/oauth$/, '')}/.well-known/oauth-protected-resource/mcp`,
      access: (req: Request) => requireMcpAccess(req, deps),
      clientKind: async (clientId: string) =>
        mcpClientKind(
          (await oauth.provider.Client.find(clientId))?.redirectUris,
        ),
      agent: this.agent,
      usage: this.usage,
      ...(this.models ? { models: this.models } : {}),
    };
  }

  async handleTools(req: Request, res: Response): Promise<void> {
    if (overLimit(this.mcpRequests, req, res)) return;
    try {
      await handleMcpRequest(req, res, this.deps);
    } catch (error) {
      this.logger.error({ msg: 'MCP request failed', error: errorName(error) });
      if (!res.headersSent) res.sendStatus(500);
    }
  }

  async handleAgent(req: Request, res: Response): Promise<void> {
    if (overLimit(this.agentRequests, req, res)) return;
    try {
      await handleMcpAgentRequest(req, res, this.agentDeps());
    } catch (error) {
      this.logger.error({
        msg: 'MCP agent request failed',
        error: errorName(error),
      });
      if (!res.headersSent) res.sendStatus(500);
      else if (!res.writableEnded) res.end();
    }
  }
}
