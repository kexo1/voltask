import type { RealtimeStatus } from './RealtimeContext'
import { useRealtime } from './useRealtime'
import './RealtimeStatus.css'

const statusLabels: Record<RealtimeStatus, string> = {
  connecting: 'Pripája sa',
  online: 'Online',
  disconnected: 'Odpojené',
  error: 'Chyba spojenia',
}

export function RealtimeStatusIndicator() {
  const { status, activeProjectId } = useRealtime()

  if (!activeProjectId) {
    return null
  }

  return (
    <span
      className={`realtime-status realtime-status--${status}`}
      role="status"
      aria-label={`Stav realtime pripojenia: ${statusLabels[status]}`}
      title={statusLabels[status]}
    >
      <span className="realtime-status__dot" aria-hidden="true" />
      <span className="realtime-status__label">{statusLabels[status]}</span>
    </span>
  )
}
