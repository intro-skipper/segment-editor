import { toast } from 'sonner'

/** Notification types for the application */
export type NotificationType = 'positive' | 'negative' | 'info' | 'warning'

interface NotificationOptions {
  type: NotificationType
  message: string
  description?: string
  duration?: number
  action?: { label: string; onClick: () => void }
  /** Replaces the toast shown under the same id. */
  id?: string
}

/** Map notification types to sonner toast methods */
const toastMethods = {
  positive: toast.success,
  negative: toast.error,
  warning: toast.warning,
  info: toast.info,
} as const satisfies Record<NotificationType, typeof toast.success>

/**
 * Shows a notification toast.
 */
export const showNotification = ({
  type,
  message,
  description,
  action,
  duration = type === 'negative' ? 10_000 : action ? 8000 : 4000,
  id,
}: NotificationOptions): void => {
  toastMethods[type](message, { description, duration, action, id })
}

export const dismissNotification = (id: string): void => {
  toast.dismiss(id)
}

/** Convenience wrappers */
export const showSuccess = (message: string, description?: string): void =>
  showNotification({ type: 'positive', message, description })

export const showError = (message: string, description?: string): void =>
  showNotification({ type: 'negative', message, description })
