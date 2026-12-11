import { useEffect, useRef, useState } from 'react'
import type { RealtimeTaskEvent } from './RealtimeContext'
import { useRealtime } from './useRealtime'
import './RealtimeStatus.css'

function eventMessage(event: RealtimeTaskEvent): string {
  switch (event.type) {
    case 'resync':
      return ''
    case 'created':
      return 'Nová úloha bola vytvorená'
    case 'updated':
      return 'Úloha bola aktualizovaná'
    case 'deleted':
      return 'Úloha bola odstránená'
  }
}

export function RealtimeNotifications() {
  const { activeProjectId, subscribe } = useRealtime()
  const [notification, setNotification] = useState<{
    projectId: string
    message: string
  } | null>(null)
  const timeoutRef = useRef<number | null>(null)

  useEffect(() => {
    if (!activeProjectId) return

    const unsubscribe = subscribe((event) => {
      if (event.type === 'notification') return
      const message = eventMessage(event)
      if (!message) return
      setNotification({
        projectId: activeProjectId,
        message,
      })
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current)
      }
      timeoutRef.current = window.setTimeout(
        () => setNotification(null),
        5000,
      )
    })

    return () => {
      unsubscribe()
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
    }
  }, [activeProjectId, subscribe])

  if (!activeProjectId || notification?.projectId !== activeProjectId) {
    return null
  }

  return (
    <div className="realtime-notifications">
      <div className="realtime-notification" role="status" aria-live="polite">
        <span>{notification.message}</span>
        <button
          type="button"
          className="app-button app-button--secondary"
          onClick={() => {
            setNotification(null)
            if (timeoutRef.current !== null) {
              window.clearTimeout(timeoutRef.current)
              timeoutRef.current = null
            }
          }}
        >
          Zavrieť
        </button>
      </div>
    </div>
  )
}
