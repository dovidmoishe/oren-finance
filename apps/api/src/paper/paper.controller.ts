import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { PAPER_MODEL } from '../../types/paper';
import { CurrentUserId } from '../auth/current-session.decorator';
import { SessionOnly } from '../auth/public.decorator';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { SetPaperRunActiveDto, StartPaperRunDto } from './paper.dto';
import { STRATEGIES } from './strategy';
import { PaperService } from './paper.service';

/** The signed-in user's paper runs. Behind PAPER_TRADING_ENABLED. */
@Controller('me/paper-runs')
@SessionOnly()
export class PaperController {
  constructor(
    private readonly service: PaperService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private enabled() {
    if (!this.env.PAPER_TRADING_ENABLED) throw new NotFoundException();
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@CurrentUserId() owner: string) {
    this.enabled();
    return {
      strategies: STRATEGIES,
      model: PAPER_MODEL,
      runs: await this.service.list(owner),
    };
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  start(@CurrentUserId() owner: string, @Body() body: StartPaperRunDto) {
    this.enabled();
    return this.service.start(owner, body.assetId, body.strategy);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  activity(
    @CurrentUserId() owner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('before') before?: string,
  ) {
    this.enabled();
    if (before !== undefined && !/^\d{1,14}$/.test(before))
      throw new BadRequestException(
        'before must be a bar timestamp in milliseconds',
      );
    return this.service.activity(
      owner,
      id,
      before === undefined ? undefined : Number(before),
    );
  }

  @Put(':id/active')
  @Header('Cache-Control', 'private, no-store')
  active(
    @CurrentUserId() owner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetPaperRunActiveDto,
  ) {
    this.enabled();
    return this.service.setActive(owner, id, body.active);
  }
}
