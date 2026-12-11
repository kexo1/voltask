import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  TaskStatus,
  TeamInvitationStatus,
  TeamRole,
} from '../generated/prisma/client';
import { teamManagerRoles } from './team-permissions';
import { PrismaService } from '../database/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { AddTeamMemberDto } from './dto/add-team-member.dto';
import { CreateTeamDto } from './dto/create-team.dto';
import { UpdateTeamDto } from './dto/update-team.dto';

type TeamProgress = {
  total: number;
  todo: number;
  inProgress: number;
  done: number;
};

const MAX_TEAMS_PER_USER = 10;
const MAX_TEAM_MEMBERS = 100;

@Injectable()
export class TeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  async findAll(userId: string) {
    const teams = await this.prisma.team.findMany({
      where: { members: { some: { userId } } },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { members: true } } },
    });
    const progressByTeam = await this.getProgressByTeam(
      teams.map(({ id }) => id),
      userId,
    );

    return teams.map(({ _count, ...team }) => ({
      ...team,
      memberCount: _count.members,
      progress: progressByTeam.get(team.id)!,
    }));
  }

  async findOne(id: string, userId: string) {
    const team = await this.prisma.team.findFirst({
      where: { id, members: { some: { userId } } },
      include: {
        members: {
          orderBy: { joinedAt: 'asc' },
          select: {
            role: true,
            joinedAt: true,
            avatarColor: true,
            user: { select: { id: true, displayName: true, email: true } },
          },
        },
        projects: {
          where: {
            OR: [
              { members: { some: { userId } } },
              {
                team: {
                  is: {
                    members: { some: { userId, role: { in: teamManagerRoles } } },
                  },
                },
              },
            ],
          },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            description: true,
            discordWebhookUrl: true,
            createdAt: true,
            _count: { select: { members: true, tasks: true } },
          },
        },
      },
    });

    if (!team) {
      throw new NotFoundException(`Tím "${id}" sa nenašiel.`);
    }

    const progress = (await this.getProgressByTeam([id], userId)).get(id)!;
    return {
      ...team,
      projects: team.projects.map(
        ({ discordWebhookUrl, ...project }) => ({
          ...project,
          hasDiscordWebhook: Boolean(discordWebhookUrl),
        }),
      ),
      progress,
    };
  }

  create(createTeamDto: CreateTeamDto, creatorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockUser(transaction, creatorId);
      const membershipCount = await transaction.teamMember.count({
        where: { userId: creatorId },
      });
      if (membershipCount >= MAX_TEAMS_PER_USER) {
        throw new ConflictException(
          `Používateľ môže byť členom najviac ${MAX_TEAMS_PER_USER} tímov.`,
        );
      }

      const team = await transaction.team.create({
        data: createTeamDto,
      });
      await transaction.teamMember.create({
        data: {
          teamId: team.id,
          userId: creatorId,
          role: TeamRole.OWNER,
        },
      });
      return team;
    });
  }

  async delete(teamId: string, userId: string) {
    const membership = await this.requireManager(teamId, userId);
    if (membership.role !== TeamRole.OWNER) {
      throw new ForbiddenException('Tím môže odstrániť iba jeho vlastník.');
    }

    try {
      await this.prisma.team.delete({ where: { id: teamId } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException(`Tím "${teamId}" sa nenašiel.`);
      }

      throw error;
    }

    return { success: true };
  }

  async update(teamId: string, userId: string, updateTeamDto: UpdateTeamDto) {
    await this.requireManager(teamId, userId);
    if (Object.keys(updateTeamDto).length === 0) {
      throw new BadRequestException(
        'Je potrebné zadať aspoň jedno pole tímu.',
      );
    }

    try {
      return await this.prisma.team.update({
        where: { id: teamId },
        data: updateTeamDto,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException(`Tím "${teamId}" sa nenašiel.`);
      }

      throw error;
    }
  }

  async addMember(
    teamId: string,
    actorId: string,
    addTeamMemberDto: AddTeamMemberDto,
  ) {
    const member = await this.prisma.user.findUnique({
      where: { email: addTeamMemberDto.email },
      select: { id: true },
    });
    if (!member) {
      throw new NotFoundException('Používateľský účet sa nenašiel.');
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.lockUser(transaction, member.id);
        await this.lockTeam(transaction, teamId);
        await this.requireManager(teamId, actorId, transaction);

        const existingMembership = await transaction.teamMember.findUnique({
          where: { teamId_userId: { teamId, userId: member.id } },
          select: { userId: true },
        });
        if (existingMembership) {
          throw new ConflictException('Používateľ je už členom tímu.');
        }

        const userMembershipCount = await transaction.teamMember.count({
          where: { userId: member.id },
        });
        if (userMembershipCount >= MAX_TEAMS_PER_USER) {
          throw new ConflictException(
            `Používateľ môže byť členom najviac ${MAX_TEAMS_PER_USER} tímov.`,
          );
        }

        const teamMemberCount = await transaction.teamMember.count({
          where: { teamId },
        });
        if (teamMemberCount >= MAX_TEAM_MEMBERS) {
          throw new ConflictException(
            `Tím môže mať najviac ${MAX_TEAM_MEMBERS} členov.`,
          );
        }

        const membership = await transaction.teamMember.create({
          data: { teamId, userId: member.id, role: TeamRole.MEMBER },
          include: {
            user: { select: { id: true, email: true, displayName: true } },
          },
        });

        await transaction.teamInvitation.deleteMany({
          where: {
            teamId,
            invitedUserId: member.id,
            status: TeamInvitationStatus.PENDING,
          },
        });

        return membership;
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        throw error;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Používateľ je už členom tímu.');
      }

      throw error;
    }
  }

  async removeMember(teamId: string, actorId: string, memberId: string) {
    if (actorId === memberId) {
      throw new BadRequestException(
        'Z tímu nemôžete odstrániť sami seba.',
      );
    }

    return this.removeMembership(teamId, actorId, memberId);
  }

  leave(teamId: string, userId: string) {
    return this.removeMembership(teamId, userId, userId);
  }

  private async removeMembership(teamId: string, actorId: string, memberId: string) {
    const projectIds = await this.prisma.$transaction(async (transaction) => {
      await this.lockTeam(transaction, teamId);
      if (actorId !== memberId) {
        await this.requireManager(teamId, actorId, transaction);
      }
      const membership = await transaction.teamMember.findUnique({
        where: { teamId_userId: { teamId, userId: memberId } },
        select: { role: true },
      });
      if (!membership) {
        throw new NotFoundException('Člen tímu sa nenašiel.');
      }

      if (membership.role === TeamRole.OWNER) {
        throw new ForbiddenException('Vlastníka tímu nie je možné odstrániť.');
      }

      const projects = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Project" WHERE "teamId" = ${teamId} FOR UPDATE
      `;
      const projectIds = projects.map(({ id }) => id);
      if (projectIds.length > 0) {
        await transaction.projectMember.deleteMany({
          where: { projectId: { in: projectIds }, userId: memberId },
        });
        await transaction.task.updateMany({
          where: { projectId: { in: projectIds }, assigneeId: memberId },
          data: { assigneeId: null },
        });
      }
      await transaction.teamMember.delete({
        where: { teamId_userId: { teamId, userId: memberId } },
      });
      return projectIds;
    });

    this.events.removeTeamAccess(memberId, teamId, projectIds);
    return { success: true };
  }

  async updateMyAvatarColor(
    teamId: string,
    userId: string,
    avatarColor: string | null,
  ) {
    const { count } = await this.prisma.teamMember.updateMany({
      where: { teamId, userId },
      data: { avatarColor },
    });
    if (count === 0) {
      throw new NotFoundException('Tím sa nenašiel.');
    }
    return { avatarColor };
  }

  async updateMemberRole(
    teamId: string,
    actorId: string,
    memberId: string,
    role: TeamRole,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockTeam(transaction, teamId);
      await this.requireManager(teamId, actorId, transaction);
      const membership = await transaction.teamMember.findUnique({
        where: { teamId_userId: { teamId, userId: memberId } },
        select: { role: true },
      });
      if (!membership) {
        throw new NotFoundException('Člen tímu sa nenašiel.');
      }
      if (membership.role === TeamRole.OWNER || actorId === memberId) {
        throw new ForbiddenException(
          'Rolu vlastníka ani svoju vlastnú rolu nemôžete zmeniť.',
        );
      }

      return transaction.teamMember.update({
        where: { teamId_userId: { teamId, userId: memberId } },
        data: { role: role === TeamRole.OWNER ? TeamRole.ADMIN : role },
        include: {
          user: { select: { id: true, email: true, displayName: true } },
        },
      });
    });
  }

  private async requireManager(
    teamId: string,
    userId: string,
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const membership = await client.teamMember.findUnique({
      where: { teamId_userId: { teamId, userId } },
      select: { role: true },
    });

    if (!membership) {
      throw new NotFoundException(`Tím "${teamId}" sa nenašiel.`);
    }
    if (!teamManagerRoles.includes(membership.role)) {
      throw new ForbiddenException(
        'Na túto akciu je potrebná rola vlastníka alebo správcu tímu.',
      );
    }
    return membership;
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
      throw new NotFoundException(`Tím "${teamId}" sa nenašiel.`);
    }
  }

  private async getProgressByTeam(
    teamIds: string[],
    userId: string,
  ): Promise<Map<string, TeamProgress>> {
    const progressByTeam = new Map(
      teamIds.map((id) => [
        id,
        { total: 0, todo: 0, inProgress: 0, done: 0 },
      ]),
    );

    if (teamIds.length === 0) {
      return progressByTeam;
    }

    const projects = await this.prisma.project.findMany({
      where: {
        teamId: { in: teamIds },
        OR: [
          { members: { some: { userId } } },
          {
            team: {
              is: { members: { some: { userId, role: { in: teamManagerRoles } } } },
            },
          },
        ],
      },
      select: { id: true, teamId: true },
    });
    if (projects.length === 0) {
      return progressByTeam;
    }

    const teamIdByProjectId = new Map(
      projects.map(({ id, teamId }) => [id, teamId]),
    );
    const taskCounts = await this.prisma.task.groupBy({
      by: ['projectId', 'status'],
      where: { projectId: { in: projects.map(({ id }) => id) } },
      _count: { _all: true },
    });

    for (const { projectId, status, _count } of taskCounts) {
      const teamId = teamIdByProjectId.get(projectId);
      if (!teamId) {
        continue;
      }
      const progress = progressByTeam.get(teamId)!;
      const count = _count._all;
      progress.total += count;

      switch (status) {
        case TaskStatus.TODO:
          progress.todo = count;
          break;
        case TaskStatus.IN_PROGRESS:
          progress.inProgress = count;
          break;
        case TaskStatus.DONE:
          progress.done = count;
          break;
      }
    }

    return progressByTeam;
  }
}
