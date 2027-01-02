/**
 * 统一编辑器适配器：屏蔽 CM6 源码模式与 TipTap 所见即所得模式的差异。
 * 仅包含轻量接口与注册表，可安全进入首屏包。
 */

export interface TocItem {
  id: string
  text: string
  level: number
}

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

/** 双编辑内核统一格式化动作；每个方法返回命令是否实际执行 */
export interface EditorFormatActions {
  setHeading(level: HeadingLevel): boolean
  toggleBold(): boolean
  toggleItalic(): boolean
  toggleStrike(): boolean
  toggleInlineCode(): boolean
  insertCodeBlock(language?: string): boolean
  insertLink(url?: string, text?: string): boolean
  insertImage(url?: string, alt?: string): boolean
  toggleBulletList(): boolean
  toggleOrderedList(): boolean
  toggleTaskList(): boolean
  toggleBlockquote(): boolean
  insertHorizontalRule(): boolean
}

export interface ActiveEditorAdapter {
  kind: 'cm6' | 'wysiwyg'
  docPath: string
  getMarkdown: () => string
  focus: () => void
  undo: () => boolean
  redo: () => boolean
  insertText: (text: string) => void
  getSelectedText: () => string
  deleteSelection: () => boolean
  selectAll: () => void
  scrollToHeading?: (id: string, index: number) => void
  scrollToLine?: (line: number, query?: string) => void
  format?: EditorFormatActions
}

export interface InlineWrapResult {
  replaceFrom: number
  replaceTo: number
  insert: string
  selectionAnchor: number
  selectionHead: number
}

/** 统计选区两侧连续星号；仅当两侧均为奇数个时视为已包裹斜体 */
function getItalicUnwrapCount(text: string, from: number, to: number): number {
  if (from >= to) return 0
  let before = 0
  for (let i = from - 1; i >= 0 && text.charAt(i) === '*'; i--) before++
  let after = 0
  for (let i = to; i < text.length && text.charAt(i) === '*'; i++) after++
  return before % 2 === 1 && after % 2 === 1 ? 1 : 0
}

/** 计算源码模式行内包裹/剥离的变更与选区，纯函数便于单测 */
export function computeInlineWrap(
  text: string,
  from: number,
  to: number,
  before: string,
  after: string,
): InlineWrapResult {
  const selected = text.slice(from, to)
  if (from !== to) {
    if (before === '*' && after === '*') {
      if (getItalicUnwrapCount(text, from, to) === 1) {
        return {
          replaceFrom: from - 1,
          replaceTo: to + 1,
          insert: selected,
          selectionAnchor: from - 1,
          selectionHead: from - 1 + selected.length,
        }
      }
    } else {
      const outerBefore = text.slice(Math.max(0, from - before.length), from)
      const outerAfter = text.slice(to, Math.min(text.length, to + after.length))
      if (outerBefore === before && outerAfter === after) {
        return {
          replaceFrom: from - before.length,
          replaceTo: to + after.length,
          insert: selected,
          selectionAnchor: from - before.length,
          selectionHead: from - before.length + selected.length,
        }
      }
    }
  }
  return {
    replaceFrom: from,
    replaceTo: to,
    insert: before + selected + after,
    selectionAnchor: from + before.length,
    selectionHead: from + before.length + selected.length,
  }
}

export interface LinePrefixToggleResult {
  text: string
  removedLength: number
  insertedLength: number
}

/** 单行切换块前缀（命中则去掉，否则前置） */
export function toggleLinePrefixText(
  line: string,
  prefix: string,
  matcher: RegExp,
): LinePrefixToggleResult {
  const match = matcher.exec(line)
  if (match) {
    return {
      text: line.slice(match[0].length),
      removedLength: match[0].length,
      insertedLength: 0,
    }
  }
  return {
    text: prefix + line,
    removedLength: 0,
    insertedLength: prefix.length,
  }
}

/** 前缀增删后保留行内相对光标偏移 */
export function mapOffsetAfterPrefixToggle(
  offsetInLine: number,
  removedLength: number,
  insertedLength: number,
): number {
  return Math.max(0, offsetInLine - removedLength) + insertedLength
}

const adapters: ActiveEditorAdapter[] = []

export function registerActiveEditorAdapter(adapter: ActiveEditorAdapter): void {
  const index = adapters.indexOf(adapter)
  if (index >= 0) adapters.splice(index, 1)
  adapters.push(adapter)
}

export function unregisterActiveEditorAdapter(adapter: ActiveEditorAdapter): void {
  const index = adapters.indexOf(adapter)
  if (index >= 0) adapters.splice(index, 1)
}

export function getActiveEditorAdapter(docPath?: string): ActiveEditorAdapter | null {
  if (docPath !== undefined) {
    for (let i = adapters.length - 1; i >= 0; i--) {
      if (adapters[i].docPath === docPath) return adapters[i]
    }
    return null
  }
  return adapters.length > 0 ? adapters[adapters.length - 1] : null
}

export type LineEnding = '\n' | '\r\n'

export function detectLineEnding(text: string): LineEnding {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

export function normalizeToLf(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

export function applyLineEnding(text: string, eol: LineEnding): string {
  const lf = normalizeToLf(text)
  return eol === '\r\n' ? lf.replace(/\n/g, '\r\n') : lf
}

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown', '.mdown', '.mkd'])

/** 判定路径是否按 Markdown 处理（未命名文档或无扩展名的 untitled-* 也视为 Markdown） */
export function isMarkdownFile(path?: string | null, isUntitled?: boolean): boolean {
  if (isUntitled === true) return true
  if (!path) return false
  const normalized = path.replace(/\\/g, '/')
  const base = normalized.slice(normalized.lastIndexOf('/') + 1)
  if (!base) return false
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return /^untitled/i.test(base)
  return MARKDOWN_EXTENSIONS.has(base.slice(dot).toLowerCase())
}
