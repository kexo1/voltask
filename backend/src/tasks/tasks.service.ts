import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { NotificationType, Prisma } from '../generated/prisma/client';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { TaskStatus } from '../generated/prisma/enums';
import { PrismaService } from '../database/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { ProjectsService } from '../projects/projects.service';
import {
  DiscordService,
  type DiscordEmbed,
} from '../notifications/discord.service';
import { NotificationsService } from '../notifications/notifications.service';

const MAX_TASKS_PER_PROJECT = 500;
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 50;

type TaskWebhookAction =
  | { type: 'created' }
  | { type: 'status'; from: TaskStatus; to: TaskStatus }
  | { type: 'assignee'; assigneeId: string | null };

const taskInclude = {
  dependencies: {
    orderBy: { createdAt: 'asc' },
    select: {
      dependsOnId: true,
      dependsOn: {
        select: { id: true, title: true, status: true },
      },
    },
  },
  dependents: {
    orderBy: { createdAt: 'asc' },
    select: {
      taskId: true,
      task: {
        select: { id: true, title: true, status: true },
      },
    },
  },
} satisfies Prisma.TaskInclude;

@Injectable()
export class TasksService {
  private readonly logger = new Logger(TasksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
    private readonly eventsGateway: EventsGateway,
    private readonly discordService: DiscordService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async findAll(
    userId: string,
    projectId?: string,
    pagination: { page: number; limit: number } = {
      page: DEFAULT_PAGE,
      limit: DEFAULT_LIMIT,
    },
  ) {
    let projectIds: string[];
    if (projectId) {
      await this.projectsService.requireAccess(projectId, userId);
      projectIds = [projectId];
    } else {
      projectIds = await this.projectsService.findAccessibleProjectIds(userId);
    }

    if (projectIds.length === 0) {
      return [];
    }

    return this.prisma.task.findMany({
      where: {
        projectId: { in: projectIds },
      },
      include: taskInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
    });
  }

  async create(createTaskDto: CreateTaskDto, creatorId: string) {
    const task = await this.prisma.$transaction(async (transaction) => {
      await this.lockProject(transaction, createTaskDto.projectId);
      await this.projectsService.requireAccess(
        createTaskDto.projectId,
        creatorId,
        transaction,
      );

      const taskCount = await transaction.task.count({
        where: { projectId: createTaskDto.projectId },
      });
      if (taskCount >= MAX_TASKS_PER_PROJECT) {
        throw new ConflictException(
          `Projekt môže mať najviac ${MAX_TASKS_PER_PROJECT} úloh.`,
        );
      }

      if (createTaskDto.assigneeId) {
        await this.ensureProjectMember(
          transaction,
          createTaskDto.projectId,
          createTaskDto.assigneeId,
        );
      }

      return transaction.task.create({
        data: {
          title: createTaskDto.title,
          description: createTaskDto.description || null,
          status: createTaskDto.status,
          projectId: createTaskDto.projectId,
          creatorId,
          assigneeId: createTaskDto.assigneeId ?? null,
        },
        include: taskInclude,
      });
    });

    this.eventsGateway.emitToProject(task.projectId, 'task:created', task);
    this.notifyTaskWebhook(task, creatorId, { type: 'created' });

    if (task.assigneeId && task.assigneeId !== creatorId) {
      await this.notifyTaskAssigned(task, task.assigneeId);
    }

    return task;
  }

  async update(id: string, updateTaskDto: UpdateTaskDto, userId: string) {
    const hasChanges =
      updateTaskDto.title !== undefined ||
      updateTaskDto.description !== undefined ||
      updateTaskDto.status !== undefined ||
      updateTaskDto.assigneeId !== undefined;

    if (!hasChanges) {
      throw new BadRequestException(
        'Je potrebné zadať aspoň jedno pole úlohy.',
      );
    }

    const result = await this.prisma.$transaction(async (transaction) => {
      await this.lockProject(transaction, updateTaskDto.projectId);
      await this.projectsService.requireAccess(
        updateTaskDto.projectId,
        userId,
        transaction,
      );

      const existing = await transaction.task.findFirst({
        where: { id, projectId: updateTaskDto.projectId },
        select: { id: true, status: true, assigneeId: true },
      });
      if (!existing) {
        throw new NotFoundException(`Úloha "${id}" sa nenašla.`);
      }

      if (
        updateTaskDto.status !== undefined &&
        updateTaskDto.status !== existing.status
      ) {
        await this.assertDependenciesDone(
          id,
          updateTaskDto.status,
          transaction,
        );
      }

      if (typeof updateTaskDto.assigneeId === 'string') {
        await this.ensureProjectMember(
          transaction,
          updateTaskDto.projectId,
          updateTaskDto.assigneeId,
        );
      }

      const task = await transaction.task.update({
        where: { id },
        data: {
          ...(updateTaskDto.title !== undefined
            ? { title: updateTaskDto.title }
            : {}),
          ...(updateTaskDto.description !== undefined
            ? { description: updateTaskDto.description || null }
            : {}),
          ...(updateTaskDto.status !== undefined
            ? { status: updateTaskDto.status }
            : {}),
          ...(updateTaskDto.assigneeId !== undefined
            ? { assigneeId: updateTaskDto.assigneeId }
            : {}),
        },
        include: taskInclude,
      });
      return {
        task,
        previousStatus: existing.status,
        previousAssigneeId: existing.assigneeId,
      };
    });
    const updatedTask = result.task;

    this.eventsGateway.emitToProject(
      updatedTask.projectId,
      'task:updated',
      updatedTask,
    );
    if (result.previousStatus !== updatedTask.status) {
      this.notifyTaskWebhook(updatedTask, userId, {
        type: 'status',
        from: result.previousStatus,
        to: updatedTask.status,
      });
    }
    if (result.previousAssigneeId !== updatedTask.assigneeId) {
      this.notifyTaskWebhook(updatedTask, userId, {
        type: 'assignee',
        assigneeId: updatedTask.assigneeId,
      });
    }
    if (
      updatedTask.assigneeId &&
      updatedTask.assigneeId !== result.previousAssigneeId &&
      updatedTask.assigneeId !== userId
    ) {
      await this.notifyTaskAssigned(updatedTask, updatedTask.assigneeId);
    }
    if (
      result.previousStatus !== TaskStatus.DONE &&
      updatedTask.status === TaskStatus.DONE
    ) {
      await this.notifyUnblockedDependents(updatedTask, userId);
    }

    return updatedTask;
  }

  async updateStatus(
    id: string,
    projectId: string,
    status: TaskStatus,
    userId: string,
  ) {
    const result = await this.prisma.$transaction(async (transaction) => {
      await this.lockProject(transaction, projectId);
      await this.projectsService.requireAccess(projectId, userId, transaction);

      const task = await transaction.task.findFirst({
        where: { id, projectId },
        select: { id: true, status: true },
      });

      if (!task) {
        throw new NotFoundException(`Úloha "${id}" sa nenašla.`);
      }

      if (task.status !== status) {
        await this.assertDependenciesDone(id, status, transaction);
      }

      const updatedTask = await transaction.task.update({
        where: { id, projectId },
        data: { status },
        include: taskInclude,
      });

      return { task, updatedTask };
    });
    const { task, updatedTask } = result;

    this.eventsGateway.emitToProject(
      updatedTask.projectId,
      'task:updated',
      updatedTask,
    );
    if (task.status !== updatedTask.status) {
      this.notifyTaskWebhook(updatedTask, userId, {
        type: 'status',
        from: task.status,
        to: updatedTask.status,
      });
    }
    if (
      task.status !== TaskStatus.DONE &&
      updatedTask.status === TaskStatus.DONE
    ) {
      await this.notifyUnblockedDependents(updatedTask, userId);
    }

    return updatedTask;
  }

  private async assertDependenciesDone(
    taskId: string,
    targetStatus: TaskStatus,
    transaction: Prisma.TransactionClient,
  ): Promise<void> {
    if (
      targetStatus !== TaskStatus.IN_PROGRESS &&
      targetStatus !== TaskStatus.DONE
    ) {
      return;
    }

    const dependencies = await transaction.taskDependency.findMany({
      where: { taskId },
      select: {
        dependsOn: {
          select: { id: true, title: true, status: true },
        },
      },
    });

    const blockingTasks = dependencies
      .map((dependency) => dependency.dependsOn)
      .filter((dependency) => dependency.status !== TaskStatus.DONE);

    if (blockingTasks.length > 0) {
      throw new ConflictException({
        statusCode: 409,
        message: 'Úloha je blokovaná nedokončenými závislosťami',
        blockingTasks,
      });
    }
  }

  async addDependency(
    taskId: string,
    projectId: string,
    dependsOnId: string,
    userId: string,
  ) {
    if (taskId === dependsOnId) {
      throw new BadRequestException('Úloha nemôže závisieť sama od seba');
    }

    const updatedTask = await this.prisma.$transaction(async (transaction) => {
      await this.lockProject(transaction, projectId);
      await this.projectsService.requireAccess(projectId, userId, transaction);

      const tasks = await transaction.task.findMany({
        where: { projectId, id: { in: [taskId, dependsOnId] } },
        select: { id: true },
      });

      if (!tasks.some((t) => t.id === taskId)) {
        throw new NotFoundException(`Úloha "${taskId}" sa nenašla.`);
      }
      if (!tasks.some((t) => t.id === dependsOnId)) {
        throw new NotFoundException(
          `Úloha "${dependsOnId}" sa nenašla.`,
        );
      }

      const existing = await transaction.taskDependency.findUnique({
        where: { taskId_dependsOnId: { taskId, dependsOnId } },
        select: { taskId: true },
      });
      if (existing) {
        throw new ConflictException('Táto závislosť už existuje');
      }

      const projectDependencies = await transaction.taskDependency.findMany({
        where: { task: { projectId } },
        select: { taskId: true, dependsOnId: true },
      });

      if (this.wouldCreateCycle(projectDependencies, taskId, dependsOnId)) {
        throw new BadRequestException(
          'Pridaním tejto závislosti by vznikol cyklus',
        );
      }

      await transaction.taskDependency.create({
        data: { taskId, dependsOnId },
      });

      return transaction.task.findUniqueOrThrow({
        where: { id: taskId },
        include: taskInclude,
      });
    });

    this.eventsGateway.emitToProject(
      updatedTask.projectId,
      'task:updated',
      updatedTask,
    );

    return updatedTask;
  }

  async removeDependency(
    taskId: string,
    projectId: string,
    dependsOnId: string,
    userId: string,
  ) {
    const updatedTask = await this.prisma.$transaction(async (transaction) => {
      await this.lockProject(transaction, projectId);
      await this.projectsService.requireAccess(projectId, userId, transaction);

      const task = await transaction.task.findFirst({
        where: { id: taskId, projectId },
        select: { id: true },
      });
      if (!task) {
        throw new NotFoundException(`Úloha "${taskId}" sa nenašla.`);
      }

      const deleted = await transaction.taskDependency.deleteMany({
        where: { taskId, dependsOnId },
      });
      if (deleted.count === 0) {
        throw new NotFoundException('Závislosť úlohy nebola nájdená');
      }

      return transaction.task.findUniqueOrThrow({
        where: { id: taskId },
        include: taskInclude,
      });
    });

    this.eventsGateway.emitToProject(
      updatedTask.projectId,
      'task:updated',
      updatedTask,
    );

    return updatedTask;
  }

  async delete(id: string, projectId: string, userId: string) {
    await this.projectsService.requireAccess(projectId, userId);
    const task = await this.prisma.task.findFirst({
      where: { id, projectId },
      select: { id: true },
    });
    if (!task) {
      throw new NotFoundException(`Úloha "${id}" sa nenašla.`);
    }
    await this.prisma.task.delete({ where: { id } });

    this.eventsGateway.emitToProject(projectId, 'task:deleted', {
      projectId,
      taskId: id,
    });

    return { success: true };
  }

  private wouldCreateCycle(
    edges: Array<{ taskId: string; dependsOnId: string }>,
    taskId: string,
    dependsOnId: string,
  ): boolean {
    const adjacency = new Map<string, string[]>();
    for (const edge of edges) {
      const list = adjacency.get(edge.taskId) ?? [];
      list.push(edge.dependsOnId);
      adjacency.set(edge.taskId, list);
    }

    const visited = new Set<string>();
    const queue = [dependsOnId];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current === taskId) {
        return true;
      }
      if (visited.has(current)) {
        continue;
      }
      visited.add(current);
      for (const next of adjacency.get(current) ?? []) {
        if (!visited.has(next)) {
          queue.push(next);
        }
      }
    }

    return false;
  }

  private notifyTaskWebhook(
    task: { title: string; projectId: string },
    actorId: string,
    action: TaskWebhookAction,
  ): void {
    void this.sendTaskWebhookNotification(task, actorId, action).catch(() => {
      this.logger.error('Task webhook notification could not be prepared');
    });
  }

  private async sendTaskWebhookNotification(
    task: { title: string; projectId: string },
    actorId: string,
    action: TaskWebhookAction,
  ): Promise<void> {
    const project = await this.prisma.project.findUnique({
      where: { id: task.projectId },
      select: { name: true, discordWebhookUrl: true },
    });
    if (!project?.discordWebhookUrl) {
      return;
    }

    const [actor, assignee] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: actorId },
        select: { displayName: true },
      }),
      action.type === 'assignee' && action.assigneeId
        ? this.prisma.user.findUnique({
            where: { id: action.assigneeId },
            select: { displayName: true },
          })
        : Promise.resolve(null),
    ]);

    if (!actor) {
      throw new Error('Task webhook actor was not found');
    }

    let actionDescription: string;
    let color: number | undefined;
    switch (action.type) {
      case 'created':
        actionDescription = 'Úloha bola vytvorená';
        break;
      case 'status':
        actionDescription = `Zmena stavu z ${action.from} na ${action.to}`;
        if (action.to === TaskStatus.DONE) {
          color = 0x2ecc71;
        }
        break;
      case 'assignee':
        actionDescription = action.assigneeId
          ? `Nový riešiteľ: ${assignee?.displayName ?? 'Neznámy používateľ'}`
          : 'Riešiteľ bol odobratý';
        break;
    }

    const embed: DiscordEmbed = {
      title: task.title,
      color,
      fields: [
        { name: 'Projekt', value: project.name },
        { name: 'Akcia', value: actionDescription },
        { name: 'Zmenil', value: actor.displayName },
      ],
    };
    await this.discordService.sendToWebhook(
      project.discordWebhookUrl,
      embed,
    );
  }

  private async notifyTaskAssigned(
    task: { title: string; projectId: string },
    assigneeId: string,
  ): Promise<void> {
    try {
      await this.notificationsService.createNotification({
        userId: assigneeId,
        type: NotificationType.TASK_ASSIGNED,
        title: 'Priradená úloha',
        message: `Bola vám priradená úloha „${task.title}“.`,
        link: `/projects/${task.projectId}`,
      });
    } catch (error) {
      this.logger.error(
        'Nepodarilo sa vytvoriť notifikáciu pri priradení úlohy.',
        error as Error,
      );
    }
  }

  private async notifyUnblockedDependents(
    completedTask: {
      title: string;
      projectId: string;
      dependents: Array<{ taskId: string }>;
    },
    actorId: string,
  ): Promise<void> {
    const dependentIds = completedTask.dependents.map((item) => item.taskId);
    if (dependentIds.length === 0) {
      return;
    }

    try {
      const dependentTasks = await this.prisma.task.findMany({
        where: {
          id: { in: dependentIds },
          projectId: completedTask.projectId,
          status: { not: TaskStatus.DONE },
          assigneeId: { not: null },
        },
        select: {
          id: true,
          title: true,
          assigneeId: true,
          dependencies: {
            select: {
              dependsOn: {
                select: { status: true },
              },
            },
          },
        },
      });

      const notifications = dependentTasks
        .filter(
          (depTask) =>
            depTask.assigneeId !== null &&
            depTask.assigneeId !== actorId &&
            depTask.dependencies.every(
              (dependency) => dependency.dependsOn.status === TaskStatus.DONE,
            ),
        )
        .map((depTask) => ({
          userId: depTask.assigneeId as string,
          type: NotificationType.TASK_UNBLOCKED,
          title: 'Úloha bola odblokovaná',
          message: `Úloha „${depTask.title}“ je odblokovaná po dokončení úlohy „${completedTask.title}“.`,
          link: `/projects/${completedTask.projectId}`,
        }));

      await this.notificationsService.createManyNotifications(notifications);
    } catch (error) {
      this.logger.error(
        'Nepodarilo sa vytvoriť notifikácie pre odblokované úlohy.',
        error as Error,
      );
    }
  }

  private async ensureProjectMember(
    transaction: Prisma.TransactionClient,
    projectId: string,
    userId: string,
  ): Promise<void> {
    const assigneeMembership = await transaction.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId,
          userId,
        },
      },
      select: { userId: true },
    });

    if (!assigneeMembership) {
      throw new BadRequestException(
        'Riešiteľ musí byť členom tohto projektu.',
      );
    }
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
}
