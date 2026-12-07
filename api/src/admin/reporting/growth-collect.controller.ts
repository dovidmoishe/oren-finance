import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpException,
  Inject,
  Post,
  Req,
} from '@nestjs/common';
import { IsObject, IsOptional, IsString } from 'class-validator';
import type { Request } from 'express';
import { Public } from '../../auth/public.decorator';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import { cleanUtm } from './growth-attribution';
import { decideCollect, type CollectBody } from './growth-collect';
import { GrowthGeoService } from './growth-geo.service';
import { GrowthRecorder } from './growth-recorder.service';

/**
 * The beacon's fields, typed loosely: `decideCollect` owns the rules and answers
 * with a reason code, and unknown fields (personal data) are refused outright.
 */
class CollectBeaconDto implements CollectBody {
  @IsOptional() @IsString() eventId?: string;
  @IsOptional() @IsString() event?: string;
  @IsOptional() @IsString() occurredAt?: string;
  @IsOptional() @IsString() path?: string;
  @IsOptional() @IsString() visitorId?: string;
  @IsOptional() @IsString() sessionId?: string;
  @IsOptional() @IsString() host?: string;
  @IsOptional() @IsString() referrer?: string;
  @IsOptional() @IsString() userAgent?: string;
  @IsOptional() @IsString() slot?: string;
  @IsOptional() @IsString() action?: string;
  @IsOptional() @IsObject() utm?: Record<string, string | undefined>;
  @IsOptional() @IsObject() headers?: Record<string, unknown>;
}

const buckets = new Map<string, { count: number; reset: number }>();

// Public: anonymous, consented page-view beacons from signed-out visitors.
// It is rate limited per IP below and stores no personal fields.
@Public()
@Controller('growth')
export class GrowthCollectController {
  constructor(
    private readonly recorder: GrowthRecorder,
    private readonly geo: GrowthGeoService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  @Post('collect')
  @HttpCode(204)
  async collect(
    @Body() body: CollectBeaconDto,
    @Req() request: Request,
  ): Promise<void> {
    if (!this.env.GROWTH_COLLECT_ENABLED) return;
    if (!this.allowed(request)) {
      throw new HttpException({ reason: 'rate_limited' }, 429);
    }
    if (!body || typeof body !== 'object')
      throw new BadRequestException({ reason: 'body' });
    const decision = decideCollect(
      { ...body },
      new Date(),
      this.env.GROWTH_HASH_KEY || 'oren-growth-unset-pepper',
      this.env.GROWTH_EXCLUDE_HOSTS,
    );
    if (decision.status === 'rejected') {
      throw new BadRequestException({ reason: decision.reason });
    }
    if (decision.status === 'pageview')
      // request.ip is the visitor behind Caddy (TRUST_PROXY_HOPS). Only its country is kept.
      await this.recorder.recordPageview({
        ...decision.draft,
        country: this.geo.country(request.ip),
      });
    if (decision.status === 'setup_cta') {
      const utm = cleanUtm(decision.utm ?? {});
      await this.recorder.recordSetup({
        occurredAt: decision.occurredAt,
        sourceId: decision.sourceId,
        sessionHash: decision.sessionHash,
        slot: decision.slot,
        utm: utm
          ? { ...utm, at: decision.occurredAt.toISOString() }
          : undefined,
      });
    }
  }

  private allowed(request: Request): boolean {
    const ip = request.ip || 'unknown';
    const now = Date.now();
    const bucket = buckets.get(ip);
    if (!bucket || bucket.reset < now) {
      buckets.set(ip, { count: 1, reset: now + 60_000 });
      if (buckets.size > 5000) buckets.clear();
      return true;
    }
    bucket.count += 1;
    return bucket.count <= 60;
  }
}
