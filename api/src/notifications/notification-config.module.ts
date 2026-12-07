import { Module } from '@nestjs/common';
import { NotificationConfig } from './settings';

/** Notification settings for modules that only need to read them. */
@Module({
  providers: [NotificationConfig],
  exports: [NotificationConfig],
})
export class NotificationConfigModule {}
