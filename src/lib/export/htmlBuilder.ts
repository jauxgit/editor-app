import type { Plugin } from 'unified'
import remarkGfm from 'remark-gfm'
import rehypeSlug from 'rehype-slug'
import { getFont } from '../editorFonts'
import { editorThemes, getTheme } from '../editorThemes'
import { loadHighlightThemeCss, type HighlightThemeId } from '../highlightThemes'
import {
  rehypeCachedHighlight,
  renderMarkdownWithPlugins,
  resolveLocalImagePath,
} from '../markdownEngine'
import { rehypeCodeLabels, rehypeMarkExplicitLanguage } from '../rehype-code-labels'
import { rehypeToc } from '../rehype-toc'
import type { LocalImageReader } from './types'

const MAX_TOTAL_INLINED_IMAGE_BYTES = 48 * 1024 * 1024

export interface BuildStandaloneHtmlOptions {
  title: string
  themeId: string
  highlightThemeId: HighlightThemeId
  fontId: string
  fontSize?: number
  language?: 'zh' | 'en'
  docPath?: string | null
  workspaceRoot?: string | null
  target: 'html' | 'pdf' | 'png'
  forceLightTheme?: boolean
  readLocalImage?: LocalImageReader
  extraRemarkPlugins?: [Plugin, unknown?][]
  extraRehypePlugins?: [Plugin, unknown?][]
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function decodeHtmlAttr(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16)
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10)
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/** 纵深防御：导出 HTML 中剥离 file:/markedit:/blob: 等不可移植或可能绕过边界的图片协议 */
function stripDisallowedExportImageSchemes(html: string): string {
  if (!html.includes('<img')) return html
  return html.replace(/(<img\b[^>]*?)\s+\bsrc="([^"]+)"([^>]*>)/gi, (full, before, rawSrc, after) => {
    const decoded = decodeHtmlAttr(rawSrc).trim()
    let compact = ''
    for (const ch of decoded) {
      const code = ch.codePointAt(0) ?? 0
      if (code > 0x20 && code !== 0x7f) compact += ch
    }
    const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compact)?.[1]?.toLowerCase()
    if (scheme && scheme !== 'http' && scheme !== 'https' && scheme !== 'data') {
      return `${before}${after}`
    }
    return full
  })
}

/** 移除预览模式下的交互式代码复制按钮，保持导出文档静态纯净 */
function stripInteractivePreviewControls(html: string): string {
  return html.replace(/<button\b[^>]*\bclass="[^"]*\bcode-copy-btn\b[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
}

/** 将相对路径的本地 <img src="..."> 经受控读取器转为离线 data URI */
export async function inlineLocalImagesInHtml(
  html: string,
  options: {
    docPath?: string | null
    workspaceRoot?: string | null
    readLocalImage?: LocalImageReader
  },
): Promise<string> {
  const { docPath, workspaceRoot, readLocalImage } = options
  if (!readLocalImage || !html.includes('<img')) return html

  const imgSrcRe = /(<img\b[^>]*?\bsrc=")([^"]+)(")/gi
  const matches: Array<{ full: string; prefix: string; src: string; suffix: string; index: number }> = []
  let m: RegExpExecArray | null
  while ((m = imgSrcRe.exec(html)) !== null) {
    matches.push({ full: m[0], prefix: m[1], src: m[2], suffix: m[3], index: m.index })
  }
  if (matches.length === 0) return html

  const cache = new Map<string, string | null>()
  let totalBytes = 0
  const replacements = new Map<number, string>()

  for (const match of matches) {
    const decodedSrc = decodeHtmlAttr(match.src)
    const absPath = resolveLocalImagePath(decodedSrc, docPath, workspaceRoot)
    if (!absPath) continue

    let dataUrl = cache.get(absPath)
    if (dataUrl === undefined) {
      if (totalBytes >= MAX_TOTAL_INLINED_IMAGE_BYTES) {
        dataUrl = null
      } else {
        try {
          const res = await readLocalImage(absPath)
          if (res.ok && typeof res.dataUrl === 'string' && res.dataUrl.startsWith('data:')) {
            const bytes = res.byteLength ?? res.dataUrl.length
            if (totalBytes + bytes <= MAX_TOTAL_INLINED_IMAGE_BYTES) {
              totalBytes += bytes
              dataUrl = res.dataUrl
            } else {
              dataUrl = null
            }
          } else {
            dataUrl = null
          }
        } catch {
          dataUrl = null
        }
      }
      cache.set(absPath, dataUrl)
    }

    if (dataUrl) {
      replacements.set(match.index, `${match.prefix}${dataUrl}${match.suffix}`)
    }
  }

  if (replacements.size === 0) return html

  let cursor = 0
  let out = ''
  for (const match of matches) {
    const rep = replacements.get(match.index)
    if (rep === undefined) continue
    out += html.slice(cursor, match.index) + rep
    cursor = match.index + match.full.length
  }
  out += html.slice(cursor)
  return out
}

function buildExportStylesheet(params: {
  vars: Record<string, string>
  isDark: boolean
  uiFont: string
  monoFont: string
  fontSize: number
  target: 'html' | 'pdf' | 'png'
}): string {
  const { vars, isDark, uiFont, monoFont, fontSize, target } = params
  const cssVars = Object.entries(vars)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n')

  const bodyBg = isDark ? 'var(--bg-elevated)' : target === 'pdf' ? '#ffffff' : 'var(--bg-elevated)'
  const printBg = isDark ? 'var(--bg-elevated)' : '#ffffff'
  const pagePadding =
    target === 'pdf'
      ? '0'
      : target === 'png'
        ? '40px 48px 48px'
        : '48px clamp(20px, 5vw, 64px) 72px'
  const maxWidth = target === 'pdf' ? 'none' : target === 'png' ? '100%' : '820px'

  return `:root {
${cssVars}
  --export-font-ui: ${uiFont};
  --export-font-mono: ${monoFont};
}

*, *::before, *::after { box-sizing: border-box; }

html, body {
  margin: 0;
  padding: 0;
  background: ${bodyBg};
  color: var(--text-primary);
  font-family: var(--export-font-ui);
  font-size: ${fontSize}px;
  line-height: 1.75;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}

.markedit-export {
  max-width: ${maxWidth};
  margin: 0 auto;
  padding: ${pagePadding};
  word-wrap: break-word;
  overflow-wrap: anywhere;
}

.markedit-export > *:first-child { margin-top: 0; }

.markedit-export h1,
.markedit-export h2,
.markedit-export h3,
.markedit-export h4,
.markedit-export h5,
.markedit-export h6 {
  color: var(--text-primary);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.015em;
  break-after: avoid;
  page-break-after: avoid;
}

.markedit-export h1 {
  font-size: 2em;
  margin: 1.8em 0 0.7em;
  padding-bottom: 0.35em;
  border-bottom: 1px solid var(--border-hairline);
}
.markedit-export h2 {
  font-size: 1.5em;
  margin: 1.6em 0 0.55em;
  padding-bottom: 0.25em;
  border-bottom: 1px solid var(--border-subtle);
}
.markedit-export h3 { font-size: 1.24em; font-weight: 600; margin: 1.35em 0 0.45em; }
.markedit-export h4 { font-size: 1.06em; font-weight: 600; margin: 1.1em 0 0.35em; }
.markedit-export h5 { font-size: 0.95em; font-weight: 600; margin: 0.95em 0 0.3em; }
.markedit-export h6 { font-size: 0.88em; font-weight: 600; margin: 0.9em 0 0.3em; color: var(--text-secondary); }

.markedit-export p { margin: 0.85em 0; }

.markedit-export a {
  color: var(--accent-ink, var(--accent));
  text-decoration: underline;
  text-underline-offset: 2px;
}

.markedit-export strong { font-weight: 650; }
.markedit-export del { color: var(--text-dim); }

.markedit-export ul,
.markedit-export ol {
  margin: 0.8em 0;
  padding-left: 1.65em;
}
.markedit-export li { margin: 0.28em 0; }
.markedit-export li > p { margin: 0.35em 0; }
.markedit-export ul.contains-task-list { list-style: none; padding-left: 0.4em; }
.markedit-export li.task-list-item input[type="checkbox"] {
  margin-right: 0.5em;
  vertical-align: middle;
  accent-color: var(--accent);
}

.markedit-export blockquote {
  margin: 1em 0;
  padding: 0.5em 1em;
  border-left: 3px solid var(--accent);
  background: var(--bg-surface);
  color: var(--text-secondary);
  border-radius: 0 6px 6px 0;
  break-inside: avoid;
}
.markedit-export blockquote > *:first-child { margin-top: 0; }
.markedit-export blockquote > *:last-child { margin-bottom: 0; }

.markedit-export hr {
  border: none;
  border-top: 1px solid var(--border-hairline);
  margin: 1.6em 0;
}

.markedit-export code {
  font-family: var(--export-font-mono);
  font-size: 0.88em;
}
.markedit-export :not(pre) > code {
  padding: 0.14em 0.4em;
  border-radius: 4px;
  background: var(--code-block-bg);
  color: var(--code-block-fg, var(--text-primary));
  border: 1px solid var(--border-subtle);
}

.markedit-export .code-block-wrapper {
  margin: 1em 0;
  border-radius: 8px;
  border: 1px solid var(--border-hairline);
  background: var(--code-block-bg);
  overflow: hidden;
  break-inside: avoid;
}
.markedit-export .code-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 12px;
  font-family: var(--export-font-mono);
  font-size: 11px;
  color: var(--code-header-fg, var(--text-secondary));
  background: var(--code-header-bg, var(--bg-surface));
  border-bottom: 1px solid var(--border-subtle);
  text-transform: lowercase;
}
.markedit-export .code-lang-label {
  font-weight: 500;
  letter-spacing: 0.02em;
}
.markedit-export pre {
  margin: 1em 0;
  padding: 12px 14px;
  overflow-x: auto;
  border-radius: 8px;
  background: var(--code-block-bg);
  color: var(--code-block-fg, var(--text-primary));
  line-height: 1.55;
  break-inside: avoid;
}
.markedit-export .code-block-wrapper pre {
  margin: 0;
  border-radius: 0;
  background: transparent;
}
.markedit-export pre code {
  background: transparent !important;
  padding: 0 !important;
  border: none !important;
  white-space: pre-wrap;
  word-break: break-word;
}

.markedit-export table {
  width: 100%;
  border-collapse: collapse;
  margin: 1.1em 0;
  font-size: 0.93em;
}
.markedit-export thead { display: table-header-group; }
.markedit-export tr { break-inside: avoid; }
.markedit-export th,
.markedit-export td {
  border: 1px solid var(--border-hairline);
  padding: 7px 11px;
  text-align: left;
  vertical-align: top;
}
.markedit-export th {
  background: var(--bg-surface);
  font-weight: 600;
}

.markedit-export img {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 1em 0;
  border-radius: 6px;
  border: 1px solid var(--border-subtle);
  break-inside: avoid;
}

.markedit-export .toc-inline {
  margin: 1em 0;
  padding: 12px 16px;
  border-radius: 8px;
  border: 1px solid var(--border-hairline);
  background: var(--bg-surface);
  font-size: 0.92em;
}
.markedit-export .toc-inline ul { margin: 0.3em 0; }

@media print {
  html, body { background: ${printBg} !important; }
  .markedit-export { max-width: none; padding: 0; }
  .markedit-export pre,
  .markedit-export .code-block-wrapper { white-space: pre-wrap; }
}`
}

/** 将 Markdown 编译为离线自包含 HTML5 文档（供 HTML / PDF / PNG 导出共用） */
export async function buildStandaloneHtml(
  markdown: string,
  options: BuildStandaloneHtmlOptions,
): Promise<string> {
  const lightFallback = editorThemes.find((item) => item.id === 'studio-light') ?? editorThemes[0]
  const activeTheme = getTheme(options.themeId) ?? lightFallback
  const effectiveTheme = options.forceLightTheme && activeTheme.isDark ? lightFallback : activeTheme
  const effectiveHighlightId = (
    options.forceLightTheme && activeTheme.isDark
      ? lightFallback.highlightThemeId
      : options.highlightThemeId
  ) as HighlightThemeId

  const fontDef = getFont(options.fontId)
  const uiFont =
    fontDef?.uiFont ||
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"
  const monoFont =
    fontDef?.monoFont ||
    "'JetBrains Mono', 'Cascadia Code', Consolas, 'Courier New', monospace"
  const fontSize = Math.min(Math.max(options.fontSize ?? 15, 11), 24)

  const remarkPlugins: [Plugin, unknown?][] = [
    [remarkGfm as unknown as Plugin],
    ...(options.extraRemarkPlugins ?? []),
  ]
  const rehypePlugins: [Plugin, unknown?][] = []
  if (options.extraRehypePlugins && options.extraRehypePlugins.length > 0) {
    let highlightAdded = false
    let slugAdded = false
    let tocAdded = false
    for (const [plugin, opts] of options.extraRehypePlugins) {
      if (plugin === (rehypeSlug as unknown as Plugin)) slugAdded = true
      if (plugin === (rehypeToc as unknown as Plugin)) tocAdded = true
      if (plugin === (rehypeCodeLabels as unknown as Plugin)) {
        if (!highlightAdded) {
          rehypePlugins.push([rehypeCachedHighlight as unknown as Plugin])
          highlightAdded = true
        }
        rehypePlugins.push([
          plugin,
          { ...(typeof opts === 'object' && opts ? opts : {}), lang: options.language ?? 'zh' },
        ])
      } else {
        rehypePlugins.push([plugin, opts])
      }
    }
    if (!slugAdded) rehypePlugins.unshift([rehypeSlug as unknown as Plugin])
    if (!tocAdded) rehypePlugins.splice(1, 0, [rehypeToc as unknown as Plugin])
    if (!highlightAdded) rehypePlugins.push([rehypeCachedHighlight as unknown as Plugin])
  } else {
    rehypePlugins.push(
      [rehypeSlug as unknown as Plugin],
      [rehypeToc as unknown as Plugin],
      [rehypeMarkExplicitLanguage as unknown as Plugin],
      [rehypeCachedHighlight as unknown as Plugin],
      [rehypeCodeLabels as unknown as Plugin, { lang: options.language ?? 'zh' }],
    )
  }

  let bodyHtml = renderMarkdownWithPlugins(
    markdown ?? '',
    { remarkPlugins, rehypePlugins },
    true,
  )
  bodyHtml = stripInteractivePreviewControls(bodyHtml)
  bodyHtml = await inlineLocalImagesInHtml(bodyHtml, {
    docPath: options.docPath,
    workspaceRoot: options.workspaceRoot,
    readLocalImage: options.readLocalImage,
  })
  bodyHtml = stripDisallowedExportImageSchemes(bodyHtml)

  const hljsCss = await loadHighlightThemeCss(effectiveHighlightId)
  const styleCss = buildExportStylesheet({
    vars: effectiveTheme.vars,
    isDark: effectiveTheme.isDark,
    uiFont,
    monoFont,
    fontSize,
    target: options.target,
  })
  const safeTitle = escapeHtml(options.title || 'MarkEdit Document')
  const langAttr = options.language === 'en' ? 'en' : 'zh-CN'

  return `<!DOCTYPE html>
<html lang="${langAttr}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https: http:; style-src 'unsafe-inline';" />
  <title>${safeTitle}</title>
  <style>
${styleCss}
${hljsCss}
  </style>
</head>
<body>
  <article class="markedit-export">
${bodyHtml}
  </article>
</body>
</html>
`
}
