import {
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../../auth/public.decorator';
import { PreviewAllowed } from '../../common/preview.guard';
import { status, writeReply } from '../http/reply';
import { McpOAuthEnabledGuard } from '../mcp-oauth-enabled.guard';
import { MCP_OAUTH_RUNTIME, type McpOAuth } from '../mcp-oauth.provider';
import { OAuthConnectionsService } from './oauth-connections.service';

/**
 * Public: the settings page calls these with the user's Privy token, which the
 * service verifies (`requireMcpUser`) so the routes keep their plain 401/503
 * replies. Connections are listed and revoked for that user only.
 */
@Public()
@PreviewAllowed()
@UseGuards(McpOAuthEnabledGuard)
@Controller('oauth/connections')
export class OAuthConnectionsController {
  constructor(
    private readonly connections: OAuthConnectionsService,
    @Inject(MCP_OAUTH_RUNTIME) private readonly oauth: McpOAuth,
  ) {}

  @Get()
  async list(
    @Headers('authorization') authorization: string | undefined,
    @Res() res: Response,
  ) {
    writeReply(res, await this.connections.list(authorization));
  }

  /** Only the Oren app may revoke, so a missing Origin is refused too. */
  @Post(':grantId/revoke')
  async revoke(
    @Param('grantId') grantId: string,
    @Headers('authorization') authorization: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Res() res: Response,
  ) {
    writeReply(
      res,
      origin !== this.oauth?.appOrigin
        ? status(403)
        : await this.connections.revoke(grantId, authorization),
    );
  }
}
