import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  IsUUID,
  Matches,
  ValidateBy,
  type ValidationOptions,
} from 'class-validator';
import {
  PRICE_MODES,
  type Params,
  type PriceMode,
} from '../../types/strategies';

const TICKER = /^[A-Za-z][A-Za-z0-9.]{0,9}$/;
const START_MESSAGE =
  'Expected versionId, assets, and optional params, limits, name, priceMode and sourceTestId';

function isParams(value: unknown): value is Params {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (v) => typeof v === 'string' || typeof v === 'number',
    )
  );
}

/** A flat object of strategy params: every value a number or a string. */
function IsParams(options?: ValidationOptions) {
  return ValidateBy(
    { name: 'isParams', validator: { validate: isParams } },
    options,
  );
}

export class StartStrategyRunDto {
  @IsUUID('all', { message: START_MESSAGE })
  versionId!: string;

  @IsArray({ message: START_MESSAGE })
  @ArrayMinSize(1, { message: START_MESSAGE })
  @ArrayMaxSize(20, { message: START_MESSAGE })
  @IsString({ each: true, message: START_MESSAGE })
  @Matches(TICKER, { each: true, message: START_MESSAGE })
  assets!: string[];

  @IsOptional()
  @IsParams({ message: START_MESSAGE })
  params?: Params;

  /** Parsed and bounded by `parseLimits` in the store. */
  @IsOptional()
  @IsObject({ message: START_MESSAGE })
  limits?: Record<string, unknown>;

  /** The agent's name; trimmed and bounded by `agentName` in the store. */
  @IsOptional()
  @IsString({ message: START_MESSAGE })
  @MaxLength(120, { message: START_MESSAGE })
  name?: string;

  /** How the agent's daily closes are priced, fixed for its life. Default `stock`. */
  @IsOptional()
  @IsIn(PRICE_MODES, { message: START_MESSAGE })
  priceMode?: PriceMode;

  /** Require the same price series as this completed test of the user's playbook. */
  @IsOptional()
  @IsUUID('all', { message: START_MESSAGE })
  sourceTestId?: string;
}

export class RenameStrategyRunDto {
  /** Trimmed and bounded by `agentName` in the store; blank resets it. */
  @IsString({ message: 'Expected a name' })
  @MaxLength(120, { message: 'Expected a name' })
  name!: string;
}

export class SetStrategyParamsDto {
  @IsParams({ message: 'Expected params' })
  params!: Params;
}

export class SetStrategyLimitsDto {
  /** Parsed and bounded by `parseLimits` in the store. */
  @IsObject({ message: 'Expected limits' })
  limits!: Record<string, unknown>;
}
