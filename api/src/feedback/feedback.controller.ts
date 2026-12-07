import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
} from '@nestjs/common';
import { IsIn, IsOptional, IsString } from 'class-validator';
import {
  FEEDBACK_KINDS,
  type FeedbackKind,
  type FeedbackTicketInput,
} from '../../types/feedback';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { FeedbackService } from './feedback.service';

/** Shape only; `parseFeedback` trims and enforces the length limits. */
class SubmitFeedbackDto implements FeedbackTicketInput {
  @IsIn(FEEDBACK_KINDS, { message: 'Choose feedback, a bug, or support' })
  kind!: FeedbackKind;

  @IsString()
  subject!: string;

  @IsString()
  message!: string;

  @IsOptional()
  @IsString()
  page?: string;
}

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Post()
  submit(
    @CurrentSession() session: AuthSession,
    @Query('walletAddress') walletAddress: string,
    @Body() body: SubmitFeedbackDto,
  ) {
    return this.feedback.submit(
      session.research(requiredWallet(walletAddress)),
      body,
    );
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  list(
    @CurrentSession() session: AuthSession,
    @Query('walletAddress') walletAddress: string,
  ) {
    return this.feedback.list(
      session.research(requiredWallet(walletAddress)).userId,
    );
  }
}

function requiredWallet(value: string | undefined): string {
  if (typeof value !== 'string' || !value.trim())
    throw new BadRequestException('walletAddress is required');
  return value.trim();
}
