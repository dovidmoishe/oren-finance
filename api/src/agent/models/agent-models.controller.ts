import { Body, Controller, Get, Header, Put, Query } from '@nestjs/common';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { AuthSession } from '../../auth/auth-session';
import { CurrentSession } from '../../auth/current-session.decorator';
import {
  AgentModelService,
  type AgentModelsResponse,
} from './agent-models.service';

class AgentModelsQueryDto {
  /** The wallet whose daily allowance to report. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  walletAddress?: string;
}

class AgentModelPreferenceDto {
  /** A catalog id from GET /agent/models, never a provider model name. */
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  model!: string;
}

@Controller()
export class AgentModelsController {
  constructor(private readonly models: AgentModelService) {}

  @Get('agent/models')
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentSession() session: AuthSession,
    @Query() query: AgentModelsQueryDto,
  ): Promise<AgentModelsResponse> {
    if (query.walletAddress) session.requireWallet(query.walletAddress);
    return this.models.overview(session.userId, query.walletAddress);
  }

  // Saves a chat setting only; it moves no money, so previews allow it.
  @Put('me/agent-model')
  @Header('Cache-Control', 'private, no-store')
  save(
    @CurrentSession() session: AuthSession,
    @Body() body: AgentModelPreferenceDto,
  ): Promise<AgentModelsResponse> {
    return this.models.savePreference(session.userId, body.model);
  }
}
