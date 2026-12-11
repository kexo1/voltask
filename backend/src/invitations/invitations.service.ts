import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  NotificationType,
  Prisma,
  TeamInvitationStatus,
  TeamRole,
} from '../generated/prisma/client';
import { teamManagerRoles } from '../teams/team-permissions';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateTeamInvitationDto } from './dto/create-team-invitation.dto';

const MAX_TEAMS_PER_USER = 10;
const MAX_TEAM_MEMBERS = 100;
const MAX_PENDING_INVITATIONS_PER_TEAM = 50;
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EXPIRED_CLEANUP_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

const invitationInclude = {
  team: {
    select: {
      id: true,
      name: true,
      description: true,
    },
  },
  invitedUser: {
    select: {
      id: true,
      email: true,
      displayName: true,
    },
  },
  invitedBy: {
    select: {
      id: true,
      email: true,
      displayName: true,
    },
  },
} satisfies Prisma.TeamInvitationInclude;

@Injectable()
export class InvitationsService {
  private readonly logger = new Logger(InvitationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async createTeamInvitation(
    teamId: string,
    actorId: string,
    dto: CreateTeamInvitationDto,
  ) {
    await this.requireManager(teamId, actorId);

    const invitedUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true },
    });
    if (!invitedUser) {
      throw new NotFoundException('Používateľský účet sa nenašiel.');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);

    const invitation = await this.prisma.$transaction(async (transaction) => {
      await this.lockUser(transaction, invitedUser.id);
      await this.lockTeam(transaction, teamId);
      await this.requireManager(teamId, actorId, transaction);

      const existingMembership = await transaction.teamMember.findUnique({
        where: { teamId_userId: { teamId, userId: invitedUser.id } },
        select: { userId: true },
      });
      if (existingMembership) {
        throw new ConflictException('Používateľ je už členom tohto tímu.');
      }

      const userMembershipCount = await transaction.teamMember.count({
        where: { userId: invitedUser.id },
      });
      if (userMembershipCount >= MAX_TEAMS_PER_USER) {
        throw new ConflictException(
          `Používateľ nemôže patriť do viac ako ${MAX_TEAMS_PER_USER} tímov.`,
        );
      }

      const teamMemberCount = await transaction.teamMember.count({
        where: { teamId },
      });
      if (teamMemberCount >= MAX_TEAM_MEMBERS) {
        throw new ConflictException(
          `Tím nemôže mať viac ako ${MAX_TEAM_MEMBERS} členov.`,
        );
      }

      await transaction.teamInvitation.deleteMany({
        where: {
          teamId,
          invitedUserId: invitedUser.id,
          status: TeamInvitationStatus.PENDING,
          expiresAt: { lte: now },
        },
      });

      const existingPending = await transaction.teamInvitation.findFirst({
        where: {
          teamId,
          invitedUserId: invitedUser.id,
          status: TeamInvitationStatus.PENDING,
          expiresAt: { gt: now },
        },
        select: { id: true },
      });
      if (existingPending) {
        throw new ConflictException(
          'Používateľ už má čakajúcu pozvánku do tohto tímu.',
        );
      }

      const pendingCount = await transaction.teamInvitation.count({
        where: {
          teamId,
          status: TeamInvitationStatus.PENDING,
          expiresAt: { gt: now },
        },
      });
      if (pendingCount >= MAX_PENDING_INVITATIONS_PER_TEAM) {
        throw new ConflictException(
          `Tím nemôže mať viac ako ${MAX_PENDING_INVITATIONS_PER_TEAM} čakajúcich pozvánok.`,
        );
      }

      return transaction.teamInvitation.create({
        data: {
          teamId,
          invitedUserId: invitedUser.id,
          invitedById: actorId,
          expiresAt,
        },
        include: invitationInclude,
      });
    });

    try {
      await this.notificationsService.createNotification({
        userId: invitation.invitedUserId,
        type: NotificationType.TEAM_INVITATION,
        title: 'Pozvánka do tímu',
        message: `Používateľ ${invitation.invitedBy.displayName} vás pozval do tímu „${invitation.team.name}“.`,
        link: '/teams',
      });
    } catch (error) {
      this.logger.error(
        'Nepodarilo sa vytvoriť notifikáciu pre pozvánku do tímu.',
        error as Error,
      );
    }

    return invitation;
  }

  async findTeamInvitations(teamId: string, actorId: string) {
    await this.requireManager(teamId, actorId);

    return this.prisma.teamInvitation.findMany({
      where: {
        teamId,
        status: TeamInvitationStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      include: invitationInclude,
    });
  }

  async cancelTeamInvitation(
    teamId: string,
    invitationId: string,
    actorId: string,
  ) {
    await this.prisma.$transaction(async (transaction) => {
      await this.lockTeam(transaction, teamId);
      await this.requireManager(teamId, actorId, transaction);

      const invitation = await transaction.teamInvitation.findFirst({
        where: { id: invitationId, teamId },
        select: { id: true, status: true },
      });
      if (!invitation) {
        throw new NotFoundException('Pozvánka do tímu sa nenašla.');
      }
      if (invitation.status !== TeamInvitationStatus.PENDING) {
        throw new ConflictException('Zrušiť možno iba čakajúce pozvánky.');
      }

      await transaction.teamInvitation.delete({
        where: { id: invitation.id },
      });
    });

    return { success: true };
  }

  findUserInvitations(userId: string) {
    return this.prisma.teamInvitation.findMany({
      where: {
        invitedUserId: userId,
        status: TeamInvitationStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      include: invitationInclude,
    });
  }

  async acceptInvitation(invitationId: string, userId: string) {
    const preview = await this.prisma.teamInvitation.findUnique({
      where: { id: invitationId },
      select: { id: true, teamId: true, invitedUserId: true },
    });
    if (!preview || preview.invitedUserId !== userId) {
      throw new NotFoundException('Pozvánka do tímu sa nenašla.');
    }

    const now = new Date();

    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.lockUser(transaction, userId);
        await this.lockTeam(transaction, preview.teamId);

        const invitation = await transaction.teamInvitation.findUnique({
          where: { id: invitationId },
          select: {
            id: true,
            teamId: true,
            invitedUserId: true,
            status: true,
            expiresAt: true,
          },
        });
        if (!invitation || invitation.invitedUserId !== userId) {
          throw new NotFoundException('Pozvánka do tímu sa nenašla.');
        }
        if (invitation.status !== TeamInvitationStatus.PENDING) {
          throw new ConflictException(
            'Pozvánka do tímu už bola spracovaná.',
          );
        }
        if (invitation.expiresAt <= now) {
          throw new GoneException('Platnosť pozvánky do tímu už vypršala.');
        }

        const existingMembership = await transaction.teamMember.findUnique({
          where: { teamId_userId: { teamId: invitation.teamId, userId } },
          select: { userId: true },
        });
        if (existingMembership) {
          throw new ConflictException('Používateľ je už členom tohto tímu.');
        }

        const userMembershipCount = await transaction.teamMember.count({
          where: { userId },
        });
        if (userMembershipCount >= MAX_TEAMS_PER_USER) {
          throw new ConflictException(
            `Používateľ nemôže patriť do viac ako ${MAX_TEAMS_PER_USER} tímov.`,
          );
        }

        const teamMemberCount = await transaction.teamMember.count({
          where: { teamId: invitation.teamId },
        });
        if (teamMemberCount >= MAX_TEAM_MEMBERS) {
          throw new ConflictException(
            `Tím nemôže mať viac ako ${MAX_TEAM_MEMBERS} členov.`,
          );
        }

        const membership = await transaction.teamMember.create({
          data: {
            teamId: invitation.teamId,
            userId,
            role: TeamRole.MEMBER,
          },
          include: {
            user: { select: { id: true, email: true, displayName: true } },
          },
        });

        const updatedInvitation = await transaction.teamInvitation.update({
          where: { id: invitation.id },
          data: {
            status: TeamInvitationStatus.ACCEPTED,
            respondedAt: now,
          },
          include: invitationInclude,
        });

        return {
          invitation: updatedInvitation,
          membership,
        };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Používateľ je už členom tohto tímu.');
      }

      throw error;
    }
  }

  async declineInvitation(invitationId: string, userId: string) {
    const now = new Date();

    return this.prisma.$transaction(async (transaction) => {
      await this.lockUser(transaction, userId);

      const invitation = await transaction.teamInvitation.findUnique({
        where: { id: invitationId },
        select: {
          id: true,
          invitedUserId: true,
          status: true,
          expiresAt: true,
        },
      });
      if (!invitation || invitation.invitedUserId !== userId) {
        throw new NotFoundException('Pozvánka do tímu sa nenašla.');
      }
      if (invitation.status !== TeamInvitationStatus.PENDING) {
        throw new ConflictException(
          'Pozvánka do tímu už bola spracovaná.',
        );
      }
      if (invitation.expiresAt <= now) {
        throw new GoneException('Platnosť pozvánky do tímu už vypršala.');
      }

      return transaction.teamInvitation.update({
        where: { id: invitation.id },
        data: {
          status: TeamInvitationStatus.DECLINED,
          respondedAt: now,
        },
        include: invitationInclude,
      });
    });
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupExpiredInvitations(): Promise<void> {
    const cutoff = new Date(Date.now() - EXPIRED_CLEANUP_GRACE_MS);
    const result = await this.prisma.teamInvitation.deleteMany({
      where: {
        status: TeamInvitationStatus.PENDING,
        expiresAt: { lt: cutoff },
      },
    });
    if (result.count > 0) {
      this.logger.log(`Odstránených ${result.count} vypršaných pozvánok do tímov.`);
    }
  }

  private async requireManager(
    teamId: string,
    userId: string,
    transaction?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = transaction ?? this.prisma;
    const membership = await client.teamMember.findUnique({
      where: { teamId_userId: { teamId, userId } },
      select: { role: true },
    });

    if (!membership) {
      throw new NotFoundException('Tím sa nenašiel.');
    }
    if (!teamManagerRoles.includes(membership.role)) {
      throw new ForbiddenException('Na túto akciu je potrebná rola vlastníka alebo správcu tímu.');
    }
  }

  private async lockUser(
    transaction: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    const users = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE
    `;
    if (users.length === 0) {
      throw new NotFoundException('Používateľský účet sa nenašiel.');
    }
  }

  private async lockTeam(
    transaction: Prisma.TransactionClient,
    teamId: string,
  ): Promise<void> {
    const teams = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Team" WHERE "id" = ${teamId} FOR UPDATE
    `;
    if (teams.length === 0) {
      throw new NotFoundException('Tím sa nenašiel.');
    }
  }
}
