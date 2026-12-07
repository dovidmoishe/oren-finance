import { Body, Controller, Get, Header, Param, Post } from '@nestjs/common';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { WithdrawalService, type WithdrawalInput } from './withdrawal.service';
import { WalletAddressPipe } from '../common/pipes/wallet-address.pipe';
import { WithdrawalStocksService } from './withdrawal-stocks.service';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';

class PrepareWithdrawalDto implements WithdrawalInput {
  @IsString() @MinLength(32) @MaxLength(44) wallet!: string;
  @IsString() @MinLength(32) @MaxLength(44) recipient!: string;
  @IsIn(['USDC', 'SOL', 'STOCK']) asset!: 'USDC' | 'SOL' | 'STOCK';
  @IsOptional() @IsString() @MinLength(32) @MaxLength(44) mint?: string;
  @IsString() @MinLength(1) @MaxLength(30) amount!: string;
  @IsUUID('4') requestId!: string;
}

@Controller('execution/withdrawals')
export class WithdrawalController {
  constructor(
    private readonly withdrawals: WithdrawalService,
    private readonly stocks: WithdrawalStocksService,
  ) {}

  @Get('stocks/:wallet')
  @Header('Cache-Control', 'no-store')
  holdings(
    @CurrentSession() session: AuthSession,
    @Param('wallet', WalletAddressPipe) wallet: string,
  ) {
    return this.stocks.list(session.requireWallet(wallet));
  }

  @Post('prepare')
  @Header('Cache-Control', 'no-store')
  prepare(
    @CurrentSession() session: AuthSession,
    @Body() body: PrepareWithdrawalDto,
  ) {
    return this.withdrawals.prepare(session, body);
  }
}
