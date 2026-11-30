import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { XCardService } from './x-card.service';

@Controller('x-card')
export class XCardController {
  constructor(private readonly cards: XCardService) {}

  @Get('me')
  @Header('Cache-Control', 'no-store')
  mine(@Headers('authorization') authorization?: string) {
    return this.cards.mine(authorization);
  }

  /** Reads the linked X account's recent posts once and makes the card. */
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  create(
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    return this.cards.create(authorization, body);
  }

  /** The free card from three picked interests, when X can't be read. */
  @Post('interests')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  createFromInterests(
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    return this.cards.createFromInterests(authorization, body);
  }

  /** Counts a Post, Share, Download or Copy link click on the card. */
  @Post(':id/action')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  recordAction(@Param('id') id: string, @Body() body: unknown) {
    return this.cards.recordAction(id, body);
  }

  /** Public, for the share page and its image. */
  @Get(':id')
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=600')
  get(@Param('id') id: string) {
    return this.cards.get(id);
  }

  @Delete(':id')
  @Header('Cache-Control', 'no-store')
  remove(
    @Param('id') id: string,
    @Headers('authorization') authorization?: string,
  ) {
    return this.cards.remove(authorization, id);
  }
}
