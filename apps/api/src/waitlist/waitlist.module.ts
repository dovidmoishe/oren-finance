import { Module } from '@nestjs/common';
import { NotificationConfigModule } from '../notifications/notification-config.module';
import { SenviokModule } from '../senviok/senviok.module';
import { WaitlistController } from './waitlist.controller';
import { WaitlistRepository } from './waitlist.repository';
import { WaitlistService } from './waitlist.service';

@Module({
  imports: [NotificationConfigModule, SenviokModule],
  controllers: [WaitlistController],
  providers: [WaitlistRepository, WaitlistService],
})
export class WaitlistModule {}
