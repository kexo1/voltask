import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../database/prisma.service';
import { ACCESS_COOKIE, readCookie } from '../auth/auth-cookies';
import { ProjectsService } from '../projects/projects.service';

@Injectable()
@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL ?? 'http://localhost:5173',
    credentials: true,
  },
})
export class EventsGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
  ) {}

  afterInit(server: Server) {
    server.use(async (client, next) => {
      const configuredOrigin =
        process.env.FRONTEND_URL ?? 'http://localhost:5173';
      let allowedOrigin: string;
      try {
        allowedOrigin = new URL(configuredOrigin).origin;
      } catch {
        next(new Error('FRONTEND_URL must be a valid origin'));
        return;
      }

      if (client.handshake.headers.origin !== allowedOrigin) {
        next(new Error('Prístup z tejto webovej adresy nie je povolený.'));
        return;
      }

      const token = readCookie(
        client.handshake.headers.cookie,
        ACCESS_COOKIE,
      );
      if (!token) {
        next(new Error('Vyžaduje sa prihlásenie'));
        return;
      }

      let payload: { sub?: unknown; email?: unknown; sid?: unknown };
      try {
        payload = await this.jwtService.verifyAsync<{
          sub?: unknown;
          email?: unknown;
          sid?: unknown;
        }>(token);
      } catch {
        next(new Error('Vyžaduje sa prihlásenie'));
        return;
      }

      if (
        typeof payload.sub !== 'string' ||
        typeof payload.email !== 'string' ||
        typeof payload.sid !== 'string'
      ) {
        next(new Error('Vyžaduje sa prihlásenie'));
        return;
      }

      let session: { user: { id: string; email: string } } | null;
      try {
        session = await this.prisma.authSession.findFirst({
          where: {
            id: payload.sid,
            userId: payload.sub,
            expiresAt: { gt: new Date() },
          },
          select: { user: { select: { id: true, email: true } } },
        });
      } catch (error) {
        next(
          error instanceof Error
            ? error
            : new Error('Overenie prihlasovacej relácie zlyhalo.'),
        );
        return;
      }
      if (!session || session.user.email !== payload.email) {
        next(new Error('Vyžaduje sa prihlásenie'));
        return;
      }

      client.data.userId = session.user.id;
      next();
    });
  }

  async handleConnection(client: Socket) {
    const userId = client.data.userId;
    if (typeof userId === 'string') {
      await client.join(`user:${userId}`);
    }
  }

  @SubscribeMessage('joinTeam')
  async handleJoinTeam(
    @MessageBody() teamId: unknown,
    @ConnectedSocket() client: Socket,
  ) {
    if (typeof teamId !== 'string' || teamId.length === 0) {
      throw new WsException('Vyžaduje sa platné ID tímu.');
    }

    const userId = client.data.userId;
    if (typeof userId !== 'string') {
      throw new WsException('Vyžaduje sa prihlásenie');
    }

    const membership = await this.prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId, userId } },
      select: { teamId: true },
    });
    if (!membership) {
      throw new WsException('Tím sa nenašiel.');
    }

    await client.join(`team:${teamId}`);
    return { joined: teamId };
  }

  @SubscribeMessage('joinProject')
  async handleJoinProject(
    @MessageBody() projectId: unknown,
    @ConnectedSocket() client: Socket,
  ) {
    if (typeof projectId !== 'string' || projectId.length === 0) {
      throw new WsException('Vyžaduje sa platné ID projektu.');
    }

    const userId = client.data.userId;
    if (typeof userId !== 'string') {
      throw new WsException('Vyžaduje sa prihlásenie');
    }
    if (!(await this.projectsService.canAccess(projectId, userId))) {
      throw new WsException('Projekt sa nenašiel.');
    }

    await client.join(`project:${projectId}`);
    return { joined: projectId };
  }

  removeTeamAccess(userId: string, teamId: string, projectIds: string[]) {
    this.server?.in(`user:${userId}`).socketsLeave([
      `team:${teamId}`,
      ...projectIds.map((id) => `project:${id}`),
    ]);
  }

  emitToTeam(teamId: string, event: string, payload: unknown) {
    this.server.to(`team:${teamId}`).emit(event, payload);
  }

  emitToProject(projectId: string, event: string, payload: unknown) {
    this.server.to(`project:${projectId}`).emit(event, payload);
  }

  emitToUser(userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }
}
