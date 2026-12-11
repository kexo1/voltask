import { apiFetch } from '../shared/api/apiFetch'
import { getAuthError } from './authApi'

export type Team = { id: string; name: string }
export type WorkspaceUser = { id: string; displayName: string }
export type TeamRole = 'OWNER' | 'ADMIN' | 'MEMBER'

export function canManageTeam(role: TeamRole) {
  return role === 'OWNER' || role === 'ADMIN'
}
export type TeamDetail = Team & {
  members: { role: TeamRole; avatarColor: string | null; user: WorkspaceUser }[]
  projects: { id: string }[]
}
export type TeamInvitation = {
  id: string
  teamId: string
  invitedUserId: string
  invitedById: string
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED'
  createdAt: string
  respondedAt: string | null
  expiresAt: string
  team: { id: string; name: string; description: string | null }
  invitedUser: WorkspaceUser & { email: string }
  invitedBy: WorkspaceUser & { email: string }
}
export type ProjectMember = { userId: string; user: WorkspaceUser }
export type Project = {
  id: string
  ownerId: string
  name: string
  description: string | null
  // Backend vracia iba informáciu o existencii webhooku, nikdy jeho tajnú URL.
  hasDiscordWebhook: boolean
  team: Team | null
  members: ProjectMember[]
  taskCount: number
}
export type DashboardSummary = { teamCount: number; projectCount: number; taskCount: number }

export class WorkspaceRequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = 'WorkspaceRequestError'
  }
}

export async function requestWorkspace<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await apiFetch(`/api${path}`, options)
  if (!response.ok) {
    throw new WorkspaceRequestError(response.status, await getAuthError(response))
  }
  return response.json() as Promise<T>
}

export function getTeams() {
  return requestWorkspace<Team[]>('/teams')
}

export function getTeam(id: string) {
  return requestWorkspace<TeamDetail>(`/teams/${encodeURIComponent(id)}`)
}

export function updateTeam(id: string, name: string) {
  return requestWorkspace<Team>(`/teams/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  })
}

export function updateMyTeamAvatarColor(teamId: string, avatarColor: string | null) {
  return requestWorkspace<{ avatarColor: string | null }>(
    `/teams/${encodeURIComponent(teamId)}/members/me/avatar-color`,
    { method: 'PATCH', body: JSON.stringify({ avatarColor }) },
  )
}

export function updateTeamMemberRole(teamId: string, userId: string, role: TeamRole) {
  return requestWorkspace<{ role: TeamRole }>(
    `/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}/role`,
    {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    },
  )
}

export function leaveTeam(teamId: string) {
  return requestWorkspace<{ success: true }>(`/teams/${encodeURIComponent(teamId)}/members/me`, {
    method: 'DELETE',
  })
}

export function removeTeamMember(teamId: string, userId: string) {
  return requestWorkspace<{ success: true }>(
    `/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  )
}

export function getTeamInvitations(teamId: string) {
  return requestWorkspace<TeamInvitation[]>(
    `/teams/${encodeURIComponent(teamId)}/invitations`,
  )
}

export function createTeamInvitation(teamId: string, email: string) {
  return requestWorkspace<TeamInvitation>(
    `/teams/${encodeURIComponent(teamId)}/invitations`,
    {
      method: 'POST',
      body: JSON.stringify({ email }),
    },
  )
}

export function cancelTeamInvitation(teamId: string, invitationId: string) {
  return requestWorkspace<{ success: true }>(
    `/teams/${encodeURIComponent(teamId)}/invitations/${encodeURIComponent(invitationId)}`,
    { method: 'DELETE' },
  )
}

export function getMyTeamInvitations() {
  return requestWorkspace<TeamInvitation[]>('/invitations/me')
}

export function acceptTeamInvitation(invitationId: string) {
  return requestWorkspace<{ invitation: TeamInvitation }>(
    `/invitations/${encodeURIComponent(invitationId)}/accept`,
    { method: 'POST' },
  )
}

export function declineTeamInvitation(invitationId: string) {
  return requestWorkspace<TeamInvitation>(
    `/invitations/${encodeURIComponent(invitationId)}/decline`,
    { method: 'POST' },
  )
}

export function getProjects() {
  return requestWorkspace<Project[]>('/projects')
}

export async function getManagedTeams(userId: string) {
  const teams = await getTeams()
  const details = await Promise.all(teams.map(({ id }) => getTeam(id)))
  return details.filter((team) =>
    team.members.some(({ role, user }) => canManageTeam(role) && user.id === userId),
  )
}

export function deleteProject(id: string) {
  return requestWorkspace<{ success: true }>(`/projects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function updateProjectWebhook(id: string, discordWebhookUrl: string | null) {
  return requestWorkspace<{ success: true; hasDiscordWebhook: boolean }>(
    `/projects/${encodeURIComponent(id)}/webhook`,
    {
      method: 'PATCH',
      body: JSON.stringify({ discordWebhookUrl }),
    },
  )
}

export function testProjectWebhook(id: string) {
  return requestWorkspace<{ success: true }>(
    `/projects/${encodeURIComponent(id)}/webhook/test`,
    { method: 'POST' },
  )
}

export function teamProjectsPath(teamId: string) {
  return `/projects?team=${encodeURIComponent(teamId)}`
}

export function projectBoardPath(id: string, teamId?: string) {
  const path = `/projects/${encodeURIComponent(id)}/board`
  return teamId ? `${path}?team=${encodeURIComponent(teamId)}` : path
}
