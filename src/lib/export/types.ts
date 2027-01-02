import { joinPath } from '../commands'
import { parentDir } from '../pathUtils'

export type ExportFormat = 'pdf' | 'html' | 'docx' | 'png' | 'txt'

export type PdfPageSize = 'A4' | 'Letter' | 'Legal' | 'A3' | 'A5'
export type PdfMarginPreset = 'default' | 'narrow' | 'wide' | 'none'

export interface PdfExportPreferences {
  pageSize: PdfPageSize
  landscape: boolean
  marginsType: PdfMarginPreset
  displayHeaderFooter: boolean
  forceLightTheme: boolean
}

export const DEFAULT_PDF_PREFERENCES: PdfExportPreferences = {
  pageSize: 'A4',
  landscape: false,
  marginsType: 'default',
  displayHeaderFooter: true,
  forceLightTheme: true,
}

const PDF_PREFS_STORAGE_KEY = 'markedit-pdf-export-prefs'
const VALID_PAGE_SIZES = new Set<PdfPageSize>(['A4', 'Letter', 'Legal', 'A3', 'A5'])
const VALID_MARGINS = new Set<PdfMarginPreset>(['default', 'narrow', 'wide', 'none'])

export function loadPdfPreferences(): PdfExportPreferences {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PDF_PREFERENCES }
    const raw = localStorage.getItem(PDF_PREFS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PDF_PREFERENCES }
    const parsed = JSON.parse(raw) as Partial<PdfExportPreferences>
    return {
      pageSize:
        parsed.pageSize && VALID_PAGE_SIZES.has(parsed.pageSize)
          ? parsed.pageSize
          : DEFAULT_PDF_PREFERENCES.pageSize,
      landscape:
        typeof parsed.landscape === 'boolean'
          ? parsed.landscape
          : DEFAULT_PDF_PREFERENCES.landscape,
      marginsType:
        parsed.marginsType && VALID_MARGINS.has(parsed.marginsType)
          ? parsed.marginsType
          : DEFAULT_PDF_PREFERENCES.marginsType,
      displayHeaderFooter:
        typeof parsed.displayHeaderFooter === 'boolean'
          ? parsed.displayHeaderFooter
          : DEFAULT_PDF_PREFERENCES.displayHeaderFooter,
      forceLightTheme:
        typeof parsed.forceLightTheme === 'boolean'
          ? parsed.forceLightTheme
          : DEFAULT_PDF_PREFERENCES.forceLightTheme,
    }
  } catch {
    return { ...DEFAULT_PDF_PREFERENCES }
  }
}

export function savePdfPreferences(prefs: PdfExportPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(PDF_PREFS_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore storage failures */
  }
}

const WINDOWS_RESERVED_NAME_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

export function deriveExportBaseName(tabName: string): string {
  const trimmed = (tabName || 'document').trim()
  const stripped = trimmed.replace(/\.(md|markdown|mdown|mkd|mdx|txt)$/i, '')
  let cleaned = ''
  for (let i = 0; i < stripped.length; i++) {
    const code = stripped.charCodeAt(i)
    cleaned += code <= 0x1f || code === 0x7f ? '_' : stripped[i]
  }
  const safe = cleaned
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .trim()
  if (!safe) return 'document'
  if (WINDOWS_RESERVED_NAME_RE.test(safe)) return `${safe}_`
  return safe
}

export function deriveExportDefaultPath(
  tabPath: string | undefined,
  tabName: string,
  workspaceRoot: string | null,
  isUntitled: boolean | undefined,
  extension: string,
): string {
  const baseName = deriveExportBaseName(tabName)
  const filename = `${baseName}.${extension}`
  if (tabPath && !isUntitled) {
    const dir = parentDir(tabPath)
    if (dir) return joinPath(dir, filename)
  }
  if (workspaceRoot) {
    return joinPath(workspaceRoot, filename)
  }
  return filename
}

export interface LocalImageResult {
  ok: boolean
  dataUrl?: string
  mime?: string
  byteLength?: number
  reason?: string
}

export type LocalImageReader = (absPath: string) => Promise<LocalImageResult>
