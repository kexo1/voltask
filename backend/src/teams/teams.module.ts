import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EventsModule } from '../events/events.module';
import { TeamsController } from './teams.controller';
import { TeamsService } from './teams.service';

@Module({
  imports: [AuthModule, EventsModule],
  controllers: [TeamsController],
  providers: [TeamsService],
})
export class TeamsModule {}
