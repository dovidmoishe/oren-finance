import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxDate,
  Min,
  MinLength,
} from 'class-validator';
import type {
  GetVaultsResponse,
  PostConfirmLockRequest,
  PostConfirmLockResponse,
  PostConfirmUnlockRequest,
  PostConfirmUnlockResponse,
  PostPrepareLockRequest,
  PostPrepareLockResponse,
  PostPrepareUnlockRequest,
  PostPrepareUnlockResponse,
} from '../../types/api';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { VaultService } from './vault.service';
import { latestUnlockAt, UNLOCK_TOO_FAR_MESSAGE } from './vault-limits';

export class PrepareLockDto implements PostPrepareLockRequest {
  @IsIn(['lock'])
  action!: 'lock';

  @IsString()
  @MinLength(32)
  wallet!: string;

  @IsString()
  @MinLength(1)
  asset!: string;

  @IsOptional()
  @IsString()
  assetId?: string;

  @IsOptional()
  @IsString()
  mint?: string;

  @IsNumber()
  @Min(0.000001)
  amount!: number;

  @Type(() => Date)
  @IsDate()
  // The vault program rejects unlock times more than ten years out.
  @MaxDate(() => latestUnlockAt(), { message: UNLOCK_TOO_FAR_MESSAGE })
  unlockAt!: Date;
}

class PrepareUnlockDto implements PostPrepareUnlockRequest {
  @IsIn(['unlock'])
  action!: 'unlock';

  @IsString()
  @MinLength(32)
  wallet!: string;

  @IsString()
  @MinLength(32)
  lockAddress!: string;
}

class ConfirmLockDto implements PostConfirmLockRequest {
  @IsString()
  @MinLength(32)
  wallet!: string;

  @IsString()
  @MinLength(1)
  signature!: string;

  @IsString()
  @MinLength(32)
  lockAddress!: string;

  @IsString()
  @MinLength(32)
  mint!: string;

  @IsOptional()
  @IsString()
  assetId?: string;

  @IsOptional()
  @IsString()
  ticker?: string;

  @IsNumber()
  @Min(0.000001)
  amount!: number;

  @Type(() => Date)
  @IsDate()
  unlockAt!: Date;
}

class ConfirmUnlockDto implements PostConfirmUnlockRequest {
  @IsString()
  @MinLength(32)
  wallet!: string;

  @IsString()
  @MinLength(1)
  signature!: string;

  @IsString()
  @MinLength(32)
  lockAddress!: string;
}

@Controller('vaults')
export class VaultController {
  constructor(private readonly vault: VaultService) {}

  /** `:wallet` stays in the URL for compatibility; it must be the caller's own. */
  @Get(':wallet')
  list(
    @CurrentSession() session: AuthSession,
    @Param('wallet') wallet: string,
  ): Promise<GetVaultsResponse> {
    return this.vault.listVaults(session.requireWallet(wallet));
  }

  @Post('prepare-lock')
  prepareLock(
    @CurrentSession() session: AuthSession,
    @Body() body: PrepareLockDto,
  ): Promise<PostPrepareLockResponse> {
    session.requireWallet(body.wallet);
    return this.vault.prepareLock(body);
  }

  @Post('prepare-unlock')
  prepareUnlock(
    @CurrentSession() session: AuthSession,
    @Body() body: PrepareUnlockDto,
  ): Promise<PostPrepareUnlockResponse> {
    session.requireWallet(body.wallet);
    return this.vault.prepareUnlock(body);
  }

  @Post('confirm-lock')
  confirmLock(
    @CurrentSession() session: AuthSession,
    @Body() body: ConfirmLockDto,
  ): Promise<PostConfirmLockResponse> {
    session.requireWallet(body.wallet);
    return this.vault.confirmLock(body);
  }

  @Post('confirm-unlock')
  confirmUnlock(
    @CurrentSession() session: AuthSession,
    @Body() body: ConfirmUnlockDto,
  ): Promise<PostConfirmUnlockResponse> {
    session.requireWallet(body.wallet);
    return this.vault.confirmUnlock(body);
  }
}
