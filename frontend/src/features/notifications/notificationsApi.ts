import { requestWorkspace } from '../../pages/workspaceApi'
import type { NotificationListResponse } from './notificationTypes'

export function getNotifications(page = 1, limit = 20) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  return requestWorkspace<NotificationListResponse>(`/notifications?${query}`)
}

export function markNotificationAsRead(notificationId: string) {
  return requestWorkspace<{ readAt: string }>(
    `/notifications/${encodeURIComponent(notificationId)}/read`,
    { method: 'PATCH' },
  )
}

export function markAllNotificationsAsRead() {
  return requestWorkspace<{ success: true; updatedCount: number }>(
    '/notifications/read-all',
    { method: 'PATCH' },
  )
}
