import { Controller, Get, Headers, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../../auth/public.decorator';
import { PreviewAllowed } from '../../common/preview.guard';
import { ParsedBody, type Parsed } from '../http/parsed-body.decorator';
import { bearerToken, writeReply } from '../http/reply';
import { McpOAuthEnabledGuard } from '../mcp-oauth-enabled.guard';
import {
  grantActionBody,
  ownerChallengeBody,
  prepareGrantBody,
} from './delegation.schemas';
import { McpDelegationService } from './mcp-delegation.service';

/**
 * Public: the settings page calls these with the user's Privy token, which the
 * service verifies itself (`requireMcpIdentity`, or an owner proof bound to
 * it) so each route keeps its own 401/400/409 replies. Every change of a
 * grant also needs the wallet's signature over the exact terms.
 */
@Public()
@PreviewAllowed()
@UseGuards(McpOAuthEnabledGuard)
@Controller('mcp/delegation')
export class McpDelegationController {
  constructor(private readonly delegation: McpDelegationService) {}

  @Get()
  async status(
    @Headers('authorization') authorization: string | undefined,
    @Res() res: Response,
  ) {
    writeReply(res, await this.delegation.status(authorization));
  }

  @Post('authorization')
  async ownerChallenge(
    @Headers('authorization') authorization: string | undefined,
    @ParsedBody(ownerChallengeBody) body: Parsed<typeof ownerChallengeBody>,
    @Res() res: Response,
  ) {
    writeReply(
      res,
      await this.delegation.ownerChallenge(bearerToken(authorization), body),
    );
  }

  @Post('prepare')
  async prepare(
    @Headers('authorization') authorization: string | undefined,
    @ParsedBody(prepareGrantBody) body: Parsed<typeof prepareGrantBody>,
    @Res() res: Response,
  ) {
    writeReply(
      res,
      await this.delegation.prepare(bearerToken(authorization), body),
    );
  }

  @Post('activate')
  async activate(
    @Headers('authorization') authorization: string | undefined,
    @ParsedBody(grantActionBody) body: Parsed<typeof grantActionBody>,
    @Res() res: Response,
  ) {
    writeReply(
      res,
      await this.delegation.activate(bearerToken(authorization), body),
    );
  }

  @Post('revoke')
  async revoke(
    @Headers('authorization') authorization: string | undefined,
    @ParsedBody(grantActionBody) body: Parsed<typeof grantActionBody>,
    @Res() res: Response,
  ) {
    writeReply(
      res,
      await this.delegation.revoke(bearerToken(authorization), body),
    );
  }
}
