import { apiFetch } from '../shared/api/apiFetch'
import { getAuthError } from './authApi'

export type Team = { id: string; name: string }
export type WorkspaceUser = { id: string; displayName: string }
export type TeamDetail = Team & {
  members: { role: 'OWNER' | 'MEMBER'; user: WorkspaceUser }[]
  projects: { id: string }[]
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

export function getProjects() {
  return requestWorkspace<Project[]>('/projects')
}

export async function getOwnedTeams(userId: string) {
  const teams = await getTeams()
  const details = await Promise.all(teams.map(({ id }) => getTeam(id)))
  return details.filter((team) =>
    team.members.some(({ role, user }) => role === 'OWNER' && user.id === userId),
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

export function projectBoardPath(id: string) {
  return `/projects/${encodeURIComponent(id)}/board`
}
