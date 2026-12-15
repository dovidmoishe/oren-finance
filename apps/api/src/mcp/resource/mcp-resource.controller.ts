import { Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../auth/public.decorator';
import { PreviewAllowed } from '../../common/preview.guard';
import { McpOAuthEnabledGuard } from '../mcp-oauth-enabled.guard';
import { McpResourceService } from './mcp-resource.service';

/**
 * Public: MCP clients authenticate with an MCP OAuth access token, checked in
 * `requireMcpAccess` against the live grant and wallet, not a Privy session.
 * A missing or stale token answers 401 with a WWW-Authenticate pointer to
 * the metadata below, which clients need before they can sign in at all.
 */
@Public()
@PreviewAllowed()
@UseGuards(McpOAuthEnabledGuard)
@Controller()
export class McpResourceController {
  constructor(private readonly resource: McpResourceService) {}

  @Get('.well-known/oauth-protected-resource/mcp')
  metadata(@Res() res: Response) {
    res.json(this.resource.protectedResourceMetadata());
  }

  @Post('mcp')
  tools(@Req() req: Request, @Res() res: Response) {
    return this.resource.handleTools(req, res);
  }

  /** Stateless server: no SSE stream to resume. */
  @Get('mcp')
  noStream(@Res() res: Response) {
    res.sendStatus(405);
  }

  @Post('mcp/agent')
  agent(@Req() req: Request, @Res() res: Response) {
    return this.resource.handleAgent(req, res);
  }
}
