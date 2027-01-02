import { useEffect, useState } from 'react'
import { useT } from '../../lib/i18n'
import { useToastStore, type ToastType } from '../../stores/toastStore'
import { useUpdateStore } from '../../stores/updateStore'

const toastAccent: Record<ToastType, string> = {
  success: 'var(--status-success)',
  error: 'var(--status-danger)',
  info: 'var(--accent)',
  warning: 'var(--status-warning)',
}

const toastIcon: Record<ToastType, string> = {
  success: 'M3 8.5 6.5 12 13 4.5',
  error: 'M4 4l8 8M12 4l-8 8',
  info: 'M8 7v5M8 4.25v.5',
  warning: 'M8 3l6 10H2L8 3z',
}

function ToastItem({ id, type, message, detail, onDismiss }: { id: string; type: ToastType; message: string; detail?: string; onDismiss: (id: string) => void }) {
  const t = useT()
  const [enter, setEnter] = useState(false)
  useEffect(() => {
    const raf = requestAnimationFrame(() => setEnter(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <div
      className="pointer-events-auto rounded-[var(--radius-sheet)] border px-3.5 py-3 transition-all duration-200"
      style={{
        background: 'var(--bg-elevated)',
        borderColor: 'var(--border-hairline)',
        color: 'var(--text-primary)',
        boxShadow: 'var(--shadow-float)',
        transform: enter ? 'translateY(0)' : 'translateY(10px)',
        opacity: enter ? 1 : 0,
      }}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${type === 'success' || type === 'info' ? 'mark-ping' : ''}`}
          style={{ color: toastAccent[type], background: 'var(--bg-base)' }}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d={toastIcon[type]} />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium leading-5">{message}</div>
          {detail && (
            <div className="mt-0.5 break-words text-xs leading-4" style={{ color: 'var(--text-dim)' }}>
              {detail}
            </div>
          )}
        </div>
        <button
          onClick={() => onDismiss(id)}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-micro)] transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-dim)' }}
          aria-label={t('toast.dismiss')}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <line x1="2" y1="2" x2="8" y2="8" />
            <line x1="8" y1="2" x2="2" y2="8" />
          </svg>
        </button>
      </div>
    </div>
  )
}

export function ToastContainer() {
  const toasts = useToastStore((state) => state.toasts)
  const dismissToast = useToastStore((state) => state.dismissToast)
  const updateShowPrompt = useUpdateStore((state) => state.showPrompt)
  const updateStatus = useUpdateStore((state) => state.status)
  const hasVisibleUpdate =
    updateShowPrompt &&
    updateStatus !== 'idle' &&
    updateStatus !== 'latest' &&
    updateStatus !== 'checking'
  const [updateHeight, setUpdateHeight] = useState(0)

  useEffect(() => {
    if (!hasVisibleUpdate) return

    const measure = () => {
      const el = document.querySelector<HTMLElement>('[data-update-toast]')
      setUpdateHeight(el ? el.offsetHeight : 0)
    }

    const raf = requestAnimationFrame(measure)
    const target = document.querySelector<HTMLElement>('[data-update-toast]')
    const ro = target && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (target) ro?.observe(target)

    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
    }
  }, [hasVisibleUpdate, updateStatus])

  if (toasts.length === 0) return null

  const bottomOffset = hasVisibleUpdate ? 40 + (updateHeight || 112) + 10 : 40

  return (
    <div
      className="fixed right-4 z-[70] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 pointer-events-none transition-[bottom] duration-200"
      style={{ bottom: `${bottomOffset}px` }}
    >
      {toasts.map((toast) => (
        <ToastItem
          key={toast.id}
          id={toast.id}
          type={toast.type}
          message={toast.message}
          detail={toast.detail}
          onDismiss={dismissToast}
        />
      ))}
    </div>
  )
}
