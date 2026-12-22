'use client'

import { useEffect, useState } from 'react'
import { FiAlertCircle, FiCheckCircle, FiX, FiXCircle } from 'react-icons/fi'

import { Spinner } from '@/components/Spinner'

import { type Notification, NotificationType } from './context/NotificationContext'

/**
 * Notification item component props
 */
interface NotificationItemProps {
  /** Notification data */
  notification: Notification
  /** Callback when notification is closed */
  onClose: () => void
}

/**
 * Get icon for notification type
 */
function getNotificationIcon(type: NotificationType) {
  switch (type) {
    case NotificationType.Success:
      return <FiCheckCircle className="w-5 h-5 text-[var(--mm-success-text)]" />
    case NotificationType.Warning:
      return <FiAlertCircle className="w-5 h-5 text-[var(--mm-warning-text)]" />
    case NotificationType.Error:
      return <FiXCircle className="w-5 h-5 text-[var(--mm-danger-text)]" />
    case NotificationType.Loading:
      return <Spinner color="text-[var(--mm-accent-text)]" />
    default:
      return null
  }
}

/**
 * Get border color for notification type
 */
function getNotificationBorderColor(type: NotificationType): string {
  switch (type) {
    case NotificationType.Success:
      return 'border-l-[var(--mm-success-text)]'
    case NotificationType.Warning:
      return 'border-l-[var(--mm-warning-text)]'
    case NotificationType.Error:
      return 'border-l-[var(--mm-danger-text)]'
    case NotificationType.Loading:
      return 'border-l-[var(--mm-accent)]'
    default:
      return 'border-l-[var(--mm-border-hover)]'
  }
}

/**
 * Notification item component
 * Individual notification with fade in/out animations
 */
export function NotificationItem({ notification, onClose }: NotificationItemProps) {
  const [isVisible, setIsVisible] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)

  // Fade in on mount
  useEffect(() => {
    // Use requestAnimationFrame to ensure smooth animation
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsVisible(true)
      })
    })
  }, [])

  /**
   * Handle close with fade out animation
   */
  const handleClose = () => {
    setIsRemoving(true)
    // Wait for animation to complete before calling onClose
    setTimeout(() => {
      onClose()
    }, 300) // Match animation duration
  }

  const isLoading = notification.type === NotificationType.Loading
  const showProgressBar = isLoading && (notification.indeterminate !== false || notification.progress != null)
  const isIndeterminate = isLoading && (notification.indeterminate === true || notification.progress == null)

  return (
    <div
      className={`
        pointer-events-auto
        min-w-[320px] max-w-[480px]
        bg-[var(--mm-surface)] border border-[var(--mm-border)] rounded-md
        shadow-xl
        overflow-hidden
        transition-all duration-300 ease-out
        ${isVisible && !isRemoving ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-full'}
      `}
    >
      <div className={`flex items-start gap-3 p-4 border-l-4 ${getNotificationBorderColor(notification.type)}`}>
        {/* Icon */}
        <div className="flex-shrink-0 mt-0.5">{getNotificationIcon(notification.type)}</div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          {notification.title && <div className="text-sm font-semibold text-[var(--mm-ink-strong)] mb-1">{notification.title}</div>}
          <div className="text-sm text-[var(--mm-ink)] leading-relaxed break-words">{notification.message}</div>
          {/* Linear progress bar for Loading */}
          {showProgressBar && (
            <div className="mt-2 h-1.5 w-full rounded-full bg-[var(--mm-border-subtle)] overflow-hidden">
              {isIndeterminate ? (
                <div className="h-full w-1/4 rounded-full bg-[var(--mm-accent)]" style={{ animation: 'progress-indeterminate 1.2s ease-in-out infinite' }} />
              ) : (
                <div
                  className="h-full rounded-full bg-[var(--mm-accent)] transition-[width] duration-150 ease-out"
                  style={{ width: `${Math.min(100, Math.max(0, notification.progress ?? 0))}%` }}
                />
              )}
            </div>
          )}
        </div>

        {/* Close button (hidden for loading to avoid accidental close; can add if needed) */}
        {!isLoading && (
          <button
            onClick={handleClose}
            className="flex-shrink-0 p-1 text-[var(--mm-ink-muted)] hover:text-[var(--mm-ink-strong)] hover:bg-[var(--mm-hover)] rounded transition-colors"
            aria-label="Close notification"
          >
            <FiX className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  )
}
