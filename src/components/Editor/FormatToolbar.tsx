import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { EditorView } from '@codemirror/view'
import type { Editor } from '@tiptap/core'
import { formatShortcut, useT } from '../../lib/i18n'
import {
  BulletListIcon,
  CheckIcon,
  CloseIcon,
  CodeIcon,
  HrIcon,
  LinkIcon,
  OrderedListIcon,
  QuoteIcon,
  TableIcon,
  TaskListIcon,
} from '../Common/Icons'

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
  content: ReactNode
  titleKey: string
  shortcut?: string
  active?: boolean
  isLink?: boolean
  group?: 'inline' | 'heading' | 'block'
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
        { id: 'bold', content: <span className="font-semibold">B</span>, titleKey: 'format.bold', shortcut: 'Mod+B', active: richEditor.isActive('bold'), group: 'inline', run: () => richEditor.chain().focus().toggleBold().run() },
        { id: 'italic', content: <span className="italic font-serif text-[13px]">I</span>, titleKey: 'format.italic', shortcut: 'Mod+I', active: richEditor.isActive('italic'), group: 'inline', run: () => richEditor.chain().focus().toggleItalic().run() },
        { id: 'strike', content: <span className="line-through">S</span>, titleKey: 'format.strikethrough', active: richEditor.isActive('strike'), group: 'inline', run: () => richEditor.chain().focus().toggleStrike().run() },
        { id: 'code', content: <span className="font-mono text-[11px]">{'<>'}</span>, titleKey: 'format.inlineCode', active: richEditor.isActive('code'), group: 'inline', run: () => richEditor.chain().focus().toggleCode().run() },
        { id: 'link', content: <LinkIcon size={13} />, titleKey: 'format.link', active: richEditor.isActive('link'), isLink: true, group: 'inline', run: () => {} },
        { id: 'h1', content: <span className="text-[11px] font-medium">H1</span>, titleKey: 'format.h1', active: richEditor.isActive('heading', { level: 1 }), group: 'heading', run: () => richEditor.chain().focus().toggleHeading({ level: 1 }).run() },
        { id: 'h2', content: <span className="text-[11px] font-medium">H2</span>, titleKey: 'format.h2', active: richEditor.isActive('heading', { level: 2 }), group: 'heading', run: () => richEditor.chain().focus().toggleHeading({ level: 2 }).run() },
        { id: 'h3', content: <span className="text-[11px] font-medium">H3</span>, titleKey: 'format.h3', active: richEditor.isActive('heading', { level: 3 }), group: 'heading', run: () => richEditor.chain().focus().toggleHeading({ level: 3 }).run() },
        { id: 'ul', content: <BulletListIcon size={13} />, titleKey: 'format.unorderedList', active: richEditor.isActive('bulletList'), group: 'block', run: () => richEditor.chain().focus().toggleBulletList().run() },
        { id: 'ol', content: <OrderedListIcon size={13} />, titleKey: 'format.orderedList', active: richEditor.isActive('orderedList'), group: 'block', run: () => richEditor.chain().focus().toggleOrderedList().run() },
        { id: 'task', content: <TaskListIcon size={13} />, titleKey: 'format.taskList', active: richEditor.isActive('taskList'), group: 'block', run: () => richEditor.chain().focus().toggleTaskList().run() },
        { id: 'quote', content: <QuoteIcon size={13} />, titleKey: 'format.blockquote', active: richEditor.isActive('blockquote'), group: 'block', run: () => richEditor.chain().focus().toggleBlockquote().run() },
        { id: 'codeBlock', content: <CodeIcon size={13} />, titleKey: 'format.codeBlock', active: richEditor.isActive('codeBlock'), group: 'block', run: () => richEditor.chain().focus().toggleCodeBlock().run() },
        { id: 'table', content: <TableIcon size={13} />, titleKey: 'format.table', active: richEditor.isActive('table'), group: 'block', run: () => richEditor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
        { id: 'hr', content: <HrIcon size={13} />, titleKey: 'format.hr', group: 'block', run: () => richEditor.chain().focus().setHorizontalRule().run() },
      ]
    : view
      ? [
          { id: 'bold', content: <span className="font-semibold">B</span>, titleKey: 'format.bold', shortcut: 'Mod+B', group: 'inline', run: () => wrapSelection(view, '**', '**') },
          { id: 'italic', content: <span className="italic font-serif text-[13px]">I</span>, titleKey: 'format.italic', shortcut: 'Mod+I', group: 'inline', run: () => wrapSelection(view, '*', '*') },
          { id: 'code', content: <span className="font-mono text-[11px]">{'<>'}</span>, titleKey: 'format.inlineCode', group: 'inline', run: () => wrapSelection(view, '`', '`') },
          { id: 'link', content: <LinkIcon size={13} />, titleKey: 'format.link', isLink: true, group: 'inline', run: () => {} },
          { id: 'heading', content: <span className="text-[11px] font-medium">H</span>, titleKey: 'format.heading', group: 'heading', run: () => insertHeading(view) },
          { id: 'ul', content: <BulletListIcon size={13} />, titleKey: 'format.unorderedList', group: 'block', run: () => prefixLines(view, '- ') },
          { id: 'ol', content: <OrderedListIcon size={13} />, titleKey: 'format.orderedList', group: 'block', run: () => prefixLines(view, '1. ') },
          { id: 'task', content: <TaskListIcon size={13} />, titleKey: 'format.taskList', group: 'block', run: () => prefixLines(view, '- [ ] ') },
          { id: 'quote', content: <QuoteIcon size={13} />, titleKey: 'format.blockquote', group: 'block', run: () => prefixLines(view, '> ') },
          {
            id: 'hr',
            content: <HrIcon size={13} />,
            titleKey: 'format.hr',
            group: 'block',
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
      className="fixed z-[100] flex items-center gap-0.5 p-1 rounded-[var(--radius-sheet)] border transition-all duration-150"
      style={{
        top: pos.top,
        left: pos.left,
        background: 'var(--bg-elevated)',
        borderColor: 'var(--border-hairline)',
        boxShadow: 'var(--shadow-float)',
        transform: visible ? 'scale(1) translateY(0)' : 'scale(0.96) translateY(-3px)',
        opacity: visible ? 1 : 0,
        transformOrigin: pos.placedBelow ? 'top left' : 'bottom left',
      }}
    >
      {linkMode ? (
        <div className="flex items-center gap-1 px-0.5">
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
            className="w-52 px-2 py-1 rounded-[var(--radius-micro)] text-xs outline-none border"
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
            className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors"
            style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <CheckIcon size={12} />
          </button>
          <button
            type="button"
            onClick={cancelLink}
            title={t('format.cancelLink')}
            aria-label={t('format.cancelLink')}
            className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <CloseIcon size={10} />
          </button>
        </div>
      ) : (
        buttons.map((btn, idx) => {
          const prevGroup = idx > 0 ? buttons[idx - 1].group : btn.group
          const showDivider = idx > 0 && btn.group !== prevGroup
          const btnTitle = btn.shortcut
            ? t(btn.titleKey, { shortcut: formatShortcut(btn.shortcut) })
            : t(btn.titleKey)
          return (
            <div key={btn.id} className="flex items-center">
              {showDivider && (
                <span className="w-px h-3.5 mx-1 shrink-0" style={{ background: 'var(--border-subtle)' }} />
              )}
              <button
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
                className="flex items-center justify-center min-w-[26px] h-[26px] px-1.5 rounded-[var(--radius-micro)] text-xs font-medium transition-colors duration-75 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                style={{
                  background: btn.active ? 'var(--accent-muted)' : 'transparent',
                  color: btn.active ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                {btn.content}
              </button>
            </div>
          )
        })
      )}
    </div>
  )
}
