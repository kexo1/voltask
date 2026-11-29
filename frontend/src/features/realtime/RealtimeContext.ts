import { createContext, type ReactNode } from 'react'

export type RealtimeStatus =
  | 'connecting'
  | 'online'
  | 'disconnected'
  | 'error'

export type RealtimeTaskEvent =
  | { type: 'created' }
  | { type: 'updated' }
  | { type: 'deleted' }

export type RealtimeListener = (event: RealtimeTaskEvent) => void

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
