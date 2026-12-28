import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EditorView } from '@codemirror/view'
import { formatShortcut, useT } from '../../lib/i18n'

interface Props {
  view: EditorView
  /** 选区起点相对于视口的 top/bottom/left 坐标 */
  top: number
  bottom?: number
  left: number
  onClose: () => void
}

type FormatAction = (view: EditorView) => void

interface FormatButton {
  label: string
  titleKey: string
  shortcut?: string
  action: FormatAction
}

/** 在选中文本前后包裹指定字符串 */
function wrapSelection(view: EditorView, before: string, after: string) {
  const { from, to } = view.state.selection.main
  const text = view.state.sliceDoc(from, to)
  view.dispatch({
    changes: { from, to, insert: before + text + after },
    selection: { anchor: from + before.length, head: from + before.length + text.length },
  })
  view.focus()
}

/** 在每行前加前缀 */
function prefixLines(view: EditorView, prefix: string) {
  const { from, to } = view.state.selection.main
  const text = view.state.sliceDoc(from, to)
  const lines = text.split('\n')
  const newText = lines.map((l) => prefix + l).join('\n')
  view.dispatch({
    changes: { from, to, insert: newText },
    selection: { anchor: from, head: from + newText.length },
  })
  view.focus()
}

/** 在当前行/选中区域前插入 heading */
function insertHeading(view: EditorView) {
  const { from, to } = view.state.selection.main
  const line = view.state.doc.lineAt(from)
  const text = view.state.sliceDoc(line.from, line.to)
  // 检测当前 heading 级别并递增/重置
  const match = text.match(/^(#{1,6})\s/)
  if (match) {
    const level = match[1].length
    if (level >= 6) {
      // 已到最大，移除 heading
      const newText = text.replace(/^#{1,6}\s/, '')
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: newText },
        selection: { anchor: line.from },
      })
    } else {
      const newText = text.replace(/^(#+)\s/, '#'.repeat(level + 1) + ' ')
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: newText },
        selection: { anchor: line.from },
      })
    }
  } else {
    view.dispatch({
      changes: { from: line.from, insert: '### ' },
      selection: { anchor: line.from },
    })
  }
  view.focus()
}

/** 插入链接（Electron 禁用 window.prompt，由工具栏内联输入提供 URL） */
function applyLinkMarkdown(view: EditorView, rawUrl: string) {
  const url = rawUrl.trim()
  if (!url) return
  const { from, to } = view.state.selection.main
  const text = view.state.sliceDoc(from, to)
  const markdown = text ? `[${text}](${url})` : `[${url}](${url})`
  view.dispatch({
    changes: { from, to, insert: markdown },
    selection: { anchor: from, head: from + markdown.length },
  })
  view.focus()
}

const buttons: FormatButton[] = [
  { label: 'B', titleKey: 'format.bold', shortcut: 'Mod+B', action: (v) => wrapSelection(v, '**', '**') },
  { label: 'I', titleKey: 'format.italic', shortcut: 'Mod+I', action: (v) => wrapSelection(v, '*', '*') },
  { label: '`', titleKey: 'format.inlineCode', action: (v) => wrapSelection(v, '`', '`') },
  { label: '🔗', titleKey: 'format.link', action: () => {} },
  { label: '#', titleKey: 'format.heading', action: insertHeading },
  { label: '•', titleKey: 'format.unorderedList', action: (v) => prefixLines(v, '- ') },
  { label: '1.', titleKey: 'format.orderedList', action: (v) => prefixLines(v, '1. ') },
  { label: '☐', titleKey: 'format.taskList', action: (v) => prefixLines(v, '- [ ] ') },
  { label: '❝', titleKey: 'format.blockquote', action: (v) => prefixLines(v, '> ') },
  { label: '—', titleKey: 'format.hr', action: (v) => {
    const { from } = v.state.selection.main
    v.dispatch({
      changes: { from, insert: '\n---\n' },
      selection: { anchor: from + 5 },
    })
    v.focus()
  }},
]

export function FormatToolbar({ view, top, bottom, left, onClose }: Props) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const linkInputRef = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(false)
  const [linkMode, setLinkMode] = useState(false)
  const [linkUrl, setLinkUrl] = useState('https://')
  const [pos, setPos] = useState(() => ({
    left: Math.max(8, Math.min(left, window.innerWidth - 320)),
    top: top < 56 ? (bottom ?? top + 20) + 6 : Math.max(8, top - 44),
    placedBelow: top < 56,
  }))

  useEffect(() => {
    requestAnimationFrame(() => setVisible(true))
  }, [])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const margin = 8
    const toolbarWidth = el.offsetWidth || 312
    const toolbarHeight = el.offsetHeight || 38

    const clampedLeft = Math.max(margin, Math.min(left, window.innerWidth - toolbarWidth - margin))
    const needFlipBelow = top < Math.max(56, toolbarHeight + 12)
    const rawTop = needFlipBelow ? (bottom ?? top + 20) + 6 : top - toolbarHeight - 6
    const clampedTop = Math.max(margin, Math.min(rawTop, window.innerHeight - toolbarHeight - margin))

    setPos({ left: clampedLeft, top: clampedTop, placedBelow: needFlipBelow })
  }, [top, bottom, left, linkMode])

  useEffect(() => {
    if (!linkMode) return
    requestAnimationFrame(() => {
      linkInputRef.current?.focus()
      linkInputRef.current?.select()
    })
  }, [linkMode])

  // 点击外部关闭
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose()
      }
    }
    requestAnimationFrame(() => document.addEventListener('mousedown', handler))
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  // ESC 关闭
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (linkMode) {
          setLinkMode(false)
          view.focus()
        } else {
          onClose()
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose, linkMode, view])

  const confirmLink = useCallback(() => {
    if (linkUrl.trim()) {
      applyLinkMarkdown(view, linkUrl)
    } else {
      view.focus()
    }
    onClose()
  }, [linkUrl, onClose, view])

  const cancelLink = useCallback(() => {
    setLinkMode(false)
    view.focus()
  }, [view])

  return (
    <div
      ref={ref}
      className="fixed z-[100] flex items-center gap-0.5 px-1.5 py-1 rounded-xl border transition-all duration-150"
      style={{
        top: pos.top,
        left: pos.left,
        background: 'var(--bg-elevated)',
        borderColor: 'var(--border)',
        boxShadow: '0 12px 32px rgba(0,0,0,0.22), 0 2px 8px rgba(0,0,0,0.1)',
        transform: visible ? 'scale(1) translateY(0)' : 'scale(0.95) translateY(-4px)',
        opacity: visible ? 1 : 0,
        transformOrigin: pos.placedBelow ? 'top left' : 'bottom left',
      }}
    >
      {linkMode ? (
        <div className="flex items-center gap-1 px-1 py-0.5">
          <input
            ref={linkInputRef}
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                confirmLink()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                cancelLink()
              }
            }}
            placeholder={t('format.linkPlaceholder')}
            aria-label={t('format.linkAriaLabel')}
            className="w-52 px-2 py-1 rounded-md text-xs outline-none border"
            style={{
              background: 'var(--bg-base)',
              color: 'var(--text-primary)',
              borderColor: 'var(--accent)',
            }}
          />
          <button
            type="button"
            onClick={confirmLink}
            title={t('format.confirmLink')}
            aria-label={t('format.confirmLink')}
            className="flex items-center justify-center w-6 h-6 rounded-md text-xs font-medium transition-colors"
            style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            ✓
          </button>
          <button
            type="button"
            onClick={cancelLink}
            title={t('format.cancelLink')}
            aria-label={t('format.cancelLink')}
            className="flex items-center justify-center w-6 h-6 rounded-md text-xs transition-colors"
            style={{ color: 'var(--text-secondary)' }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)' }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
          >
            ✕
          </button>
        </div>
      ) : (
        buttons.map((btn) => {
          const btnTitle = btn.shortcut
            ? t(btn.titleKey, { shortcut: formatShortcut(btn.shortcut) })
            : t(btn.titleKey)
          return (
            <button
              key={btn.label}
              type="button"
              title={btnTitle}
              aria-label={btnTitle}
              onMouseDown={(e) => {
                e.preventDefault()
                if (btn.label === '🔗') {
                  setLinkUrl('https://')
                  setLinkMode(true)
                } else {
                  btn.action(view)
                  onClose()
                }
              }}
              className="flex items-center justify-center w-7 h-7 rounded-md text-xs font-medium transition-colors duration-75"
              style={{ color: 'var(--text-secondary)' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--accent)';
                e.currentTarget.style.color = 'var(--accent-contrast)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
                e.currentTarget.style.color = 'var(--text-secondary)';
              }}
            >
              {btn.label}
            </button>
          )
        })
      )}
    </div>
  )
}
