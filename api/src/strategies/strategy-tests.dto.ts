import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateBy,
} from 'class-validator';
import type { Params } from '../../types/strategies';
import { TEST_PERIODS, type TestPeriod } from './strategy-test';

const MESSAGE =
  'Expected optional startingUsd (100 to 100000), params, assets, period, from, to and model';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Starts a strategy test over a preset or custom window. Params are bounded by the version's schema in the service. */
export class StartStrategyTestDto {
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: MESSAGE })
  @Min(100, { message: MESSAGE })
  @Max(100_000, { message: MESSAGE })
  startingUsd?: number;

  @IsOptional()
  @ValidateBy(
    {
      name: 'isParams',
      validator: {
        validate: (v: unknown) =>
          typeof v === 'object' &&
          v !== null &&
          !Array.isArray(v) &&
          Object.values(v).every(
            (x) => typeof x === 'string' || typeof x === 'number',
          ),
      },
    },
    { message: MESSAGE },
  )
  params?: Params;

  @IsOptional()
  @IsArray({ message: MESSAGE })
  @ArrayMinSize(1, { message: MESSAGE })
  @ArrayMaxSize(10, { message: MESSAGE })
  @IsString({ each: true, message: MESSAGE })
  @Matches(/^[A-Za-z][A-Za-z0-9.]{0,9}$/, { each: true, message: MESSAGE })
  assets?: string[];

  /** A preset window back from the last close: 2w, 1m, 3m, 6m or 1y. */
  @IsOptional()
  @IsIn(Object.keys(TEST_PERIODS), { message: MESSAGE })
  period?: TestPeriod;

  /** A custom window's first and last days, YYYY-MM-DD; both or neither. */
  @IsOptional()
  @Matches(DATE, { message: MESSAGE })
  from?: string;

  @IsOptional()
  @Matches(DATE, { message: MESSAGE })
  to?: string;

  /** A gateway model id for the summary, for a later model picker. */
  @IsOptional()
  @IsString({ message: MESSAGE })
  @Matches(/^[a-z0-9][a-z0-9._-]{0,63}$/i, { message: MESSAGE })
  model?: string;
}

export class ListStrategyTestsQuery {
  @IsOptional()
  @IsUUID('all', { message: 'Expected an optional versionId' })
  versionId?: string;
}
