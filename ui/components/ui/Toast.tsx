'use client'

import { useEffect } from 'react'
import { CheckCircle, XCircle, X } from 'lucide-react'

interface ToastProps {
  message: string
  type: 'success' | 'error'
  onDismiss: () => void
}

export default function Toast({ message, type, onDismiss }: ToastProps) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 4000)
    return () => clearTimeout(t)
  }, [onDismiss])

  return (
    <div
      className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-lg border text-sm font-medium shadow-xl
        ${type === 'success'
          ? 'bg-surface border-accent-green/30 text-accent-green'
          : 'bg-surface border-accent-red/30 text-accent-red'
        }`}
    >
      {type === 'success' ? (
        <CheckCircle size={16} className="flex-shrink-0" />
      ) : (
        <XCircle size={16} className="flex-shrink-0" />
      )}
      <span className="text-ink">{message}</span>
      <button
        onClick={onDismiss}
        className="ml-2 text-ash hover:text-mute transition-colors"
        aria-label="Dismiss"
      >
        <X size={14} />
      </button>
    </div>
  )
}
