import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { NotificationType } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import { EventsGateway } from '../events/events.gateway';

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const READ_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const UNREAD_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export type CreateNotificationInput = {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string | null;
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsGateway: EventsGateway,
  ) {}

  async createNotification(input: CreateNotificationInput) {
    const notification = await this.prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        link: input.link ?? null,
      },
    });

    this.eventsGateway.emitToUser(
      notification.userId,
      'notification:new',
      notification,
    );

    return notification;
  }

  async createManyNotifications(inputs: CreateNotificationInput[]) {
    if (inputs.length === 0) {
      return [];
    }

    const notifications = await this.prisma.$transaction(
      inputs.map((input) =>
        this.prisma.notification.create({
          data: {
            userId: input.userId,
            type: input.type,
            title: input.title,
            message: input.message,
            link: input.link ?? null,
          },
        }),
      ),
    );

    for (const notification of notifications) {
      this.eventsGateway.emitToUser(
        notification.userId,
        'notification:new',
        notification,
      );
    }

    return notifications;
  }

  async findForUser(
    userId: string,
    options: { page?: number; limit?: number; unreadOnly?: boolean } = {},
  ) {
    const page = options.page ?? DEFAULT_PAGE;
    const limit = options.limit ?? DEFAULT_LIMIT;
    const unreadOnly = options.unreadOnly ?? false;

    const where = {
      userId,
      ...(unreadOnly ? { readAt: null } : {}),
    };

    const [items, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: { userId, readAt: null },
      }),
    ]);

    return {
      items,
      unreadCount,
      total,
      page,
      limit,
    };
  }

  async markAsRead(notificationId: string, userId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });

    if (!existing) {
      throw new NotFoundException('Notifikácia sa nenašla.');
    }

    if (existing.readAt) {
      return existing;
    }

    return this.prisma.notification.update({
      where: { id: existing.id },
      data: { readAt: new Date() },
    });
  }

  async markAllAsRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });

    return {
      success: true,
      updatedCount: result.count,
    };
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupOldNotifications(): Promise<void> {
    const readCutoff = new Date(Date.now() - READ_RETENTION_MS);
    const unreadCutoff = new Date(Date.now() - UNREAD_RETENTION_MS);

    const result = await this.prisma.notification.deleteMany({
      where: {
        OR: [
          { readAt: { not: null }, createdAt: { lt: readCutoff } },
          { readAt: null, createdAt: { lt: unreadCutoff } },
        ],
      },
    });

    if (result.count > 0) {
      this.logger.log(`Odstránených ${result.count} starých notifikácií.`);
    }
  }
}
