import type { Prisma } from '../generated/prisma/client';
import { teamManagerRoles } from '../teams/team-permissions';

export function accessibleProjectsWhere(
  userId: string,
): Prisma.ProjectWhereInput {
  return {
    OR: [
      { teamId: null, ownerId: userId },
      {
        team: {
          is: {
            members: { some: { userId, role: { in: teamManagerRoles } } },
          },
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
