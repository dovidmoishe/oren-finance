import {
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../auth/public.decorator';
import { PreviewAllowed } from '../../common/preview.guard';
import { status, writeReply } from '../http/reply';
import { McpOAuthEnabledGuard } from '../mcp-oauth-enabled.guard';
import { MCP_OAUTH_RUNTIME, type McpOAuth } from '../mcp-oauth.provider';
import { OAuthInteractionService } from './oauth-interaction.service';

/**
 * Public: the consent page holds no Oren session yet. The interaction is
 * identified by oidc-provider's signed cookie, and granting consent verifies
 * the user's Privy token in the service before any grant is saved.
 */
@Public()
@PreviewAllowed()
@UseGuards(McpOAuthEnabledGuard)
@Controller('oauth/interaction')
export class OAuthInteractionController {
  constructor(
    private readonly interactions: OAuthInteractionService,
    @Inject(MCP_OAUTH_RUNTIME) private readonly oauth: McpOAuth,
  ) {}

  @Get(':uid')
  async describe(
    @Param('uid') uid: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    writeReply(res, await this.interactions.describe(req, res, uid));
  }

  /** Only the Oren app may submit a decision, so a missing Origin is refused too. */
  @Post(':uid')
  async decide(
    @Param('uid') uid: string,
    @Headers('origin') origin: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    writeReply(
      res,
      origin !== this.oauth?.appOrigin
        ? status(403)
        : await this.interactions.decide(req, res, uid),
    );
  }
}
