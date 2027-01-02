import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { formatShortcut } from '../../lib/i18n'

export interface ContextMenuItem {
  id: string
  label?: string
  shortcut?: string
  divider?: boolean
  action?: () => void
}

interface Props {
  x: number
  y: number
  items: ContextMenuItem[]
  onClose: () => void
}

export function ContextMenu({ x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [pos, setPos] = useState({ left: x, top: y })

  useEffect(() => {
    requestAnimationFrame(() => setVisible(true))
  }, [])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const margin = 8
    const menuWidth = el.offsetWidth
    const menuHeight = el.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight

    let nextX = x
    if (x + menuWidth > vw - margin) {
      nextX = x - menuWidth
    }
    nextX = Math.max(margin, Math.min(nextX, vw - menuWidth - margin))

    let nextY = y
    if (y + menuHeight > vh - margin) {
      nextY = y - menuHeight
    }
    nextY = Math.max(margin, Math.min(nextY, vh - menuHeight - margin))

    setPos({ left: nextX, top: nextY })
  }, [x, y, items.length])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose()
      }
    }
    requestAnimationFrame(() => document.addEventListener('mousedown', handler))
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  return (
    <div
      ref={ref}
      className="fixed z-[100] w-44 max-h-[calc(100vh-16px)] overflow-y-auto py-1.5 rounded-lg border shadow-lg transition-all duration-150"
      style={{
        left: pos.left,
        top: pos.top,
        background: 'var(--bg-elevated, #2f2a24)',
        borderColor: 'var(--border, #3d3730)',
        transform: visible ? 'scale(1) translateY(0)' : 'scale(0.96) translateY(-4px)',
        opacity: visible ? 1 : 0,
        transformOrigin: 'top left',
      }}
    >
      {items.map(item =>
        item.divider ? (
          <div key={item.id} className="mx-2 my-1 border-t" style={{ borderColor: 'var(--border)' }} />
        ) : (
          <button
            key={item.id}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { item.action?.(); onClose() }}
            className="w-full flex items-center justify-between px-3 py-1.5 text-left text-xs transition-colors duration-75"
            style={{ color: 'var(--text-primary)' }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--accent-muted)'; e.currentTarget.style.color = 'var(--accent)' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-primary)' }}
          >
            <span>{item.label}</span>
            {item.shortcut && (
              <span className="ml-4" style={{ color: 'var(--text-dim)' }}>{formatShortcut(item.shortcut)}</span>
            )}
          </button>
        )
      )}
    </div>
  )
}
