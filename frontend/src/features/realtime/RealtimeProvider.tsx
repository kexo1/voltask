import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  RealtimeContext,
  type RealtimeListener,
  type RealtimeProviderProps,
  type RealtimeStatus,
} from './RealtimeContext'
import {
  connectProjectSocket,
  type ProjectConnectionStatus,
  type ProjectSocketConnection,
} from './projectSocket'

function getActiveProjectId(pathname: string, search: string): string | null {
  const projectMatch = pathname.match(
    /\/(?:projects?|projekty)\/([^/?#]+)(?:\/|$)/,
  )
  if (projectMatch) return decodeURIComponent(projectMatch[1])

  const queryProjectId = new URLSearchParams(search).get('projectId')
  return queryProjectId?.trim() ? queryProjectId : null
}

export function RealtimeProvider({
  authenticated,
  projectId: providedProjectId,
  children,
}: RealtimeProviderProps) {
  const location = useLocation()
  const [status, setStatus] = useState<RealtimeStatus>('disconnected')
  const [statusProjectId, setStatusProjectId] = useState<string | null>(null)
  const listenersRef = useRef(new Set<RealtimeListener>())
  const routedProjectId = getActiveProjectId(location.pathname, location.search)
  const projectId =
    providedProjectId?.trim() || routedProjectId
  const activeProjectId = authenticated && projectId ? projectId : null

  useEffect(() => {
    let connection: ProjectSocketConnection | null = null
    const listeners = listenersRef.current

    if (!activeProjectId) {
      listeners.clear()
      return
    }

    const emitStatus = (socketStatus: ProjectConnectionStatus) => {
      setStatusProjectId(activeProjectId)
      setStatus(
        socketStatus === 'connected'
          ? 'online'
          : socketStatus,
      )
    }

    connection = connectProjectSocket(activeProjectId, {
      onStatusChange: emitStatus,
      onTaskCreated: () => {
        listeners.forEach((listener) =>
          listener({ type: 'created' }),
        )
      },
      onTaskUpdated: () => {
        listeners.forEach((listener) =>
          listener({ type: 'updated' }),
        )
      },
      onTaskDeleted: () => {
        listeners.forEach((listener) =>
          listener({ type: 'deleted' }),
        )
      },
    })

    return () => {
      connection?.disconnect()
      listeners.clear()
    }
  }, [activeProjectId])

  const subscribe = useCallback((listener: RealtimeListener) => {
    listenersRef.current.add(listener)
    return () => listenersRef.current.delete(listener)
  }, [])

  return (
    <RealtimeContext.Provider
      value={{
        status: !activeProjectId
          ? 'disconnected'
          : statusProjectId === activeProjectId
            ? status
            : 'connecting',
        activeProjectId,
        subscribe,
      }}
    >
      {children}
    </RealtimeContext.Provider>
  )
}
