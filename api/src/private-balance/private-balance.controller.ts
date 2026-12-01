import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Post,
} from '@nestjs/common';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { WalletAddressPipe } from '../common/pipes/wallet-address.pipe';
import { PrivateAddService, type PrivateAddInput } from './private-add.service';
import { PrivateBalanceService } from './private-balance.service';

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
    @Headers('authorization') auth: string | undefined,
    @Param('wallet', WalletAddressPipe) wallet: string,
  ) {
    return this.privateBalance.status(auth, wallet);
  }

  @Post('link')
  @Header('Cache-Control', 'no-store')
  link(
    @Headers('authorization') auth: string | undefined,
    @Body() body: LinkPrivateAccountDto,
  ) {
    return this.privateBalance.link(auth, body.wallet, {
      message: body.message,
      signature: body.signature,
    });
  }

  /** Step one of adding money; the shared approval endpoints do the rest. */
  @Post('add/prepare')
  @Header('Cache-Control', 'no-store')
  prepareAdd(
    @Headers('authorization') auth: string | undefined,
    @Body() body: PrepareAddDto,
  ) {
    return this.adds.prepare(auth, body);
  }
}
