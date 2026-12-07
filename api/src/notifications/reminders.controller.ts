import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
} from '@nestjs/common';
import { IsUUID } from 'class-validator';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { ReleaseReminders } from './reminders';

class CreateReleaseReminderDto {
  @IsUUID('all', { message: 'Supply the release to be reminded about' })
  eventId!: string;
}

@Controller('me/release-reminders')
export class ReleaseRemindersController {
  constructor(private readonly reminders: ReleaseReminders) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentSession() session: AuthSession) {
    return this.reminders.list(session.userId, session.emailVerified);
  }

  @Post()
  create(
    @CurrentSession() session: AuthSession,
    @Body() body: CreateReleaseReminderDto,
  ) {
    return this.reminders.create(session.userId, session.emailVerified, body);
  }

  @Delete(':id')
  async cancel(
    @CurrentSession() session: AuthSession,
    @Param('id') id: string,
  ) {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))
      throw new BadRequestException('Invalid reminder');
    await this.reminders.cancel(session.userId, id);
    return { canceled: true };
  }
}
