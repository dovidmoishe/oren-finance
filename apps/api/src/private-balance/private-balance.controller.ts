import { Body, Controller, Get, Header, Param, Post } from '@nestjs/common';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { WalletAddressPipe } from '../common/pipes/wallet-address.pipe';
import { PrivateAddService, type PrivateAddInput } from './private-add.service';
import { PrivateBalanceService } from './private-balance.service';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';

class LinkPrivateAccountDto {
  @IsString() @MinLength(32) @MaxLength(44) wallet!: string;
  @IsString() @MinLength(1) @MaxLength(1024) message!: string;
  @IsString() @MinLength(1) @MaxLength(88) signature!: string;
}

class PrepareAddDto implements PrivateAddInput {
  @IsString() @MinLength(32) @MaxLength(44) wallet!: string;
  @IsString() @MinLength(1) @MaxLength(20) amount!: string;
  @IsUUID('4') requestId!: string;
}

@Controller('private-balance')
export class PrivateBalanceController {
  constructor(
    private readonly privateBalance: PrivateBalanceService,
    private readonly adds: PrivateAddService,
  ) {}

  @Get('status/:wallet')
  @Header('Cache-Control', 'no-store')
  status(
    @CurrentSession() session: AuthSession,
    @Param('wallet', WalletAddressPipe) wallet: string,
  ) {
    return this.privateBalance.status(session, wallet);
  }

  @Post('link')
  @Header('Cache-Control', 'no-store')
  link(
    @CurrentSession() session: AuthSession,
    @Body() body: LinkPrivateAccountDto,
  ) {
    return this.privateBalance.link(session, body.wallet, {
      message: body.message,
      signature: body.signature,
    });
  }

  /** Step one of adding money; the shared approval endpoints do the rest. */
  @Post('add/prepare')
  @Header('Cache-Control', 'no-store')
  prepareAdd(
    @CurrentSession() session: AuthSession,
    @Body() body: PrepareAddDto,
  ) {
    return this.adds.prepare(session, body);
  }
}
