import {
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
  create(@Headers('authorization') authorization?: string) {
    return this.cards.create(authorization);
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
