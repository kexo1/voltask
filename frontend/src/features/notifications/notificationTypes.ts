export type NotificationType =
  | 'TEAM_INVITATION'
  | 'TASK_ASSIGNED'
  | 'TASK_UNBLOCKED'

export type Notification = {
  id: string
  userId: string
  type: NotificationType
  title: string
  message: string
  link: string | null
  readAt: string | null
  createdAt: string
}

export type NotificationListResponse = {
  items: Notification[]
  unreadCount: number
  total: number
  page: number
  limit: number
}
