import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentUserId } from '../../auth/current-session.decorator';
import { SessionOnly } from '../../auth/public.decorator';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import { strategiesEnabledFor } from '../enabled';
import { InvalidMandateError } from './mandate-rules';
import { CreateMandateDto, ReviseMandateDto } from './mandates.dto';
import {
  MandateConflictError,
  MandateNotFoundError,
  MandateStrategyError,
} from './mandates.errors';
import { MandateService } from './mandates.service';

/**
 * The signed-in owner's mandates. Owners propose, approve and revoke here;
 * jobs are authorized only by server workers through `MandateAuthority`, so
 * no route starts or authorizes a job.
 */
@Controller('me/mandates')
@SessionOnly()
export class MandatesController {
  constructor(
    private readonly mandates: MandateService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  @Post()
  @Header('Cache-Control', 'private, no-store')
  create(@Body() body: CreateMandateDto, @CurrentUserId() owner: string) {
    return this.run(owner, () => this.mandates.create(owner, body));
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@CurrentUserId() owner: string) {
    return { mandates: await this.run(owner, () => this.mandates.list(owner)) };
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() owner: string) {
    return this.run(owner, () => this.mandates.get(owner, id));
  }

  @Get(':id/usage')
  @Header('Cache-Control', 'private, no-store')
  usage(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    return this.run(owner, () => this.mandates.usage(owner, id));
  }

  /** Proposes the next version; it does nothing until approved. */
  @Post(':id/versions')
  @Header('Cache-Control', 'private, no-store')
  revise(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReviseMandateDto,
    @CurrentUserId() owner: string,
  ) {
    return this.run(owner, () => this.mandates.revise(owner, id, body));
  }

  @Post(':id/versions/:version/approve')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
    @CurrentUserId() owner: string,
  ) {
    return this.run(owner, () => this.mandates.approve(owner, id, version));
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    return this.run(owner, () => this.mandates.revoke(owner, id));
  }

  /** A 404 unless strategies are on for this owner; mandate errors become HTTP errors. */
  private async run<T>(owner: string, call: () => Promise<T>): Promise<T> {
    if (!strategiesEnabledFor(this.env, owner)) throw new NotFoundException();
    try {
      return await call();
    } catch (e) {
      if (e instanceof MandateNotFoundError)
        throw new NotFoundException(e.message);
      if (e instanceof MandateConflictError)
        throw new ConflictException(e.message);
      if (e instanceof InvalidMandateError || e instanceof MandateStrategyError)
        throw new BadRequestException(e.message);
      throw e;
    }
  }
}
