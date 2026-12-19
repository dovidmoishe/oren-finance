import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
} from '@nestjs/common';
import type {
  TelegramLinkCode,
  TelegramLinkStatus,
  TelegramUnlinkResponse,
} from '@oren/contracts/telegram';
import { CurrentUserId } from '../auth/current-session.decorator';
import { SessionOnly } from '../auth/public.decorator';
import { TelegramLinkService } from './telegram-link.service';

/** The signed-in user's Telegram link. Code and unlink are 404 while Telegram is off. */
@Controller('telegram')
@SessionOnly()
export class TelegramLinkController {
  constructor(private readonly linking: TelegramLinkService) {}

  @Get('link')
  @Header('Cache-Control', 'private, no-store')
  status(@CurrentUserId() userId: string): Promise<TelegramLinkStatus> {
    return this.linking.status(userId);
  }

  @Post('link-code')
  @HttpCode(201)
  @Header('Cache-Control', 'private, no-store')
  linkCode(@CurrentUserId() userId: string): Promise<TelegramLinkCode> {
    return this.linking.createLinkCode(userId);
  }

  /** Lets Oren sign trades in the linked chat under the active signing grant. */
  @Post('trading')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  enableTrading(@CurrentUserId() userId: string): Promise<TelegramLinkStatus> {
    return this.linking.setTrading(userId, true);
  }

  @Delete('trading')
  @Header('Cache-Control', 'private, no-store')
  disableTrading(@CurrentUserId() userId: string): Promise<TelegramLinkStatus> {
    return this.linking.setTrading(userId, false);
  }

  @Delete('link')
  async unlink(
    @CurrentUserId() userId: string,
  ): Promise<TelegramUnlinkResponse> {
    await this.linking.unlink(userId);
    return { linked: false };
  }
}
