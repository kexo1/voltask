import { type INestApplication } from '@nestjs/common';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp } from './setup-app';

const origin = 'http://localhost:5173';
const password = 'BezpecneHeslo123!';
const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function cookieHeader(cookies: unknown): string {
  const values = Array.isArray(cookies)
    ? cookies.filter((value): value is string => typeof value === 'string')
    : [];

  // Pre ďalšie požiadavky stačia dvojice cookie názov=hodnota.
  return values.map((value) => value.split(';')[0]).join('; ');
}

describe('E2E: Tímy', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ownerId = '';
  let memberId = '';
  let otherMemberId = '';
  let ownerCookies = '';
  let memberCookies = '';
  let otherMemberCookies = '';
  const userIds: string[] = [];
  const teamIds: string[] = [];

  // Každý účet dostane platnú reláciu cez skutočný prihlasovací endpoint.
  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);

    // Jedinečný suffix umožňuje testy opakovane spúšťať bez kolízií e-mailov.
    const accounts = [
      {
        email: `teams_owner_${suffix}@voltask.test`,
        displayName: 'Vlastník tímu',
      },
      {
        email: `teams_member_${suffix}@voltask.test`,
        displayName: 'Člen tímu',
      },
      {
        email: `teams_other_${suffix}@voltask.test`,
        displayName: 'Ďalší člen tímu',
      },
    ];

    const [owner, member, otherMember] = accounts;
    // Testovacie účty vytvárame priamo, aby sme nevyčerpali limit registrácie.
    for (const account of accounts) {
      const user = await prisma.user.create({
        data: {
          ...account,
          passwordHash: await hash(password, 12),
        },
      });
      userIds.push(user.id);

      const loginResponse = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('Origin', origin)
        .send({ email: account.email, password });

      expect(loginResponse.status).toBe(201);
      // Cookie z prihlasovacej odpovede použijú testy pri chránených endpointoch.
      if (account === owner) {
        ownerId = user.id;
        ownerCookies = cookieHeader(loginResponse.headers['set-cookie']);
      } else if (account === member) {
        memberId = user.id;
        memberCookies = cookieHeader(loginResponse.headers['set-cookie']);
      } else if (account === otherMember) {
        otherMemberId = user.id;
        otherMemberCookies = cookieHeader(loginResponse.headers['set-cookie']);
      }
    }
  });

  afterAll(async () => {
    // Mažeme iba dáta vytvorené týmto testovacím súborom.
    // Tímy mažeme pred účtami, aby sa najprv odstránili ich naviazané členstvá.
    if (prisma && teamIds.length > 0) {
      await prisma.team.deleteMany({ where: { id: { in: teamIds } } });
    }
    if (prisma && userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (app) {
      await app.close();
    }
  });

  async function createTeamThroughApi(name: string) {
    // Tento helper používa endpoint, aby sa otestovalo aj samotné vytvorenie tímu.
    const response = await request(app.getHttpServer())
      .post('/api/teams')
      .set('Origin', origin)
      .set('Cookie', ownerCookies)
      .send({ name });

    expect(response.status).toBe(201);
    teamIds.push(response.body.id);
    return response;
  }

  async function createTeamFixture(name: string) {
    // Ostatné scenáre potrebujú tím ako vstup, nie ďalšie volanie limitovaného endpointu.
    const team = await prisma.team.create({ data: { name } });
    teamIds.push(team.id);
    await prisma.teamMember.create({
      data: { teamId: team.id, userId: ownerId, role: 'OWNER' },
    });
    return team;
  }

  async function inviteAndAccept(
    teamId: string,
    email: string,
    inviteeCookies: string,
  ) {
    // Do tímu sa vstupuje výhradne cez pozvánku a jej prijatie.
    const inviteResponse = await request(app.getHttpServer())
      .post(`/api/teams/${teamId}/invitations`)
      .set('Origin', origin)
      .set('Cookie', ownerCookies)
      .send({ email });
    expect(inviteResponse.status).toBe(201);

    return request(app.getHttpServer())
      .post(`/api/invitations/${inviteResponse.body.id}/accept`)
      .set('Origin', origin)
      .set('Cookie', inviteeCookies);
  }

  it('vytvorí tím a priradí jeho tvorcovi rolu OWNER', async () => {
    const createResponse = await createTeamThroughApi('Tím na vytvorenie');

    expect(createResponse.body).toMatchObject({
      name: 'Tím na vytvorenie',
      description: null,
    });
    expect(createResponse.body.id).toBeTruthy();

    // Rolu vlastníka overíme v detaile, keďže POST vracia iba základný tím.
    const detailResponse = await request(app.getHttpServer())
      .get(`/api/teams/${createResponse.body.id}`)
      .set('Cookie', ownerCookies);

    expect(detailResponse.status).toBe(200);
    expect(detailResponse.body.members).toContainEqual(
      expect.objectContaining({
        role: 'OWNER',
        user: expect.objectContaining({ id: ownerId }),
      }),
    );
  });

  it('vlastník upraví názov tímu', async () => {
    const team = await createTeamFixture('Pôvodný názov');
    const response = await request(app.getHttpServer())
      .patch(`/api/teams/${team.id}`)
      .set('Origin', origin)
      .set('Cookie', ownerCookies)
      .send({ name: 'Upravený názov' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: team.id,
      name: 'Upravený názov',
    });
  });

  it('vlastník pozve a odstráni člena tímu', async () => {
    const team = await createTeamFixture('Tím členstva');
    const acceptResponse = await inviteAndAccept(
      team.id,
      `teams_member_${suffix}@voltask.test`,
      memberCookies,
    );

    expect(acceptResponse.status).toBe(201);
    expect(acceptResponse.body.membership).toMatchObject({
      teamId: team.id,
      userId: memberId,
      role: 'MEMBER',
      user: { id: memberId },
    });

    const removeResponse = await request(app.getHttpServer())
      .delete(`/api/teams/${team.id}/members/${memberId}`)
      .set('Origin', origin)
      .set('Cookie', ownerCookies);

    expect(removeResponse.status).toBe(200);
    expect(removeResponse.body).toEqual({ success: true });

    // Detail potvrdí, že odstránený člen už v tíme nezostal.
    const detailResponse = await request(app.getHttpServer())
      .get(`/api/teams/${team.id}`)
      .set('Cookie', ownerCookies);
    expect(detailResponse.body.members).toHaveLength(1);
  });

  it.each(['MEMBER', 'ADMIN'] as const)('používateľ s rolou %s môže opustiť tím', async (role) => {
    const team = await createTeamFixture(`Odchod ${role}`);
    await prisma.teamMember.create({ data: { teamId: team.id, userId: memberId, role } });
    const project = await prisma.project.create({
      data: {
        teamId: team.id,
        ownerId: ownerId,
        name: 'Tímový projekt',
        members: { create: { userId: memberId } },
      },
    });
    const task = await prisma.task.create({
      data: { title: 'Priradená úloha', projectId: project.id, creatorId: ownerId, assigneeId: memberId },
    });

    const response = await request(app.getHttpServer())
      .delete(`/api/teams/${team.id}/members/me`)
      .set('Origin', origin)
      .set('Cookie', memberCookies);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true });
    const members = await prisma.teamMember.findMany({
      where: { teamId: team.id },
      select: { userId: true, role: true },
    });
    expect(members).toEqual([{ userId: ownerId, role: 'OWNER' }]);
    expect(await prisma.projectMember.count({ where: { projectId: project.id, userId: memberId } })).toBe(0);
    expect(await prisma.task.findUnique({ where: { id: task.id }, select: { assigneeId: true } }))
      .toEqual({ assigneeId: null });

    const projectResponse = await request(app.getHttpServer())
      .get(`/api/projects/${project.id}`)
      .set('Cookie', memberCookies);
    expect(projectResponse.status).toBe(404);

    const ownerResponse = await request(app.getHttpServer())
      .delete(`/api/teams/${team.id}/members/me`)
      .set('Origin', origin)
      .set('Cookie', ownerCookies);
    expect(ownerResponse.status).toBe(403);
  });

  it('vlastník povýši člena na ADMIN a pôvodný vlastník zostane jediným OWNER', async () => {
    const team = await createTeamFixture('Tím rolí');
    const acceptResponse = await inviteAndAccept(
      team.id,
      `teams_member_${suffix}@voltask.test`,
      memberCookies,
    );
    expect(acceptResponse.status).toBe(201);

    const promoteResponse = await request(app.getHttpServer())
      .patch(`/api/teams/${team.id}/members/${memberId}/role`)
      .set('Origin', origin)
      .set('Cookie', ownerCookies)
      .send({ role: 'OWNER' });
    expect(promoteResponse.status).toBe(200);
    expect(promoteResponse.body.role).toBe('ADMIN');

    const ownerRows = await prisma.teamMember.findMany({
      where: { teamId: team.id, role: 'OWNER' },
      select: { userId: true },
    });
    expect(ownerRows).toEqual([{ userId: ownerId }]);

    const renameResponse = await request(app.getHttpServer())
      .patch(`/api/teams/${team.id}`)
      .set('Origin', origin)
      .set('Cookie', memberCookies)
      .send({ name: 'Premenovaný správcom' });
    expect(renameResponse.status).toBe(200);

    const changeOwnerResponse = await request(app.getHttpServer())
      .patch(`/api/teams/${team.id}/members/${ownerId}/role`)
      .set('Origin', origin)
      .set('Cookie', memberCookies)
      .send({ role: 'MEMBER' });
    expect(changeOwnerResponse.status).toBe(403);

    const removeOwnerResponse = await request(app.getHttpServer())
      .delete(`/api/teams/${team.id}/members/${ownerId}`)
      .set('Origin', origin)
      .set('Cookie', memberCookies);
    expect(removeOwnerResponse.status).toBe(403);

    const deleteTeamResponse = await request(app.getHttpServer())
      .delete(`/api/teams/${team.id}`)
      .set('Origin', origin)
      .set('Cookie', memberCookies);
    expect(deleteTeamResponse.status).toBe(403);

    const demoteResponse = await request(app.getHttpServer())
      .patch(`/api/teams/${team.id}/members/${memberId}/role`)
      .set('Origin', origin)
      .set('Cookie', ownerCookies)
      .send({ role: 'MEMBER' });
    expect(demoteResponse.status).toBe(200);
    expect(demoteResponse.body.role).toBe('MEMBER');
  });

  it('člen tímu nemôže meniť roly ani odstraňovať členov', async () => {
    const team = await createTeamFixture('Tím oprávnení');
    const memberResponse = await inviteAndAccept(
      team.id,
      `teams_member_${suffix}@voltask.test`,
      memberCookies,
    );
    const otherMemberResponse = await inviteAndAccept(
      team.id,
      `teams_other_${suffix}@voltask.test`,
      otherMemberCookies,
    );
    expect(memberResponse.status).toBe(201);
    expect(otherMemberResponse.status).toBe(201);
    expect(otherMemberResponse.body.membership.userId).toBe(otherMemberId);

    // Člen skúša spravovať iného používateľa, nie sám seba.
    const roleResponse = await request(app.getHttpServer())
      .patch(`/api/teams/${team.id}/members/${otherMemberId}/role`)
      .set('Origin', origin)
      .set('Cookie', memberCookies)
      .send({ role: 'OWNER' });
    expect(roleResponse.status).toBe(403);

    const removeResponse = await request(app.getHttpServer())
      .delete(`/api/teams/${team.id}/members/${otherMemberId}`)
      .set('Origin', origin)
      .set('Cookie', memberCookies);
    expect(removeResponse.status).toBe(403);
  });

  it('vráti 404 pri neexistujúcom tíme', async () => {
    // Neexistujúce ID sa overí pri čítaní aj pri zmene tímu.
    const missingTeamId = `missing-team-${suffix}`;
    const getResponse = await request(app.getHttpServer())
      .get(`/api/teams/${missingTeamId}`)
      .set('Cookie', ownerCookies);
    expect(getResponse.status).toBe(404);

    const updateResponse = await request(app.getHttpServer())
      .patch(`/api/teams/${missingTeamId}`)
      .set('Origin', origin)
      .set('Cookie', ownerCookies)
      .send({ name: 'Nový názov' });
    expect(updateResponse.status).toBe(404);
  });

  it('odmietne nevalidný názov tímu a e-mail člena', async () => {
    // Dve neplatné hodnoty precvičia validáciu tímu aj pridávania člena.
    const invalidTeamResponse = await request(app.getHttpServer())
      .post('/api/teams')
      .set('Origin', origin)
      .set('Cookie', ownerCookies)
      .send({ name: '' });
    expect(invalidTeamResponse.status).toBe(400);

    const team = await createTeamFixture('Tím na validáciu');
    const invalidInvitationResponse = await request(app.getHttpServer())
      .post(`/api/teams/${team.id}/invitations`)
      .set('Origin', origin)
      .set('Cookie', ownerCookies)
      .send({ email: 'neplatny-email' });
    expect(invalidInvitationResponse.status).toBe(400);
  });

  it('vráti 401 pri požiadavkách bez prihlásenia', async () => {
    const team = await createTeamFixture('Tím na anonymný prístup');

    // Overíme anonymné čítanie aj mutácie, ktoré vyžadujú prihlásenie.
    const listResponse = await request(app.getHttpServer()).get('/api/teams');
    expect(listResponse.status).toBe(401);

    const createResponse = await request(app.getHttpServer())
      .post('/api/teams')
      .set('Origin', origin)
      .send({ name: 'Anonymný tím' });
    expect(createResponse.status).toBe(401);

    const updateResponse = await request(app.getHttpServer())
      .patch(`/api/teams/${team.id}`)
      .set('Origin', origin)
      .send({ name: 'Anonymná zmena' });
    expect(updateResponse.status).toBe(401);
  });
});
