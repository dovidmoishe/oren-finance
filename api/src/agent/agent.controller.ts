import { Type } from 'class-transformer';
import {
  Body,
  Controller,
  Get,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import type { Request, Response } from 'express';
import type {
  GetAgentThreadMessagesResponse,
  PostAgentMessageRequest,
  PostAgentMessageResponse,
} from '../../types/api';
import type { AgentPage } from '../../types/agent';
import { AgentService, type VerifiedAgentCaller } from './agent.service';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { AgentUsageLimit } from '../common/rate-limit';
import { AgentModelService } from './models/agent-models.service';

/** Keeps each turn's model input bounded; the app composer enforces the same cap. */
export const AGENT_MESSAGE_MAX_LENGTH = 4_000;

const AGENT_PAGES: AgentPage[] = [
  'dashboard',
  'calendar',
  'leaderboard',
  'markets',
  'explore',
  'stock',
  'vault',
  'activity',
];

class AgentPageContextDto {
  @IsIn(AGENT_PAGES)
  page!: AgentPage;

  @IsOptional()
  @IsString()
  @MinLength(1)
  assetId?: string;
}

class AgentMessageDto implements PostAgentMessageRequest {
  @IsString()
  @MinLength(1)
  walletAddress!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  threadId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(AGENT_MESSAGE_MAX_LENGTH)
  message!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => AgentPageContextDto)
  context?: AgentPageContextDto;

  /** Chat model catalog id; checked against the enabled catalog, never sent on as a model name. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  model?: string;

  /** Run id of the agent the user tagged; the service checks it is theirs. */
  @IsOptional()
  @IsUUID()
  agentId?: string;
}

class AgentHistoryQueryDto {
  @IsString()
  @MinLength(1)
  walletAddress!: string;
}

@Controller('agent')
export class AgentController {
  constructor(
    private readonly agent: AgentService,
    private readonly usage: AgentUsageLimit = new AgentUsageLimit(),
    @Optional() private readonly models?: AgentModelService,
  ) {}

  @Post('message')
  message(
    @CurrentSession() session: AuthSession,
    @Body() body: AgentMessageDto,
  ): Promise<PostAgentMessageResponse> {
    session.requireWallet(body.walletAddress);
    return this.admit(session, body).then((admitted) =>
      this.agent.message(admitted, appCaller(session)),
    );
  }

  /**
   * Resolves the chat model (an unknown or disabled id is a 400) and spends
   * its weight from the wallet's daily allowance, before any reply starts.
   */
  private async admit(
    session: AuthSession,
    body: AgentMessageDto,
    response?: Response,
  ): Promise<AgentMessageDto> {
    if (!this.models) {
      this.usage.assertAllowed(body.walletAddress, response);
      return body;
    }
    const entry = await this.models.resolve(session.userId, body.model);
    this.usage.assertAllowed(body.walletAddress, response, entry.weight);
    return { ...body, model: entry.id };
  }

  @Post('message/stream')
  async streamMessage(
    @CurrentSession() session: AuthSession,
    @Body() body: AgentMessageDto,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    session.requireWallet(body.walletAddress);
    const admitted = await this.admit(session, body, response);
    response.status(200);
    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders();
    response.write(': connected\n\n');

    const abortController = new AbortController();
    const onClose = () => abortController.abort();
    response.on('close', onClose);
    request.on('aborted', onClose);
    const keepAlive = setInterval(() => {
      if (!response.writableEnded && !response.destroyed) {
        response.write(': keepalive\n\n');
      }
    }, 15_000);

    try {
      for await (const event of this.agent.streamMessage(
        admitted,
        abortController.signal,
        appCaller(session),
      )) {
        if (response.writableEnded || response.destroyed) break;
        response.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    } finally {
      clearInterval(keepAlive);
      response.off('close', onClose);
      request.off('aborted', onClose);
      if (!response.writableEnded && !response.destroyed) response.end();
    }
  }

  @Get('threads/:threadId/messages')
  getThreadMessages(
    @CurrentSession() session: AuthSession,
    @Param('threadId') threadId: string,
    @Query() query: AgentHistoryQueryDto,
  ): Promise<GetAgentThreadMessagesResponse> {
    session.requireWallet(query.walletAddress);
    return this.agent.getThreadMessages(threadId, query.walletAddress);
  }
}

/** The session already proved the wallet is the caller's own. */
function appCaller(session: AuthSession): VerifiedAgentCaller {
  return { userId: session.userId, email: session.email, surface: 'app' };
}
