import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TeamRole } from '../generated/prisma/client';
import { teamManagerRoles } from '../teams/team-permissions';
import { PrismaService } from '../database/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { DiscordService } from '../notifications/discord.service';
import { AddProjectMemberDto } from './dto/add-project-member.dto';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

const MAX_PROJECT_MEMBERS = 100;

const projectInclude = {
  owner: { select: { id: true, displayName: true } },
  team: { select: { id: true, name: true } },
  members: {
    orderBy: { joinedAt: 'asc' },
    select: {
      userId: true,
      joinedAt: true,
      user: { select: { id: true, displayName: true, email: true } },
    },
  },
  _count: { select: { members: true, tasks: true } },
} satisfies Prisma.ProjectInclude;

export function accessibleProjectsWhere(userId: string): Prisma.ProjectWhereInput {
  return {
    OR: [
      { teamId: null, ownerId: userId },
      {
        team: {
          is: { members: { some: { userId, role: { in: teamManagerRoles } } } },
        },
      },
      {
        teamId: { not: null },
        members: { some: { userId } },
        team: { is: { members: { some: { userId } } } },
      },
    ],
  };
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly discordService: DiscordService,
    private readonly eventsGateway: EventsGateway,
  ) {}

  async findAll(userId: string) {
    const projects = await this.prisma.project.findMany({
      where: accessibleProjectsWhere(userId),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: projectInclude,
    });
    return projects.map(({ _count, discordWebhookUrl, ...project }) => ({
      ...project,
      hasDiscordWebhook: Boolean(discordWebhookUrl),
      memberCount: _count.members,
      taskCount: _count.tasks,
    }));
  }

  async findOne(projectId: string, userId: string) {
    await this.requireAccess(projectId, userId);
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: projectInclude,
    });
    if (!project) {
      throw new NotFoundException(`Projekt "${projectId}" sa nenašiel.`);
    }

    const { _count, discordWebhookUrl, ...projectData } = project;
    return {
      ...projectData,
      hasDiscordWebhook: Boolean(discordWebhookUrl),
      memberCount: _count.members,
      taskCount: _count.tasks,
    };
  }

  async create(createProjectDto: CreateProjectDto, ownerId: string) {
    const projectId = await this.prisma.$transaction(async (transaction) => {
      if (createProjectDto.teamId) {
        await this.lockTeam(transaction, createProjectDto.teamId);
        const ownerMembership = await transaction.teamMember.findUnique({
          where: {
            teamId_userId: {
              teamId: createProjectDto.teamId,
              userId: ownerId,
            },
          },
          select: { role: true },
        });

        if (!ownerMembership) {
          throw new NotFoundException(
            `Tím "${createProjectDto.teamId}" sa nenašiel.`,
          );
        }
        if (!teamManagerRoles.includes(ownerMembership.role)) {
          throw new ForbiddenException(
            'Na túto akciu je potrebná rola vlastníka alebo správcu tímu.',
          );
        }
      }

      const project = await transaction.project.create({
        data: {
          name: createProjectDto.name,
          description: createProjectDto.description ?? null,
          teamId: createProjectDto.teamId ?? null,
          ownerId,
          members: { create: { userId: ownerId } },
        },
        select: { id: true },
      });
      return project.id;
    });

    return this.findOne(projectId, ownerId);
  }

  async update(
    projectId: string,
    userId: string,
    updateProjectDto: UpdateProjectDto,
  ) {
    await this.requireManager(projectId, userId);
    if (Object.keys(updateProjectDto).length === 0) {
      throw new BadRequestException(
        'Je potrebné zadať aspoň jedno pole projektu.',
      );
    }

    await this.prisma.project.update({
      where: { id: projectId },
      data: updateProjectDto,
    });
    return this.findOne(projectId, userId);
  }

  async updateWebhook(
    projectId: string,
    userId: string,
    discordWebhookUrl: string | null,
  ) {
    await this.requireManager(projectId, userId);
    const project = await this.prisma.project.update({
      where: { id: projectId },
      data: { discordWebhookUrl },
      select: { discordWebhookUrl: true },
    });
    return {
      success: true,
      hasDiscordWebhook: Boolean(project.discordWebhookUrl),
    };
  }

  async testWebhook(projectId: string, userId: string) {
    await this.requireManager(projectId, userId);
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, discordWebhookUrl: true },
    });
    if (!project?.discordWebhookUrl) {
      throw new ConflictException(
        'Pre tento projekt nie je nastavený Discord webhook.',
      );
    }

    const sent = await this.discordService.sendToWebhookWithResult(
      project.discordWebhookUrl,
      {
        title: 'Discord webhook test',
        fields: [
          { name: 'Project', value: project.name },
          { name: 'Action', value: 'Test message' },
        ],
      },
      true,
    );
    if (!sent) {
      throw new BadGatewayException(
        'Testovaciu správu Discord webhooku sa nepodarilo doručiť.',
      );
    }

    return { success: true };
  }

  async delete(projectId: string, userId: string) {
    await this.requireManager(projectId, userId);
    await this.prisma.project.delete({ where: { id: projectId } });
    return { success: true };
  }

  async addMember(
    projectId: string,
    actorId: string,
    addProjectMemberDto: AddProjectMemberDto,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockProject(transaction, projectId);
      const project = await this.requireManager(
        projectId,
        actorId,
        transaction,
      );
      if (!project.teamId) {
        throw new BadRequestException(
          'Osobné projekty nemôžu mať ďalších členov.',
        );
      }

      const teamMembership = await transaction.teamMember.findUnique({
        where: {
          teamId_userId: {
            teamId: project.teamId,
            userId: addProjectMemberDto.userId,
          },
        },
        select: { userId: true },
      });
      if (!teamMembership) {
        throw new BadRequestException(
          'Členovia projektu musia patriť do tímu projektu.',
        );
      }

      const existingMembership = await transaction.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId,
            userId: addProjectMemberDto.userId,
          },
        },
        select: { userId: true },
      });
      if (existingMembership) {
        throw new ConflictException('Používateľ je už členom projektu.');
      }

      const memberCount = await transaction.projectMember.count({
        where: { projectId },
      });
      if (memberCount >= MAX_PROJECT_MEMBERS) {
        throw new ConflictException(
          `Projekt môže mať najviac ${MAX_PROJECT_MEMBERS} členov.`,
        );
      }

      return transaction.projectMember.create({
        data: { projectId, userId: addProjectMemberDto.userId },
        select: {
          userId: true,
          joinedAt: true,
          user: { select: { id: true, displayName: true, email: true } },
        },
      });
    });
  }

  async removeMember(projectId: string, actorId: string, userId: string) {
    const shouldEvictRealtime = await this.prisma.$transaction(
      async (transaction) => {
        await this.lockProject(transaction, projectId);
        const project = await this.requireManager(
          projectId,
          actorId,
          transaction,
        );
        if (!project.teamId) {
          throw new BadRequestException(
            'Osobné projekty nemôžu mať ďalších členov.',
          );
        }

        if (userId === actorId || userId === project.ownerId) {
          throw new ForbiddenException(
            'Z projektu nemôžete odobrať jeho vlastníka ani seba.',
          );
        }

        const teamMembership = await transaction.teamMember.findUnique({
          where: { teamId_userId: { teamId: project.teamId, userId } },
          select: { role: true },
        });
        if (teamMembership?.role === TeamRole.OWNER) {
          throw new ForbiddenException(
            'Vlastníka tímu nie je možné odobrať z projektu.',
          );
        }

        const membership = await transaction.projectMember.findUnique({
          where: { projectId_userId: { projectId, userId } },
          select: { userId: true },
        });
        if (!membership) {
          throw new NotFoundException('Člen projektu sa nenašiel.');
        }

        await transaction.projectMember.delete({
          where: { projectId_userId: { projectId, userId } },
        });
        await transaction.task.updateMany({
          where: { projectId, assigneeId: userId },
          data: { assigneeId: null },
        });

        return (
          !teamMembership || !teamManagerRoles.includes(teamMembership.role)
        );
      },
    );

    if (shouldEvictRealtime) {
      this.eventsGateway.removeProjectAccess(userId, [projectId]);
    }

    return { success: true, projectId, userId };
  }

  async requireAccess(
    projectId: string,
    userId: string,
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const project = await client.project.findUnique({
      where: { id: projectId },
      select: { id: true, ownerId: true, teamId: true },
    });
    if (!project) {
      throw new NotFoundException(`Projekt "${projectId}" sa nenašiel.`);
    }

    if (!project.teamId) {
      if (project.ownerId !== userId) {
        throw new NotFoundException(`Projekt "${projectId}" sa nenašiel.`);
      }
      return project;
    }

    const teamMembership = await client.teamMember.findUnique({
      where: {
        teamId_userId: { teamId: project.teamId, userId },
      },
      select: { role: true },
    });
    if (!teamMembership) {
      throw new NotFoundException(`Projekt "${projectId}" sa nenašiel.`);
    }
    if (teamManagerRoles.includes(teamMembership.role)) {
      return project;
    }

    const projectMembership = await client.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId } },
      select: { userId: true },
    });
    if (!projectMembership) {
      throw new NotFoundException(`Projekt "${projectId}" sa nenašiel.`);
    }
    return project;
  }

  async canAccess(projectId: string, userId: string): Promise<boolean> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { ownerId: true, teamId: true },
    });
    if (!project) {
      return false;
    }
    if (!project.teamId) {
      return project.ownerId === userId;
    }

    const teamMembership = await this.prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId: project.teamId, userId } },
      select: { role: true },
    });
    if (!teamMembership) {
      return false;
    }
    if (teamManagerRoles.includes(teamMembership.role)) {
      return true;
    }

    return Boolean(
      await this.prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId, userId } },
        select: { userId: true },
      }),
    );
  }

  async requireManager(
    projectId: string,
    userId: string,
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const project = await client.project.findUnique({
      where: { id: projectId },
      select: { id: true, ownerId: true, teamId: true },
    });
    if (!project) {
      throw new NotFoundException(`Projekt "${projectId}" sa nenašiel.`);
    }
    if (!project.teamId) {
      if (project.ownerId !== userId) {
        throw new NotFoundException(`Projekt "${projectId}" sa nenašiel.`);
      }
      return project;
    }

    const membership = await client.teamMember.findUnique({
      where: { teamId_userId: { teamId: project.teamId, userId } },
      select: { role: true },
    });
    if (!membership) {
      throw new NotFoundException(`Projekt "${projectId}" sa nenašiel.`);
    }
    if (!teamManagerRoles.includes(membership.role)) {
      throw new ForbiddenException(
        'Na túto akciu je potrebná rola vlastníka alebo správcu tímu.',
      );
    }
    return project;
  }

  async findAccessibleProjectIds(userId: string): Promise<string[]> {
    const projects = await this.prisma.project.findMany({
      where: accessibleProjectsWhere(userId),
      select: { id: true },
    });
    return projects.map(({ id }) => id);
  }

  async dashboardSummary(userId: string) {
    const [teamCount, projectIds] = await Promise.all([
      this.prisma.teamMember.count({ where: { userId } }),
      this.findAccessibleProjectIds(userId),
    ]);
    const taskCount = projectIds.length
      ? await this.prisma.task.count({
          where: { projectId: { in: projectIds } },
        })
      : 0;

    return {
      teamCount,
      projectCount: projectIds.length,
      taskCount,
    };
  }

  private async lockProject(
    transaction: Prisma.TransactionClient,
    projectId: string,
  ): Promise<void> {
    const projects = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Project" WHERE "id" = ${projectId} FOR UPDATE
    `;
    if (projects.length === 0) {
      throw new NotFoundException(`Projekt "${projectId}" sa nenašiel.`);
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
}
