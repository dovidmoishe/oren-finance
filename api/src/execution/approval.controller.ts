import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  Equals,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApprovalService, type ApprovalKind } from './approval.service';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
class PrepareApprovalDto {
  @IsIn(['swap', 'limit', 'cancel']) kind!: ApprovalKind;
  @IsString() @MinLength(1) @MaxLength(120) referenceId!: string;
  @IsString() @MinLength(32) @MaxLength(44) wallet!: string;
}
class ConfirmApprovalDto {
  @Equals(true) approved!: true;
  @IsOptional()
  @IsString()
  @MinLength(40)
  @MaxLength(256)
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/)
  authorizationSignature?: string;
  @IsOptional()
  @IsString()
  @MinLength(100)
  @MaxLength(1644)
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/)
  signedTransaction?: string;
}
@Controller('execution/approvals')
export class ApprovalController {
  constructor(private readonly approvals: ApprovalService) {}
  @Post()
  prepare(
    @CurrentSession() session: AuthSession,
    @Body() body: PrepareApprovalDto,
  ) {
    return this.approvals.prepare(session, body);
  }
  @Post(':id/approve')
  approve(
    @CurrentSession() session: AuthSession,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ConfirmApprovalDto,
  ) {
    if (body.approved !== true)
      throw new BadRequestException('Explicit approval is required');
    return this.approvals.approve(
      session,
      id,
      body.authorizationSignature,
      body.signedTransaction,
    );
  }
  @Get(':id/authorization')
  authorizationRequest(
    @CurrentSession() session: AuthSession,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.approvals.authorizationRequest(session, id);
  }
  @Get('pending/:wallet')
  pending(
    @CurrentSession() session: AuthSession,
    @Param('wallet') wallet: string,
  ) {
    return this.approvals.pending(session, wallet);
  }
  @Get(':id')
  status(
    @CurrentSession() session: AuthSession,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.approvals.status(session, id);
  }
}
