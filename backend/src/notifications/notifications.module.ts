import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EventsModule } from '../events/events.module';
import { DiscordModule } from './discord.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [AuthModule, EventsModule, DiscordModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService, DiscordModule],
})
export class NotificationsModule {}
