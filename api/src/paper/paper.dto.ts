import { IsBoolean, IsIn, IsString, Matches } from 'class-validator';
import { PAPER_STRATEGIES, type PaperStrategy } from '../../types/paper';

const START_MESSAGE = 'Expected canonical assetId and supported strategy';

export class StartPaperRunDto {
  @IsString({ message: START_MESSAGE })
  @Matches(/^[a-z0-9][a-z0-9-]{0,79}$/, { message: START_MESSAGE })
  assetId!: string;

  @IsIn(PAPER_STRATEGIES, { message: START_MESSAGE })
  strategy!: PaperStrategy;
}

export class SetPaperRunActiveDto {
  @IsBoolean({ message: 'Expected active boolean' })
  active!: boolean;
}
