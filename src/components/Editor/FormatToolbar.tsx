import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EditorView } from '@codemirror/view'
import type { Editor } from '@tiptap/core'
import { formatShortcut, useT } from '../../lib/i18n'

interface Props {
  view?: EditorView
  richEditor?: Editor
  validateLink?: (href: string) => boolean
  /** 选区起点相对于视口的 top/bottom/left 坐标 */
  top: number
  bottom?: number
  left: number
  onClose: () => void
}

interface ToolbarButton {
  id: string
  label: string
  titleKey: string
  shortcut?: string
  active?: boolean
  isLink?: boolean
  run: () => void
}

/** 在选中文本前后包裹指定字符串（CM6 源码模式） */
function wrapSelection(view: EditorView, before: string, after: string) {
  const { from, to } = view.state.selection.main
  const text = view.state.sliceDoc(from, to)
  view.dispatch({
    changes: { from, to, insert: before + text + after },
    selection: { anchor: from + before.length, head: from + before.length + text.length },
  })
  view.focus()
}

/** 在每行前加前缀（CM6 源码模式） */
function prefixLines(view: EditorView, prefix: string) {
  const { from, to } = view.state.selection.main
  const text = view.state.sliceDoc(from, to)
  const newText = text.split('\n').map((l) => prefix + l).join('\n')
  view.dispatch({
    changes: { from, to, insert: newText },
    selection: { anchor: from, head: from + newText.length },
  })
  view.focus()
}

/** 在当前行前循环插入或取消 heading（CM6 源码模式） */
function insertHeading(view: EditorView) {
  const { from } = view.state.selection.main
  const line = view.state.doc.lineAt(from)
  const text = view.state.sliceDoc(line.from, line.to)
  const match = text.match(/^(#{1,6})\s/)
  if (match) {
    const level = match[1].length
    const newText = level >= 6 ? text.replace(/^#{1,6}\s/, '') : text.replace(/^(#+)\s/, '#'.repeat(level + 1) + ' ')
    view.dispatch({ changes: { from: line.from, to: line.to, insert: newText }, selection: { anchor: line.from } })
  } else {
    view.dispatch({ changes: { from: line.from, insert: '### ' }, selection: { anchor: line.from } })
  }
  view.focus()
}

/** 插入链接 Markdown（CM6 源码模式） */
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

export function FormatToolbar({ view, richEditor, validateLink, top, bottom, left, onClose }: Props) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const linkInputRef = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(false)
  const [linkMode, setLinkMode] = useState(false)
  const [linkUrl, setLinkUrl] = useState('https://')
  const [pos, setPos] = useState(() => ({
    left: Math.max(8, Math.min(left, window.innerWidth - 360)),
    top: top < 56 ? (bottom ?? top + 20) + 6 : Math.max(8, top - 44),
    placedBelow: top < 56,
  }))

  const focusEditor = useCallback(() => {
    if (view) view.focus()
    else richEditor?.commands.focus()
  }, [view, richEditor])

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const margin = 8
    const toolbarWidth = el.offsetWidth || 340
    const toolbarHeight = el.offsetHeight || 38

    const clampedLeft = Math.max(margin, Math.min(left, window.innerWidth - toolbarWidth - margin))
    const needFlipBelow = top < Math.max(56, toolbarHeight + 12)
    const rawTop = needFlipBelow ? (bottom ?? top + 20) + 6 : top - toolbarHeight - 6
    const clampedTop = Math.max(margin, Math.min(rawTop, window.innerHeight - toolbarHeight - margin))

    setPos({ left: clampedLeft, top: clampedTop, placedBelow: needFlipBelow })
  }, [top, bottom, left, linkMode])

  useEffect(() => {
    if (!linkMode) return
    const raf = requestAnimationFrame(() => {
      linkInputRef.current?.focus()
      linkInputRef.current?.select()
    })
    return () => cancelAnimationFrame(raf)
  }, [linkMode])

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const raf = requestAnimationFrame(() => document.addEventListener('mousedown', onMouseDown))
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('mousedown', onMouseDown)
    }
  }, [onClose])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (linkMode) {
        setLinkMode(false)
        focusEditor()
      } else {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [focusEditor, linkMode, onClose])

  const confirmLink = useCallback(() => {
    const trimmed = linkUrl.trim()
    if (richEditor) {
      if (!trimmed) {
        richEditor.chain().focus().extendMarkRange('link').unsetLink().run()
      } else if (!validateLink || validateLink(trimmed)) {
        richEditor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run()
      } else {
        richEditor.commands.focus()
      }
    } else if (view) {
      if (trimmed) applyLinkMarkdown(view, trimmed)
      else view.focus()
    }
    onClose()
  }, [linkUrl, onClose, richEditor, validateLink, view])

  const cancelLink = useCallback(() => {
    setLinkMode(false)
    focusEditor()
  }, [focusEditor])

  const buttons: ToolbarButton[] = richEditor
    ? [
        { id: 'bold', label: 'B', titleKey: 'format.bold', shortcut: 'Mod+B', active: richEditor.isActive('bold'), run: () => richEditor.chain().focus().toggleBold().run() },
        { id: 'italic', label: 'I', titleKey: 'format.italic', shortcut: 'Mod+I', active: richEditor.isActive('italic'), run: () => richEditor.chain().focus().toggleItalic().run() },
        { id: 'strike', label: 'S', titleKey: 'format.strikethrough', active: richEditor.isActive('strike'), run: () => richEditor.chain().focus().toggleStrike().run() },
        { id: 'code', label: '`', titleKey: 'format.inlineCode', active: richEditor.isActive('code'), run: () => richEditor.chain().focus().toggleCode().run() },
        { id: 'link', label: '🔗', titleKey: 'format.link', active: richEditor.isActive('link'), isLink: true, run: () => {} },
        { id: 'h1', label: 'H1', titleKey: 'format.h1', active: richEditor.isActive('heading', { level: 1 }), run: () => richEditor.chain().focus().toggleHeading({ level: 1 }).run() },
        { id: 'h2', label: 'H2', titleKey: 'format.h2', active: richEditor.isActive('heading', { level: 2 }), run: () => richEditor.chain().focus().toggleHeading({ level: 2 }).run() },
        { id: 'h3', label: 'H3', titleKey: 'format.h3', active: richEditor.isActive('heading', { level: 3 }), run: () => richEditor.chain().focus().toggleHeading({ level: 3 }).run() },
        { id: 'ul', label: '•', titleKey: 'format.unorderedList', active: richEditor.isActive('bulletList'), run: () => richEditor.chain().focus().toggleBulletList().run() },
        { id: 'ol', label: '1.', titleKey: 'format.orderedList', active: richEditor.isActive('orderedList'), run: () => richEditor.chain().focus().toggleOrderedList().run() },
        { id: 'task', label: '☐', titleKey: 'format.taskList', active: richEditor.isActive('taskList'), run: () => richEditor.chain().focus().toggleTaskList().run() },
        { id: 'quote', label: '❝', titleKey: 'format.blockquote', active: richEditor.isActive('blockquote'), run: () => richEditor.chain().focus().toggleBlockquote().run() },
        { id: 'codeBlock', label: '</>', titleKey: 'format.codeBlock', active: richEditor.isActive('codeBlock'), run: () => richEditor.chain().focus().toggleCodeBlock().run() },
        { id: 'table', label: '⊞', titleKey: 'format.table', active: richEditor.isActive('table'), run: () => richEditor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
        { id: 'hr', label: '—', titleKey: 'format.hr', run: () => richEditor.chain().focus().setHorizontalRule().run() },
      ]
    : view
      ? [
          { id: 'bold', label: 'B', titleKey: 'format.bold', shortcut: 'Mod+B', run: () => wrapSelection(view, '**', '**') },
          { id: 'italic', label: 'I', titleKey: 'format.italic', shortcut: 'Mod+I', run: () => wrapSelection(view, '*', '*') },
          { id: 'code', label: '`', titleKey: 'format.inlineCode', run: () => wrapSelection(view, '`', '`') },
          { id: 'link', label: '🔗', titleKey: 'format.link', isLink: true, run: () => {} },
          { id: 'heading', label: '#', titleKey: 'format.heading', run: () => insertHeading(view) },
          { id: 'ul', label: '•', titleKey: 'format.unorderedList', run: () => prefixLines(view, '- ') },
          { id: 'ol', label: '1.', titleKey: 'format.orderedList', run: () => prefixLines(view, '1. ') },
          { id: 'task', label: '☐', titleKey: 'format.taskList', run: () => prefixLines(view, '- [ ] ') },
          { id: 'quote', label: '❝', titleKey: 'format.blockquote', run: () => prefixLines(view, '> ') },
          {
            id: 'hr',
            label: '—',
            titleKey: 'format.hr',
            run: () => {
              const { from } = view.state.selection.main
              view.dispatch({ changes: { from, insert: '\n---\n' }, selection: { anchor: from + 5 } })
              view.focus()
            },
          },
        ]
      : []

  if (buttons.length === 0) return null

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
            className="flex items-center justify-center w-6 h-6 rounded-md text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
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
              key={btn.id}
              type="button"
              title={btnTitle}
              aria-label={btnTitle}
              aria-pressed={btn.active || undefined}
              onMouseDown={(e) => {
                e.preventDefault()
                if (btn.isLink) {
                  const existingHref = richEditor?.getAttributes('link')?.href
                  setLinkUrl(typeof existingHref === 'string' && existingHref ? existingHref : 'https://')
                  setLinkMode(true)
                } else {
                  btn.run()
                  onClose()
                }
              }}
              className="flex items-center justify-center min-w-7 h-7 px-1.5 rounded-md text-xs font-medium transition-colors duration-75 hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)]"
              style={{
                background: btn.active ? 'var(--accent-muted)' : 'transparent',
                color: btn.active ? 'var(--accent-ink)' : 'var(--text-secondary)',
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
