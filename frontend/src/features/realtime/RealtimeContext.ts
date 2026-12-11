import { createContext, type ReactNode } from 'react'

export type RealtimeStatus =
  | 'connecting'
  | 'online'
  | 'disconnected'
  | 'error'

export type RealtimeTaskEvent =
  | { type: 'created' | 'updated'; task: unknown }
  | { type: 'deleted'; taskId: string }
  | { type: 'resync' }

export type RealtimeNotification = {
  id: string
  userId: string
  type: 'TEAM_INVITATION' | 'TASK_ASSIGNED' | 'TASK_UNBLOCKED'
  title: string
  message: string
  link: string | null
  readAt: string | null
  createdAt: string
}

export type RealtimeEvent =
  | RealtimeTaskEvent
  | { type: 'notification'; notification: RealtimeNotification }

export type RealtimeListener = (event: RealtimeEvent) => void

export type RealtimeContextValue = {
  status: RealtimeStatus
  activeProjectId: string | null
  subscribe: (listener: RealtimeListener) => () => void
}

export const RealtimeContext = createContext<RealtimeContextValue>({
  status: 'disconnected',
  activeProjectId: null,
  subscribe: () => () => undefined,
})

export type RealtimeProviderProps = {
  authenticated: boolean
  projectId?: string | null
  children: ReactNode
}
