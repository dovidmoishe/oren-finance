import { Body, Controller, Get, Header, Put } from '@nestjs/common';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { interestIds, type InterestId } from '../../types/sectors';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { PreferencesService } from './preferences.service';

/** The full settings form. `parsePreferences` also canonicalizes the time zone. */
class UpdatePreferencesDto {
  @IsArray({ message: 'Invalid sectors' })
  @ArrayMaxSize(interestIds.length, { message: 'Invalid sectors' })
  @ArrayUnique({ message: 'Invalid sectors' })
  @IsIn(interestIds, { each: true, message: 'Invalid sectors' })
  sectors!: InterestId[];

  @IsBoolean({ message: 'Email preferences must be booleans' })
  morningBrief!: boolean;

  @IsBoolean({ message: 'Email preferences must be booleans' })
  breakingNews!: boolean;

  /** Older clients leave it out, which keeps the saved choice. */
  @IsOptional()
  @IsBoolean({ message: 'Email preferences must be booleans' })
  tradeReceipts?: boolean;

  @IsString({ message: 'Use HH:mm for the brief time' })
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/, {
    message: 'Use HH:mm for the brief time',
  })
  briefTime!: string;

  @IsString({ message: 'Invalid time zone' })
  @MaxLength(80, { message: 'Invalid time zone' })
  @Matches(/^[A-Za-z][A-Za-z_+0-9-]*(?:\/[A-Za-z_+0-9-]+)*$/, {
    message: 'Invalid time zone',
  })
  timeZone!: string;
}

@Controller('me/preferences')
export class PreferencesController {
  constructor(private readonly preferences: PreferencesService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  get(@CurrentSession() session: AuthSession) {
    return this.preferences.get(session.account());
  }

  @Put()
  @Header('Cache-Control', 'private, no-store')
  put(
    @CurrentSession() session: AuthSession,
    @Body() body: UpdatePreferencesDto,
  ) {
    return this.preferences.update(session.account(), body);
  }
}
