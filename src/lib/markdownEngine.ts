/** Markdown 重型渲染引擎（unified/remark/rehype/highlight.js），仅由懒加载预览与测试引入。 */
import { unified, type Plugin } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeSlug from 'rehype-slug'
import rehypeHighlight from 'rehype-highlight'
import rehypeStringify from 'rehype-stringify'
import { rehypeMarkExplicitLanguage, rehypeCodeLabels } from './rehype-code-labels'
import { rehypeToc } from './rehype-toc'
import { dirnameCompat } from './pathUtils'

const LINK_PROTOCOLS = /* @__PURE__ */ new Set(['http:', 'https:', 'mailto:', 'tel:'])
const IMAGE_PROTOCOLS = /* @__PURE__ */ new Set(['http:', 'https:', 'data:', 'blob:', 'file:', 'markedit:'])

/** 协议白名单：按浏览器规则剔除控制字符/空白后判定 scheme，防止 javascript: 注入 */
function isAllowedUrl(raw: string, allowed: Set<string>): boolean {
  let compact = ''
  for (const ch of raw.trim()) {
    const code = ch.codePointAt(0) ?? 0
    if (code > 0x20 && code !== 0x7f) compact += ch
  }
  if (!compact) return false
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compact)
  return !scheme || allowed.has(`${scheme[1].toLowerCase()}:`)
}

interface HastNode {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  value?: string
  children?: HastNode[]
}

function sanitizeUrlAttributes(node: HastNode): void {
  const props = node.type === 'element' ? node.properties : undefined
  const attr = props && (node.tagName === 'a' ? 'href' : node.tagName === 'img' ? 'src' : '')
  if (props && attr) {
    const value = attr ? props[attr] : undefined
    const allowed = attr === 'href' ? LINK_PROTOCOLS : IMAGE_PROTOCOLS
    if (typeof value === 'string' && !isAllowedUrl(value, allowed)) delete props[attr]
  }
  for (const child of node.children ?? []) sanitizeUrlAttributes(child)
}

function rehypeSafeUrls() {
  return (tree: HastNode) => sanitizeUrlAttributes(tree)
}

interface MdNode { type: string; value?: string; children?: MdNode[] }

/** 段落（非 code/inlineCode）内的单换行 → `<br>`；避免正则预处理污染代码块 */
export function remarkSoftBreaks() {
  const walk = (node: MdNode, inPara: boolean): void => {
    if (!node || typeof node !== 'object' || node.type === 'code' || node.type === 'inlineCode') return
    if (!Array.isArray(node.children)) return
    const parent = inPara || node.type === 'paragraph'
    const next: MdNode[] = []
    for (const child of node.children) {
      if (parent && child?.type === 'text' && typeof child.value === 'string' && child.value.includes('\n')) {
        child.value.split('\n').forEach((part, i) => {
          if (i > 0) next.push({ type: 'break' })
          if (part) next.push({ ...child, value: part })
        })
      } else {
        walk(child, parent)
        next.push(child)
      }
    }
    node.children = next
  }
  return (tree: MdNode) => walk(tree, false)
}

export interface LocalImageRewriteOptions {
  docPath?: string | null
  workspaceRoot?: string | null
  enabled?: boolean
}

function joinAndNormalizeLocalPath(base: string, relative: string): string {
  const combined = `${base.replace(/[\\/]+$/, '')}/${relative}`
  const sep = /^[a-zA-Z]:/.test(base) || base.includes('\\') ? '\\' : '/'
  const drive = /^([a-zA-Z]:)[/\\]/.exec(combined)?.[1] ?? ''
  const rest = drive ? combined.slice(drive.length + 1) : combined
  const stack: string[] = []
  for (const seg of rest.split(/[/\\]/)) {
    if (!seg || seg === '.') continue
    if (seg === '..') stack.pop()
    else stack.push(seg)
  }
  return drive
    ? `${drive}${sep}${stack.join(sep)}`
    : `${!drive && combined.startsWith('/') ? sep : ''}${stack.join(sep)}`
}

/** 相对图片路径 → 绝对路径（文档目录优先，退到工作区根）；协议/锚点/绝对路径返回 null */
export function resolveLocalImagePath(
  src: string,
  docPath?: string | null,
  workspaceRoot?: string | null,
): string | null {
  if (typeof src !== 'string') return null
  let raw = src.trim()
  if (!raw || raw.startsWith('#') || raw.startsWith('//')) return null
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) return null
  const queryIdx = raw.search(/[?#]/)
  if (queryIdx >= 0) raw = raw.slice(0, queryIdx)
  let decoded = raw
  try { if (raw) decoded = decodeURIComponent(raw) } catch { /* 保留原串 */ }
  if (!decoded || /^[\\/]/.test(decoded) || /^[a-zA-Z]:/.test(decoded)) return null
  const base = docPath ? dirnameCompat(docPath) || workspaceRoot || '' : workspaceRoot || ''
  return base ? joinAndNormalizeLocalPath(base, decoded) : null
}

/** 将相对 `<img src>` 改写为受控的 `markedit://local-asset/?path=...` */
export function rehypeLocalImages(options: LocalImageRewriteOptions = {}) {
  const walk = (node: HastNode): void => {
    if (node.type === 'element' && node.tagName === 'img' && typeof node.properties?.src === 'string') {
      const absPath = resolveLocalImagePath(node.properties.src, options.docPath, options.workspaceRoot)
      if (absPath) node.properties.src = `markedit://local-asset/?path=${encodeURIComponent(absPath)}`
    }
    for (const child of node.children ?? []) walk(child)
  }
  return (tree: HastNode) => { if (options.enabled) walk(tree) }
}

// ===== 代码块高亮 LRU 缓存 =====
const HIGHLIGHT_CACHE_LIMIT = 1000
interface HighlightCacheEntry { className: unknown[]; children: HastNode[] }
const highlightCache = /* @__PURE__ */ new Map<string, HighlightCacheEntry>()
const highlightStats = { hits: 0, misses: 0 }
let highlightTransform: ((tree: HastNode, file: { message: () => void }) => void) | null = null

function cloneHastNode(node: HastNode): HastNode {
  const clone: HastNode = { type: node.type }
  if (node.tagName !== undefined) clone.tagName = node.tagName
  if (node.value !== undefined) clone.value = node.value
  if (node.properties) {
    clone.properties = { ...node.properties }
    if (Array.isArray(node.properties.className)) clone.properties.className = [...node.properties.className]
  }
  if (node.children) clone.children = node.children.map(cloneHastNode)
  return clone
}

/** 与 rehype-highlight 一致的语言识别（`language-*` / `lang-*` / `no-highlight`） */
function getCodeLanguage(node: HastNode): string | false | undefined {
  const classes = node.properties?.className
  if (!Array.isArray(classes)) return undefined
  let name: string | undefined
  for (const cls of classes) {
    const value = String(cls)
    if (value === 'no-highlight' || value === 'nohighlight') return false
    if (!name && value.startsWith('lang-')) name = value.slice(5)
    if (!name && value.startsWith('language-')) name = value.slice(9)
  }
  return name
}

function highlightCodeNode(code: HastNode): void {
  if (!code.properties) return
  const lang = getCodeLanguage(code)
  if (lang === false || !lang) return
  let className = code.properties.className as unknown[] | undefined
  if (!Array.isArray(className)) {
    className = []
    code.properties.className = className
  }
  if (!className.includes('hljs')) className.unshift('hljs')

  let cacheable = true
  let text = ''
  for (const child of code.children ?? []) {
    if (child.type !== 'text' || typeof child.value !== 'string') {
      cacheable = false
      break
    }
    text += child.value
  }
  const cacheKey = cacheable ? `${lang}\0${text}` : ''
  if (cacheable) {
    const cached = highlightCache.get(cacheKey)
    if (cached) {
      highlightStats.hits++
      highlightCache.delete(cacheKey)
      highlightCache.set(cacheKey, cached)
      code.properties.className = [...cached.className]
      code.children = cached.children.map(cloneHastNode)
      return
    }
    highlightStats.misses++
  }

  const miniTree: HastNode = {
    type: 'root',
    children: [{ type: 'element', tagName: 'pre', properties: {}, children: [cloneHastNode(code)] }],
  }
  if (!highlightTransform) {
    const attach = rehypeHighlight as unknown as () => (tree: HastNode, file: { message: () => void }) => void
    highlightTransform = attach()
  }
  highlightTransform(miniTree, { message() {} })
  const outCode = miniTree.children?.[0]?.children?.[0]
  if (!outCode) return
  if (Array.isArray(outCode.properties?.className)) {
    code.properties.className = [...(outCode.properties!.className as unknown[])]
  }
  code.children = (outCode.children ?? []).map(cloneHastNode)
  if (!cacheable) return
  if (highlightCache.size >= HIGHLIGHT_CACHE_LIMIT) {
    const oldest = highlightCache.keys().next().value
    if (oldest !== undefined) highlightCache.delete(oldest)
  }
  highlightCache.set(cacheKey, {
    className: [...(code.properties.className as unknown[])],
    children: (code.children ?? []).map(cloneHastNode),
  })
}

/** 带 LRU 缓存的 rehype 语法高亮插件（输出与 `rehype-highlight` 默认选项一致） */
export function rehypeCachedHighlight() {
  const walk = (node: HastNode): void => {
    if (node.type === 'element' && node.tagName === 'pre') {
      const code = node.children?.find((c) => c.type === 'element' && c.tagName === 'code')
      if (code) highlightCodeNode(code)
      return
    }
    for (const child of node.children ?? []) walk(child)
  }
  return (tree: HastNode) => walk(tree)
}

/** 诊断/测试：高亮缓存命中情况 */
export function getHighlightCacheStats(): { size: number; hits: number; misses: number } {
  return { size: highlightCache.size, hits: highlightStats.hits, misses: highlightStats.misses }
}

interface ProcessorLike {
  use(plugin: Plugin, ...settings: unknown[]): ProcessorLike
  parse(doc: string): unknown
  runSync(tree: unknown): unknown
  stringify(tree: unknown): string
  processSync(doc: string): unknown
}

// ===== 动态插件处理器缓存（LRU 8） =====
const PROCESSOR_CACHE_LIMIT = 8
const processorCache: { key: string; processor: ProcessorLike }[] = []
const instanceIds = /* @__PURE__ */ new WeakMap<object, number>()
const symbolIds = /* @__PURE__ */ new Map<symbol, number>()
let instanceIdSeq = 0

/** 每个函数/对象/Symbol 实例分配稳定自增 ID，确保不可序列化配置也能区分 */
function stableInstanceId(value: object | symbol): number {
  if (typeof value === 'symbol') {
    let id = symbolIds.get(value)
    if (id === undefined) symbolIds.set(value, (id = ++instanceIdSeq))
    return id
  }
  let id = instanceIds.get(value)
  if (id === undefined) instanceIds.set(value, (id = ++instanceIdSeq))
  return id
}

function pluginSignature(plugin: unknown): string {
  if (typeof plugin !== 'function') return String(plugin)
  return `#${stableInstanceId(plugin)}`
}

/** 无损稳定序列化（无深度截断；支持循环引用、函数、Symbol、Date/RegExp/Map/Set） */
function stableSerialize(value: unknown, seen = new WeakSet<object>()): string {
  if (value === null) return 'null'
  if (value === undefined) return 'u'
  const type = typeof value
  if (type === 'string') return JSON.stringify(value)
  if (type === 'number' || type === 'boolean' || type === 'bigint') return String(value)
  if (type === 'function' || type === 'symbol') return `#${stableInstanceId(value as object | symbol)}`
  if (type !== 'object') return String(value)
  const obj = value as object
  if (seen.has(obj)) return `@cycle#${stableInstanceId(obj)}`
  seen.add(obj)
  let out: string
  if (Array.isArray(obj)) {
    out = `[${obj.map((item) => stableSerialize(item, seen)).join(',')}]`
  } else if (obj instanceof Date) {
    out = `Date(${obj.getTime()})`
  } else if (obj instanceof RegExp) {
    out = `RegExp(${String(obj)})`
  } else if (obj instanceof Map) {
    out = `Map(${[...obj].map(([k, v]) => `${stableSerialize(k, seen)}=>${stableSerialize(v, seen)}`).join(',')})`
  } else if (obj instanceof Set) {
    out = `Set(${[...obj].map((v) => stableSerialize(v, seen)).join(',')})`
  } else {
    const record = obj as Record<string, unknown>
    const keys = Object.keys(record).sort()
    out = `{${keys.map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key], seen)}`).join(',')}}`
  }
  seen.delete(obj)
  return out
}

function pluginsSignature(plugins: [Plugin, unknown?][] | undefined): string {
  return (plugins ?? [])
    .map(([plugin, opts]) => `${pluginSignature(plugin)}(${stableSerialize(opts)})`)
    .join('|')
}

interface RenderOptions { remarkPlugins?: [Plugin, unknown?][]; rehypePlugins?: [Plugin, unknown?][] }

function processorKey(options: RenderOptions): string {
  return `r:${pluginsSignature(options.remarkPlugins)};h:${pluginsSignature(options.rehypePlugins)}`
}

function applyPlugin(processor: ProcessorLike, plugin: Plugin, opts?: unknown): ProcessorLike {
  return opts === undefined ? processor.use(plugin) : processor.use(plugin, opts)
}

function getProcessor(options: RenderOptions, key: string): ProcessorLike {
  const hitIndex = processorCache.findIndex((entry) => entry.key === key)
  if (hitIndex >= 0) {
    const [hit] = processorCache.splice(hitIndex, 1)
    processorCache.unshift(hit)
    return hit.processor
  }
  let processor = (unified() as unknown as ProcessorLike).use(remarkParse as unknown as Plugin)
  for (const [plugin, opts] of options.remarkPlugins ?? []) processor = applyPlugin(processor, plugin, opts)
  processor = processor.use(remarkSoftBreaks as unknown as Plugin).use(remarkRehype as unknown as Plugin, { allowDangerousHtml: false })
  for (const [plugin, opts] of options.rehypePlugins ?? []) processor = applyPlugin(processor, plugin, opts)
  processor = processor.use(rehypeSafeUrls as unknown as Plugin).use(rehypeStringify as unknown as Plugin, { allowDangerousHtml: false })
  processorCache.unshift({ key, processor })
  if (processorCache.length > PROCESSOR_CACHE_LIMIT) processorCache.length = PROCESSOR_CACHE_LIMIT
  return processor
}

const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  remarkPlugins: [[remarkGfm as unknown as Plugin]],
  rehypePlugins: [
    [rehypeSlug as unknown as Plugin],
    [rehypeMarkExplicitLanguage as unknown as Plugin],
    [rehypeCachedHighlight as unknown as Plugin],
    [rehypeCodeLabels as unknown as Plugin],
  ],
}
const DEFAULT_PROCESSOR_KEY = processorKey(DEFAULT_RENDER_OPTIONS)

/** Markdown → HTML（默认管线，processSync） */
export function renderMarkdown(md: string): string {
  return String(getProcessor(DEFAULT_RENDER_OPTIONS, DEFAULT_PROCESSOR_KEY).processSync(md))
}

// ===== 分节增量渲染缓存 =====
// 大文档仅重解析变更 section；跨节标题 id 按 github-slugger 规则重排，
// 含 [TOC]/脚注/引用式定义或原始 HTML 块时回退全量渲染。
const SECTION_MIN_CHARS = 4096
const SECTION_CACHE_LIMIT = 2000
const HEADING_RE = /<h([1-6])([^>]*)>([\s\S]*?)<\/h\1>/g
const CONTAINER_PREFIX_RE = /^(?:[ \t]+|>[ \t]?|[*+-][ \t]+|\d{1,9}[.)][ \t]+)/
const REF_DEF_LINE_RE = /^(?:\[[^\]]+|[^[\]]+)\]:(?:\s|$)/

function hasReferenceDefinitionLine(line: string): boolean {
  if (!line.includes(']:')) return false
  let rest = line
  while (true) {
    const next = rest.replace(CONTAINER_PREFIX_RE, '')
    if (next === rest) break
    rest = next
  }
  return REF_DEF_LINE_RE.test(rest)
}
/** 只有整树语义安全的已知内置插件才允许走分节缓存，自定义/外置插件一律整篇渲染 */
const SECTION_SAFE_PLUGINS = /* @__PURE__ */ new Set<unknown>([
  remarkGfm,
  rehypeSlug,
  rehypeToc,
  rehypeHighlight,
  rehypeMarkExplicitLanguage,
  rehypeCachedHighlight,
  rehypeCodeLabels,
  rehypeLocalImages,
  rehypeSafeUrls,
])
interface HeadingInfo { base: string; id: string }
interface SectionCacheEntry { html: string; headings: HeadingInfo[]; slugVerified: boolean }
const sectionCache = /* @__PURE__ */ new Map<string, SectionCacheEntry>()
const sectionStats = { hits: 0, misses: 0, fallbacks: 0 }

/** github-slugger 兼容基线 slug；逐节验证不通过时回退全量渲染 */
function slugHeadingText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '').replace(/ /g, '-')
}

function nextSlug(occurrences: Map<string, number>, base: string): string {
  let result = base
  while (occurrences.has(result)) {
    const count = (occurrences.get(base) ?? 0) + 1
    occurrences.set(base, count)
    result = `${base}-${count}`
  }
  occurrences.set(result, 0)
  return result
}

function hastText(node: HastNode): string {
  if (typeof node.value === 'string') return node.value
  let text = ''
  for (const child of node.children ?? []) text += hastText(child)
  return text
}

function collectHeadings(tree: HastNode): Pick<SectionCacheEntry, 'headings' | 'slugVerified'> {
  const headings: HeadingInfo[] = []
  const occurrences = new Map<string, number>()
  let slugVerified = true
  const walk = (node: HastNode): void => {
    if (node.type === 'element' && node.tagName && /^h[1-6]$/.test(node.tagName)) {
      const id = node.properties?.id
      if (typeof id === 'string') {
        const base = slugHeadingText(hastText(node))
        headings.push({ base, id })
        if (slugVerified && nextSlug(occurrences, base) !== id) slugVerified = false
      }
    }
    for (const child of node.children ?? []) walk(child)
  }
  walk(tree)
  return { headings, slugVerified }
}

/** 在围栏代码块外的列 0 ATX 标题处切分；无法安全分节时返回 null */
function splitMarkdownSections(md: string): string[] | null {
  if (md.length < SECTION_MIN_CHARS || md.includes('[TOC]') || md.includes('[^')) {
    return null
  }
  const hasColonBracket = md.includes(']:')
  const sections: string[] = []
  let start = 0
  let pos = 0
  let fence = 0
  let fenceLen = 0
  while (pos <= md.length) {
    const nl = md.indexOf('\n', pos)
    const end = nl === -1 ? md.length : nl
    if (!fence && hasColonBracket && hasReferenceDefinitionLine(md.slice(pos, end))) {
      return null
    }
    let i = pos
    while (i < end && i - pos < 4 && md.charCodeAt(i) === 32) i++
    if (i - pos <= 3 && i < end) {
      const ch = md.charCodeAt(i)
      if (fence) {
        if (ch === fence) {
          let j = i
          while (j < end && md.charCodeAt(j) === ch) j++
          let k = j
          while (k < end && (md.charCodeAt(k) === 32 || md.charCodeAt(k) === 9 || md.charCodeAt(k) === 13)) k++
          if (j - i >= fenceLen && k === end) fence = 0
        }
      } else if (ch === 96 || ch === 126) {
        let j = i
        while (j < end && md.charCodeAt(j) === ch) j++
        if (j - i >= 3 && (ch === 126 || !md.slice(j, end).includes('`'))) {
          fence = ch
          fenceLen = j - i
        }
      } else if (ch === 60) {
        return null
      } else if (ch === 35 && i === pos) {
        let j = i
        while (j < end && md.charCodeAt(j) === 35 && j - i < 7) j++
        const after = md.charCodeAt(j)
        if (j - i <= 6 && (after === 32 || after === 9) && pos > start) {
          sections.push(md.slice(start, pos))
          start = pos
        }
      }
    }
    if (nl === -1) break
    pos = nl + 1
  }
  if (start < md.length) sections.push(md.slice(start))
  return sections.length >= 2 ? sections : null
}

function canUseSectionCache(options: RenderOptions): boolean {
  for (const plugin of [...(options.remarkPlugins ?? []), ...(options.rehypePlugins ?? [])]) {
    if (!SECTION_SAFE_PLUGINS.has(plugin[0])) return false
  }
  return true
}

function getSectionEntry(sectionMd: string, processor: ProcessorLike, pipelineKey: string): SectionCacheEntry {
  const key = `${pipelineKey}\0${sectionMd}`
  const hit = sectionCache.get(key)
  if (hit) {
    sectionStats.hits++
    sectionCache.delete(key)
    sectionCache.set(key, hit)
    return hit
  }
  sectionStats.misses++
  const tree = processor.runSync(processor.parse(sectionMd))
  const entry: SectionCacheEntry = { html: processor.stringify(tree), ...collectHeadings(tree as HastNode) }
  if (sectionCache.size >= SECTION_CACHE_LIMIT) sectionCache.delete(sectionCache.keys().next().value as string)
  sectionCache.set(key, entry)
  return entry
}

function rewriteHeadingIds(html: string, ids: string[]): string {
  let index = 0
  return html.replace(HEADING_RE, (match, tag: string, attrs: string, inner: string) => {
    const id = /(?:^|\s)id="([^"]*)"/.exec(attrs)?.[1]
    if (id === undefined) return match
    const next = ids[index++]
    if (next === undefined || next === id) return match
    return `<h${tag}${attrs.replace(/((?:^|\s)id=")[^"]*"/, `$1${next}"`)}>${inner}</h${tag}>`
  })
}

/** 诊断/测试：分节缓存命中与回退情况 */
export function getSectionCacheStats(): { size: number; hits: number; misses: number; fallbacks: number } {
  return { size: sectionCache.size, ...sectionStats }
}

/** Markdown → HTML（动态插件；大文档默认启用分节增量缓存，第三参可禁用） */
export function renderMarkdownWithPlugins(md: string, options: RenderOptions, disableSectionCache = false): string {
  const key = processorKey(options)
  const processor = getProcessor(options, key)
  if (!disableSectionCache && canUseSectionCache(options)) {
    const sections = splitMarkdownSections(md)
    if (sections) {
      const entries = sections.map((section) => getSectionEntry(section, processor, key))
      const occurrences = new Map<string, number>()
      const globalIds: string[][] = []
      for (const entry of entries) {
        if (!entry.slugVerified) {
          sectionStats.fallbacks++
          return String(processor.processSync(md))
        }
        globalIds.push(entry.headings.map((heading) => nextSlug(occurrences, heading.base)))
      }
      const parts = entries.map((entry, i) => {
        const ids = globalIds[i]
        return entry.headings.some((heading, j) => heading.id !== ids[j])
          ? rewriteHeadingIds(entry.html, ids)
          : entry.html
      })
      return parts.filter(Boolean).join('\n')
    }
    sectionStats.fallbacks++
  } else if (!disableSectionCache) {
    sectionStats.fallbacks++
  }
  return String(processor.processSync(md))
}
