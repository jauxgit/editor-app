import {
  getActiveEditorAdapter,
  isMarkdownFile,
  type HeadingLevel,
} from './editorAdapter'

/** 模式无关的统一编辑 API（window.markeditAPI.editor） */
export interface MarkEditPluginEditorAPI {
  getMode(): 'wysiwyg' | 'source' | null
  isMarkdown(): boolean
  focus(): boolean
  getContent(): string
  getSelectedText(): string
  insertText(text: string): boolean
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
  undo(): boolean
  redo(): boolean
}

export function createPluginEditorAPI(): MarkEditPluginEditorAPI {
  const getAdapter = () => getActiveEditorAdapter()

  return {
    getMode() {
      const adapter = getAdapter()
      if (!adapter) return null
      return adapter.kind === 'wysiwyg' ? 'wysiwyg' : 'source'
    },
    isMarkdown() {
      const adapter = getAdapter()
      if (!adapter) return false
      return adapter.kind === 'wysiwyg' || isMarkdownFile(adapter.docPath)
    },
    focus() {
      const adapter = getAdapter()
      if (!adapter) return false
      adapter.focus()
      return true
    },
    getContent() {
      return getAdapter()?.getMarkdown() ?? ''
    },
    getSelectedText() {
      return getAdapter()?.getSelectedText() ?? ''
    },
    insertText(text: string) {
      const adapter = getAdapter()
      if (!adapter) return false
      adapter.insertText(text)
      return true
    },
    setHeading(level: HeadingLevel) {
      return getAdapter()?.format?.setHeading(level) ?? false
    },
    toggleBold() {
      return getAdapter()?.format?.toggleBold() ?? false
    },
    toggleItalic() {
      return getAdapter()?.format?.toggleItalic() ?? false
    },
    toggleStrike() {
      return getAdapter()?.format?.toggleStrike() ?? false
    },
    toggleInlineCode() {
      return getAdapter()?.format?.toggleInlineCode() ?? false
    },
    insertCodeBlock(language?: string) {
      return getAdapter()?.format?.insertCodeBlock(language) ?? false
    },
    insertLink(url?: string, text?: string) {
      return getAdapter()?.format?.insertLink(url, text) ?? false
    },
    insertImage(url?: string, alt?: string) {
      return getAdapter()?.format?.insertImage(url, alt) ?? false
    },
    toggleBulletList() {
      return getAdapter()?.format?.toggleBulletList() ?? false
    },
    toggleOrderedList() {
      return getAdapter()?.format?.toggleOrderedList() ?? false
    },
    toggleTaskList() {
      return getAdapter()?.format?.toggleTaskList() ?? false
    },
    toggleBlockquote() {
      return getAdapter()?.format?.toggleBlockquote() ?? false
    },
    insertHorizontalRule() {
      return getAdapter()?.format?.insertHorizontalRule() ?? false
    },
    undo() {
      return getAdapter()?.undo() ?? false
    },
    redo() {
      return getAdapter()?.redo() ?? false
    },
  }
}
