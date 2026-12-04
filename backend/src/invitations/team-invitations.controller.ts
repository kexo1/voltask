import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CsrfGuard } from '../auth/guards/csrf.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CreateTeamInvitationDto } from './dto/create-team-invitation.dto';
import { InvitationsService } from './invitations.service';

@Controller('teams/:id/invitations')
@UseGuards(JwtAuthGuard, CsrfGuard)
export class TeamInvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Get()
  findAll(@Param('id') teamId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.invitationsService.findTeamInvitations(teamId, user.id);
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60 * 60_000 } })
  create(
    @Param('id') teamId: string,
    @Body() dto: CreateTeamInvitationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.invitationsService.createTeamInvitation(teamId, user.id, dto);
  }

  @Delete(':invitationId')
  cancel(
    @Param('id') teamId: string,
    @Param('invitationId') invitationId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.invitationsService.cancelTeamInvitation(
      teamId,
      invitationId,
      user.id,
    );
  }
}
