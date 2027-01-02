import { isMarkdownFile } from '../editorAdapter'
import { translate } from '../i18n'
import { pluginRegistry } from '../pluginRegistry'
import { flushEditorContentToTab } from '../workspaceActions'
import { useEditorStore } from '../../stores/editorStore'
import { useToastStore } from '../../stores/toastStore'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { buildStandaloneHtml } from './htmlBuilder'
import { markdownToPlainText } from './textBuilder'
import {
  DEFAULT_PDF_PREFERENCES,
  deriveExportBaseName,
  deriveExportDefaultPath,
  type ExportFormat,
  type LocalImageReader,
  type PdfExportPreferences,
} from './types'

let exportInFlight = false

function t(key: string, params?: Record<string, string | number>) {
  return translate(useEditorStore.getState().language, key, params)
}

function triggerBrowserDownload(filename: string, data: string | Uint8Array, mime: string) {
  const part: BlobPart = typeof data === 'string' ? data : new Uint8Array(data)
  const blob = new Blob([part], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function makeLocalImageReader(): LocalImageReader | undefined {
  const api = window.electronAPI
  if (!api?.readLocalImageForExport) return undefined
  return (absPath: string) => api.readLocalImageForExport(absPath)
}

export async function exportActiveDocument(
  format: ExportFormat,
  options?: { pdf?: PdfExportPreferences },
): Promise<boolean> {
  if (exportInFlight) return false

  const toast = useToastStore.getState()
  const ws = useWorkspaceStore.getState()
  const active = ws.openTabs.find((tab) => tab.path === ws.activeTabPath)
  if (!active) {
    toast.showToast({ type: 'warning', message: t('toast.noActiveFile') })
    return false
  }
  if (!isMarkdownFile(active.path, active.isUntitled)) {
    toast.showToast({ type: 'warning', message: t('export.markdownOnly') })
    return false
  }

  const current = flushEditorContentToTab(active)
  const editor = useEditorStore.getState()
  const baseName = deriveExportBaseName(current.name)
  const api = window.electronAPI
  const readLocalImage = makeLocalImageReader()

  exportInFlight = true
  try {
    toast.showToast({
      type: 'info',
      message: t('export.inProgress', { format: format.toUpperCase() }),
      duration: 2000,
    })

    if (format === 'txt') {
      const text = markdownToPlainText(current.content)
      const defaultPath = deriveExportDefaultPath(
        current.path,
        current.name,
        ws.root,
        current.isUntitled,
        'txt',
      )
      if (!api?.exportSaveFile) {
        triggerBrowserDownload(`${baseName}.txt`, text, 'text/plain;charset=utf-8')
        toast.showToast({ type: 'success', message: t('export.success', { format: 'TXT' }), detail: `${baseName}.txt` })
        return true
      }
      const res = await api.exportSaveFile({
        defaultPath,
        title: t('export.dialogTitle', { format: 'TXT' }),
        filters: [{ name: t('export.filterTxt'), extensions: ['txt'] }],
        content: text,
      })
      if (res.canceled) return false
      if (!res.ok) throw new Error(res.reason || 'export_failed')
      toast.showToast({ type: 'success', message: t('export.success', { format: 'TXT' }), detail: res.filePath })
      return true
    }

    if (format === 'html') {
      const html = await buildStandaloneHtml(current.content, {
        title: baseName,
        themeId: editor.theme,
        highlightThemeId: editor.highlightTheme,
        fontId: editor.font,
        fontSize: editor.fontSize,
        language: editor.language,
        docPath: current.isUntitled ? null : current.path,
        workspaceRoot: ws.root,
        target: 'html',
        forceLightTheme: false,
        readLocalImage,
        extraRemarkPlugins: pluginRegistry.getRemarkPlugins(),
        extraRehypePlugins: pluginRegistry.getRehypePlugins(),
      })
      const defaultPath = deriveExportDefaultPath(
        current.path,
        current.name,
        ws.root,
        current.isUntitled,
        'html',
      )
      if (!api?.exportSaveFile) {
        triggerBrowserDownload(`${baseName}.html`, html, 'text/html;charset=utf-8')
        toast.showToast({ type: 'success', message: t('export.success', { format: 'HTML' }), detail: `${baseName}.html` })
        return true
      }
      const res = await api.exportSaveFile({
        defaultPath,
        title: t('export.dialogTitle', { format: 'HTML' }),
        filters: [{ name: t('export.filterHtml'), extensions: ['html', 'htm'] }],
        content: html,
      })
      if (res.canceled) return false
      if (!res.ok) throw new Error(res.reason || 'export_failed')
      toast.showToast({ type: 'success', message: t('export.success', { format: 'HTML' }), detail: res.filePath })
      return true
    }

    if (format === 'docx') {
      // 仅在点击导出 Word 时动态加载 docx chunk，保证首屏与其他导出零负担
      const { markdownToDocxBytes } = await import('./docxBuilder')
      const bytes = await markdownToDocxBytes(current.content, {
        title: baseName,
        docPath: current.isUntitled ? null : current.path,
        workspaceRoot: ws.root,
        readLocalImage,
      })
      const defaultPath = deriveExportDefaultPath(
        current.path,
        current.name,
        ws.root,
        current.isUntitled,
        'docx',
      )
      if (!api?.exportSaveFile) {
        triggerBrowserDownload(
          `${baseName}.docx`,
          bytes,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        )
        toast.showToast({ type: 'success', message: t('export.success', { format: 'DOCX' }), detail: `${baseName}.docx` })
        return true
      }
      const res = await api.exportSaveFile({
        defaultPath,
        title: t('export.dialogTitle', { format: 'Word (.docx)' }),
        filters: [{ name: t('export.filterDocx'), extensions: ['docx'] }],
        bytes,
      })
      if (res.canceled) return false
      if (!res.ok) throw new Error(res.reason || 'export_failed')
      toast.showToast({ type: 'success', message: t('export.success', { format: 'DOCX' }), detail: res.filePath })
      return true
    }

    if (format === 'pdf') {
      if (!api?.exportPdf) {
        toast.showToast({ type: 'warning', message: t('export.desktopRequired') })
        return false
      }
      const pdfPrefs = options?.pdf ?? DEFAULT_PDF_PREFERENCES
      const html = await buildStandaloneHtml(current.content, {
        title: baseName,
        themeId: editor.theme,
        highlightThemeId: editor.highlightTheme,
        fontId: editor.font,
        fontSize: editor.fontSize,
        language: editor.language,
        docPath: current.isUntitled ? null : current.path,
        workspaceRoot: ws.root,
        target: 'pdf',
        forceLightTheme: pdfPrefs.forceLightTheme,
        readLocalImage,
        extraRemarkPlugins: pluginRegistry.getRemarkPlugins(),
        extraRehypePlugins: pluginRegistry.getRehypePlugins(),
      })
      const defaultPath = deriveExportDefaultPath(
        current.path,
        current.name,
        ws.root,
        current.isUntitled,
        'pdf',
      )
      const res = await api.exportPdf({
        html,
        defaultPath,
        title: t('export.dialogTitle', { format: 'PDF' }),
        options: {
          pageSize: pdfPrefs.pageSize,
          landscape: pdfPrefs.landscape,
          marginsType: pdfPrefs.marginsType,
          displayHeaderFooter: pdfPrefs.displayHeaderFooter,
          headerTitle: baseName,
          printBackground: true,
        },
      })
      if (res.canceled) return false
      if (!res.ok) throw new Error(res.reason || 'export_failed')
      toast.showToast({ type: 'success', message: t('export.success', { format: 'PDF' }), detail: res.filePath })
      return true
    }

    if (format === 'png') {
      if (!api?.exportPng) {
        toast.showToast({ type: 'warning', message: t('export.desktopRequired') })
        return false
      }
      const html = await buildStandaloneHtml(current.content, {
        title: baseName,
        themeId: editor.theme,
        highlightThemeId: editor.highlightTheme,
        fontId: editor.font,
        fontSize: editor.fontSize,
        language: editor.language,
        docPath: current.isUntitled ? null : current.path,
        workspaceRoot: ws.root,
        target: 'png',
        forceLightTheme: false,
        readLocalImage,
        extraRemarkPlugins: pluginRegistry.getRemarkPlugins(),
        extraRehypePlugins: pluginRegistry.getRehypePlugins(),
      })
      const defaultPath = deriveExportDefaultPath(
        current.path,
        current.name,
        ws.root,
        current.isUntitled,
        'png',
      )
      const res = await api.exportPng({
        html,
        defaultPath,
        title: t('export.dialogTitle', { format: 'PNG' }),
        width: 860,
      })
      if (res.canceled) return false
      if (!res.ok) throw new Error(res.reason || 'export_failed')
      toast.showToast({
        type: res.truncated ? 'warning' : 'success',
        message: res.truncated
          ? t('export.pngTruncated')
          : t('export.success', { format: 'PNG' }),
        detail: res.filePath,
      })
      return true
    }

    return false
  } catch (err) {
    toast.showToast({
      type: 'error',
      message: t('export.failed', { format: format.toUpperCase() }),
      detail: err instanceof Error ? err.message : String(err),
    })
    return false
  } finally {
    exportInFlight = false
  }
}
