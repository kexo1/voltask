import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useRealtime } from '../realtime/useRealtime'
import {
  getNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from './notificationsApi'
import type { Notification } from './notificationTypes'

function notificationPath(link: string | null): string | null {
  if (!link || !link.startsWith('/') || link.startsWith('//')) return null

  try {
    const url = new URL(link, window.location.origin)
    if (url.origin !== window.location.origin) return null

    if (/^\/projects\/[^/]+$/.test(url.pathname)) {
      url.pathname = `${url.pathname}/board`
    }

    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return null
  }
}

function formatCreatedAt(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('sk-SK', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(date)
}

function mergeNotifications(items: Notification[]): Notification[] {
  const unique = new Map<string, Notification>()
  for (const item of items) unique.set(item.id, item)
  return [...unique.values()].sort(
    (first, second) =>
      new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime(),
  )
}

export default function NotificationCenter() {
  const navigate = useNavigate()
  const { subscribe } = useRealtime()
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isOpen, setIsOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [isMarkingAll, setIsMarkingAll] = useState(false)
  const [error, setError] = useState('')
  const wrapperRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const notificationsRef = useRef<Notification[]>([])
  const knownIdsRef = useRef(new Set<string>())
  const realtimeNotificationsRef = useRef(new Map<string, Notification>())
  const readIdsRef = useRef(new Set<string>())
  const markAllVersionRef = useRef(0)

  const setNotificationItems = useCallback((items: Notification[]) => {
    notificationsRef.current = items
    knownIdsRef.current = new Set(items.map(({ id }) => id))
    setNotifications(items)
  }, [])

  const refreshNotifications = useCallback(async () => {
    const markAllVersion = markAllVersionRef.current
    try {
      const response = await getNotifications()
      setError('')
      const fetchedIds = new Set(response.items.map(({ id }) => id))
      const liveItems = [...realtimeNotificationsRef.current.values()]
      const missingLiveItems = liveItems.filter(({ id }) => !fetchedIds.has(id))
      const mergedItems = mergeNotifications([...liveItems, ...response.items]).map(
        (notification) =>
          readIdsRef.current.has(notification.id) && notification.readAt === null
            ? { ...notification, readAt: new Date().toISOString() }
            : notification,
      )

      setNotificationItems(mergedItems)

      if (markAllVersionRef.current !== markAllVersion) {
        setUnreadCount(0)
      } else {
        const alreadyReadCount = response.items.filter(
          ({ id, readAt }) => readAt === null && readIdsRef.current.has(id),
        ).length
        const newUnreadLiveCount = missingLiveItems.filter(
          ({ id, readAt }) => readAt === null && !readIdsRef.current.has(id),
        ).length
        setUnreadCount(
          Math.max(0, response.unreadCount - alreadyReadCount + newUnreadLiveCount),
        )
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Notifikácie sa nepodarilo načítať.',
      )
    } finally {
      setIsLoading(false)
    }
  }, [setNotificationItems])

  useEffect(() => {
    const unsubscribe = subscribe((event) => {
      if (event.type === 'resync') {
        void Promise.resolve().then(refreshNotifications)
        return
      }
      if (event.type !== 'notification') return

      const notification = event.notification
      realtimeNotificationsRef.current.set(notification.id, notification)
      if (knownIdsRef.current.has(notification.id)) return

      const next = mergeNotifications([notification, ...notificationsRef.current])
      setNotificationItems(next)
      if (notification.readAt === null) {
        setUnreadCount((count) => count + 1)
      }
    })

    void Promise.resolve().then(refreshNotifications)
    return unsubscribe
  }, [refreshNotifications, setNotificationItems, subscribe])

  useEffect(() => {
    if (!isOpen) return

    function closeOutside(event: PointerEvent) {
      if (
        wrapperRef.current &&
        event.target instanceof Node &&
        !wrapperRef.current.contains(event.target)
      ) {
        setIsOpen(false)
      }
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
        triggerRef.current?.focus()
      }
    }

    function closeOnFocusOutside(event: FocusEvent) {
      if (
        wrapperRef.current &&
        event.target instanceof Node &&
        !wrapperRef.current.contains(event.target)
      ) {
        setIsOpen(false)
      }
    }

    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    document.addEventListener('focusin', closeOnFocusOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
      document.removeEventListener('focusin', closeOnFocusOutside)
    }
  }, [isOpen])

  async function openNotification(notification: Notification) {
    if (busyId || isMarkingAll) return

    setError('')
    setBusyId(notification.id)
    try {
      let updated = notification
      if (notification.readAt === null) {
        const result = await markNotificationAsRead(notification.id)
        updated = { ...notification, readAt: result.readAt }
        readIdsRef.current.add(notification.id)
        realtimeNotificationsRef.current.set(notification.id, updated)
        setUnreadCount((count) => Math.max(0, count - 1))
        setNotificationItems(
          notificationsRef.current.map((item) =>
            item.id === notification.id ? updated : item,
          ),
        )
      }

      setIsOpen(false)
      const path = notificationPath(updated.link)
      if (path) navigate(path)
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Notifikáciu sa nepodarilo označiť ako prečítanú.',
      )
    } finally {
      setBusyId(null)
    }
  }

  async function markAllAsRead() {
    if (isMarkingAll || busyId || unreadCount === 0) return

    setError('')
    setIsMarkingAll(true)
    try {
      await markAllNotificationsAsRead()
      const readAt = new Date().toISOString()
      markAllVersionRef.current += 1
      for (const notification of notificationsRef.current) {
        readIdsRef.current.add(notification.id)
        realtimeNotificationsRef.current.set(notification.id, {
          ...notification,
          readAt: notification.readAt ?? readAt,
        })
      }
      setNotificationItems(
        notificationsRef.current.map((notification) => ({
          ...notification,
          readAt: notification.readAt ?? readAt,
        })),
      )
      setUnreadCount(0)
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Notifikácie sa nepodarilo označiť ako prečítané.',
      )
    } finally {
      setIsMarkingAll(false)
    }
  }

  return (
    <div className="notification-center" ref={wrapperRef}>
      <button
        className="notification-center__trigger"
        type="button"
        aria-label={`Notifikácie, neprečítané: ${unreadCount}`}
        aria-expanded={isOpen}
        aria-controls="notification-center-panel"
        onClick={() => setIsOpen((open) => !open)}
        ref={triggerRef}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
          className="notification-center__bell"
        >
          <path
            d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.8"
          />
        </svg>
        {unreadCount > 0 && (
          <span className="notification-center__badge" aria-hidden="true">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <section
          className="notification-center__panel"
          id="notification-center-panel"
          aria-labelledby="notification-center-title"
        >
          <div className="notification-center__heading">
            <h2 id="notification-center-title">Notifikácie</h2>
            <button
              className="notification-center__mark-all"
              type="button"
              disabled={unreadCount === 0 || isMarkingAll || Boolean(busyId)}
              onClick={() => void markAllAsRead()}
            >
              {isMarkingAll ? 'Označujem…' : 'Označiť všetko ako prečítané'}
            </button>
          </div>

          {error && (
            <p className="notification-center__error" role="alert">
              {error}
            </p>
          )}
          {isLoading ? (
            <p className="notification-center__empty" role="status">
              Načítavam notifikácie…
            </p>
          ) : notifications.length ? (
            <ul className="notification-center__list">
              {notifications.map((notification) => (
                <li key={notification.id}>
                  <button
                    className={`notification-center__item${notification.readAt === null ? ' is-unread' : ''}`}
                    type="button"
                    disabled={Boolean(busyId) || isMarkingAll}
                    onClick={() => void openNotification(notification)}
                  >
                    <span className="notification-center__item-title">
                      {notification.title}
                      {notification.readAt === null && (
                        <span className="notification-center__unread-label">Nové</span>
                      )}
                    </span>
                    <span className="notification-center__message">
                      {notification.message}
                    </span>
                    <time
                      className="notification-center__date"
                      dateTime={notification.createdAt}
                    >
                      {formatCreatedAt(notification.createdAt)}
                    </time>
                    {busyId === notification.id && (
                      <span className="sr-only">Označujem notifikáciu ako prečítanú…</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="notification-center__empty">
              Zatiaľ nemáte žiadne notifikácie.
            </p>
          )}
        </section>
      )}
    </div>
  )
}
