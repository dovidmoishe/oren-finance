import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateBy,
} from 'class-validator';
import type { Params } from '../../../types/strategies';
import { MANDATE_PERMISSIONS } from './mandate-rules';
import type { MandateMode, MandatePermission } from './mandates.types';

const USD = /^\d{1,7}(\.\d{1,6})?$/;
const MODES: MandateMode[] = ['research', 'paper'];

/**
 * A mandate's terms. There is deliberately no live mode or permission: the
 * global pipe rejects unknown fields, so a request cannot ask for one.
 */
export class MandateTermsDto {
  /** Defaults to research. */
  @IsOptional()
  @IsIn(MODES, { message: 'mode must be research or paper' })
  mode?: MandateMode;

  /** Defaults to test and compare. `start` and `retire` need paper mode. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @IsIn(MANDATE_PERMISSIONS, { each: true })
  permissions?: MandatePermission[];

  @IsUUID('all')
  strategyVersionId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Matches(/^[A-Za-z][A-Za-z0-9.]{0,9}$/, { each: true })
  assets!: string[];

  /** Bounded by the strategy version's params schema in the service. */
  @IsOptional()
  @ValidateBy({
    name: 'isParams',
    validator: {
      validate: (v: unknown) =>
        typeof v === 'object' &&
        v !== null &&
        !Array.isArray(v) &&
        Object.values(v).every(
          (x) => typeof x === 'string' || typeof x === 'number',
        ),
      defaultMessage: () => 'params must map names to strings or numbers',
    },
  })
  params?: Params;

  /** USD per UTC day for model calls, as a decimal string such as "2.50". */
  @Matches(USD, { message: 'dailyInferenceUsd must be a USD amount' })
  dailyInferenceUsd!: string;

  /** Paper loss per UTC day after which no new paper cycle starts. */
  @Matches(USD, { message: 'dailyLossUsd must be a USD amount' })
  dailyLossUsd!: string;

  @Type(() => Number)
  @IsInt()
  @Min(60)
  @Max(2_592_000)
  cadenceSeconds!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  maxConcurrent!: number;

  /** At most 90 days ahead. */
  @IsISO8601({ strict: true })
  expiresAt!: string;
}

export class CreateMandateDto extends MandateTermsDto {
  @IsString()
  @Length(1, 60)
  name!: string;
}

export class ReviseMandateDto extends MandateTermsDto {
  /** The newest version the owner saw; a newer one makes this a conflict. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  baseVersion!: number;
}
