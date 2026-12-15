import {
  Controller,
  Get,
  Headers,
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
import { Inject } from '@nestjs/common';
import { McpIntentService } from './mcp-intent.service';

/**
 * Public: the trade review page calls these with the user's Privy token, which
 * the service verifies (`requireMcpIdentity`) so the routes keep their 401/404
 * replies. Intents are looked up by that user and wallet only.
 */
@Public()
@PreviewAllowed()
@UseGuards(McpOAuthEnabledGuard)
@Controller('mcp/intents')
export class McpIntentController {
  constructor(
    private readonly intents: McpIntentService,
    @Inject(MCP_OAUTH_RUNTIME) private readonly oauth: McpOAuth,
  ) {}

  @Get(':id')
  async reviewDetails(
    @Param('id') id: string,
    @Headers('authorization') authorization: string | undefined,
    @Res() res: Response,
  ) {
    writeReply(res, await this.intents.reviewDetails(id, authorization));
  }

  /** Only the Oren app may bind an approval, so a missing Origin is refused too. */
  @Post(':id/approval/:approvalId')
  async bindApproval(
    @Param('id') id: string,
    @Param('approvalId') approvalId: string,
    @Headers('authorization') authorization: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Res() res: Response,
  ) {
    writeReply(
      res,
      origin !== this.oauth?.appOrigin
        ? status(403)
        : await this.intents.bindApproval(id, approvalId, authorization),
    );
  }
}
