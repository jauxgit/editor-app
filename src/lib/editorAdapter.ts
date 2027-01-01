/**
 * 统一编辑器适配器：屏蔽 CM6 源码模式与 TipTap 所见即所得模式的差异。
 * 仅包含轻量接口与注册表，可安全进入首屏包。
 */

export interface TocItem {
  id: string
  text: string
  level: number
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
