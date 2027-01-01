/**
 * mdast ↔ TipTap JSON 双向转换薄层。
 * 只映射可无损往返的标准节点；Frontmatter、原始 HTML、引用定义、脚注等
 * 跨块依赖语法统一降级为 rawMarkdown 原子块原样保留。
 */
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkStringify from 'remark-stringify'
import type { JSONContent } from '@tiptap/core'
import { resolveLocalImagePath } from './markdownEngine'
import type { TocItem } from './editorAdapter'

export interface MarkdownConvertContext {
  docPath?: string | null
  workspaceRoot?: string | null
  resolveLocalImages?: boolean
}

interface MdPosition {
  start?: { offset?: number; line?: number; column?: number }
  end?: { offset?: number; line?: number; column?: number }
}

interface MdNode {
  type: string
  value?: string
  url?: string
  title?: string | null
  alt?: string | null
  lang?: string | null
  depth?: number
  ordered?: boolean | null
  start?: number | null
  checked?: boolean | null
  meta?: string | null
  spread?: boolean | null
  align?: (string | null)[] | null
  children?: MdNode[]
  position?: MdPosition
}

interface MdastParser {
  parse(doc: string): MdNode
}

interface MdastStringifier {
  stringify(tree: unknown): string
}

let mdastParser: MdastParser | null = null
let mdastStringifier: MdastStringifier | null = null

function parseMarkdown(md: string): MdNode {
  if (!mdastParser) {
    mdastParser = unified().use(remarkParse).use(remarkGfm) as unknown as MdastParser
  }
  return mdastParser.parse(md)
}

function stringifyMarkdown(tree: MdNode): string {
  if (!mdastStringifier) {
    mdastStringifier = unified().use(remarkGfm).use(remarkStringify) as unknown as MdastStringifier
  }
  return mdastStringifier.stringify(tree)
}

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])
const IMAGE_PROTOCOLS = new Set(['http:', 'https:', 'data:', 'blob:', 'file:', 'markedit:'])
const MARKEDIT_LOCAL_PREFIX = 'markedit://local-asset/'

function compactUrl(raw: string): string {
  let compact = ''
  for (const ch of raw.trim()) {
    const code = ch.codePointAt(0) ?? 0
    if (code > 0x20 && code !== 0x7f) compact += ch
  }
  return compact
}

function urlScheme(raw: string): string | null {
  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compactUrl(raw))
  return match ? `${match[1].toLowerCase()}:` : null
}

/** 链接协议白名单：允许 http/https/mailto/tel 及相对路径/锚点，拦截 javascript: 等危险协议 */
export function isSafeLinkHref(rawHref: string): boolean {
  if (typeof rawHref !== 'string') return false
  if (!compactUrl(rawHref)) return false
  const scheme = urlScheme(rawHref)
  return scheme === null || LINK_PROTOCOLS.has(scheme)
}

function isSafeImageSrc(rawSrc: string): boolean {
  if (typeof rawSrc !== 'string') return false
  const trimmed = rawSrc.trim()
  if (!trimmed || trimmed.startsWith('#')) return false
  const scheme = urlScheme(trimmed)
  if (scheme) return IMAGE_PROTOCOLS.has(scheme)
  return !trimmed.startsWith('//')
}

/** 图片显示地址：受控相对路径改写为 markedit://local-asset/，危险协议返回空串 */
export function toDisplayImageSrc(rawSrc: string, ctx?: MarkdownConvertContext): string {
  if (typeof rawSrc !== 'string') return ''
  const trimmed = rawSrc.trim()
  if (!trimmed || trimmed.startsWith('#')) return ''
  const scheme = urlScheme(trimmed)
  if (scheme) return IMAGE_PROTOCOLS.has(scheme) ? trimmed : ''
  if (trimmed.startsWith('//')) return ''
  if (ctx?.resolveLocalImages) {
    const absPath = resolveLocalImagePath(trimmed, ctx.docPath, ctx.workspaceRoot)
    if (absPath) return `${MARKEDIT_LOCAL_PREFIX}?path=${encodeURIComponent(absPath)}`
  }
  return trimmed
}

const FRONTMATTER_RE = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?=\r?\n|$)/

const RAW_KIND_BY_TYPE: Record<string, string> = {
  html: 'html',
  definition: 'definition',
  footnoteDefinition: 'footnote',
  footnoteReference: 'footnote',
  footnote: 'footnote',
  linkReference: 'reference',
  imageReference: 'reference',
  yaml: 'frontmatter',
  toml: 'frontmatter',
}

const SUPPORTED_MDAST_TYPES = new Set([
  'heading',
  'paragraph',
  'blockquote',
  'list',
  'listItem',
  'code',
  'thematicBreak',
  'table',
  'tableRow',
  'tableCell',
  'text',
  'emphasis',
  'strong',
  'delete',
  'inlineCode',
  'break',
  'link',
  'image',
])

function rawKindOf(node: MdNode): string | null {
  const direct = RAW_KIND_BY_TYPE[node.type]
  if (direct) return direct
  if (isOrderedTaskList(node)) return 'raw'
  if (!SUPPORTED_MDAST_TYPES.has(node.type)) return 'raw'
  for (const child of node.children ?? []) {
    const kind = rawKindOf(child)
    if (kind) return kind
  }
  return null
}

function sourceSlice(node: MdNode, source: string): string {
  const start = node.position?.start?.offset
  const end = node.position?.end?.offset
  if (typeof start === 'number' && typeof end === 'number' && end > start) {
    return source.slice(start, end).replace(/[ \t\r\n]+$/, '')
  }
  return typeof node.value === 'string' ? node.value.replace(/[ \t\r\n]+$/, '') : ''
}

function rawMarkdownNode(node: MdNode, source: string, kind: string): JSONContent {
  return {
    type: 'rawMarkdown',
    attrs: { content: sourceSlice(node, source), kind },
  }
}

function clampHeadingLevel(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return 1
  return Math.max(1, Math.min(6, Math.trunc(n)))
}

function normalizeAlign(value: unknown): 'left' | 'center' | 'right' | null {
  return value === 'left' || value === 'center' || value === 'right' ? value : null
}

function isTaskListItem(item: MdNode): boolean {
  return typeof item.checked === 'boolean'
}

function isOrderedTaskList(node: MdNode): boolean {
  return node.type === 'list' && node.ordered === true && (node.children ?? []).some(isTaskListItem)
}

function isMixedTaskList(node: MdNode): boolean {
  if (node.type !== 'list' || node.ordered === true) return false
  const items = node.children ?? []
  const taskCount = items.filter(isTaskListItem).length
  return taskCount > 0 && taskCount < items.length
}

function isTocParagraph(children: MdNode[]): boolean {
  return (
    children.length === 1 &&
    children[0].type === 'text' &&
    typeof children[0].value === 'string' &&
    children[0].value.trim() === '[TOC]'
  )
}

function withContent(node: JSONContent, content: JSONContent[]): JSONContent {
  if (content.length > 0) node.content = content
  return node
}

interface InlineMark {
  type: string
  attrs?: Record<string, unknown>
}

function convertInline(
  nodes: MdNode[] | undefined,
  ctx: MarkdownConvertContext,
  inherited: InlineMark[] = [],
): JSONContent[] {
  const out: JSONContent[] = []
  for (const node of nodes ?? []) {
    switch (node.type) {
      case 'text':
        if (typeof node.value === 'string' && node.value.length > 0) {
          out.push(
            inherited.length > 0
              ? {
                  type: 'text',
                  text: node.value,
                  marks: inherited.map((m) => (m.attrs ? { ...m, attrs: { ...m.attrs } } : { ...m })),
                }
              : { type: 'text', text: node.value },
          )
        }
        break
      case 'strong':
        out.push(...convertInline(node.children, ctx, [...inherited, { type: 'bold' }]))
        break
      case 'emphasis':
        out.push(...convertInline(node.children, ctx, [...inherited, { type: 'italic' }]))
        break
      case 'delete':
        out.push(...convertInline(node.children, ctx, [...inherited, { type: 'strike' }]))
        break
      case 'inlineCode':
        if (typeof node.value === 'string' && node.value.length > 0) {
          out.push({ type: 'text', text: node.value, marks: [...inherited, { type: 'code' }] })
        }
        break
      case 'break':
        out.push({ type: 'hardBreak' })
        break
      case 'link': {
        const href = typeof node.url === 'string' ? node.url : ''
        if (isSafeLinkHref(href)) {
          const marks: InlineMark[] = [
            ...inherited,
            { type: 'link', attrs: { href, title: node.title ?? null } },
          ]
          out.push(...convertInline(node.children, ctx, marks))
        } else {
          // 危险链接剥离链接标记，仅保留可见文本
          out.push(...convertInline(node.children, ctx, inherited))
        }
        break
      }
      case 'image': {
        const rawSrc = typeof node.url === 'string' ? node.url : ''
        const src = toDisplayImageSrc(rawSrc, ctx)
        if (!src) {
          if (typeof node.alt === 'string' && node.alt.length > 0) {
            out.push(
              inherited.length > 0
                ? { type: 'text', text: node.alt, marks: inherited }
                : { type: 'text', text: node.alt },
            )
          }
          break
        }
        out.push({
          type: 'image',
          attrs: { src, rawSrc, alt: node.alt ?? '', title: node.title ?? null },
          ...(inherited.length > 0 ? { marks: inherited } : {}),
        })
        break
      }
      default:
        if (typeof node.value === 'string' && node.value.length > 0) {
          out.push({ type: 'text', text: node.value })
        }
    }
  }
  return out
}

function convertListItem(item: MdNode, ctx: MarkdownConvertContext, forceTask: boolean): JSONContent {
  const children = convertBlocks(item.children ?? [], ctx)
  if (children.length === 0) {
    children.push({ type: 'paragraph' })
  } else if (children[0].type !== 'paragraph') {
    // ProseMirror listItem/taskItem 首块必须是 paragraph
    children.unshift({ type: 'paragraph' })
  }
  if (forceTask || typeof item.checked === 'boolean') {
    return { type: 'taskItem', attrs: { checked: item.checked === true }, content: children }
  }
  return { type: 'listItem', content: children }
}

function convertBlocks(nodes: MdNode[], ctx: MarkdownConvertContext): JSONContent[] {
  const out: JSONContent[] = []
  for (const node of nodes) {
    const converted = convertBlock(node, ctx)
    if (Array.isArray(converted)) out.push(...converted)
    else if (converted) out.push(converted)
  }
  return out
}

function convertListBlocks(node: MdNode, ctx: MarkdownConvertContext): JSONContent[] {
  const items = node.children ?? []
  const ordered = node.ordered === true
  if (ordered) {
    const start = typeof node.start === 'number' && Number.isFinite(node.start) ? node.start : 1
    return [
      {
        type: 'orderedList',
        attrs: { start },
        content: items.map((item) => convertListItem(item, ctx, false)),
      },
    ]
  }

  const hasTask = items.some(isTaskListItem)
  if (!hasTask) {
    return [{ type: 'bulletList', content: items.map((item) => convertListItem(item, ctx, false)) }]
  }
  if (items.every(isTaskListItem)) {
    return [{ type: 'taskList', content: items.map((item) => convertListItem(item, ctx, true)) }]
  }

  const lists: JSONContent[] = []
  let currentIsTask: boolean | null = null
  let currentItems: MdNode[] = []
  const flush = () => {
    if (currentItems.length === 0) return
    const isTask = currentIsTask === true
    lists.push({
      type: isTask ? 'taskList' : 'bulletList',
      content: currentItems.map((item) => convertListItem(item, ctx, isTask)),
    })
    currentItems = []
  }
  for (const item of items) {
    const itemIsTask = isTaskListItem(item)
    if (currentIsTask === null) currentIsTask = itemIsTask
    else if (itemIsTask !== currentIsTask) {
      flush()
      currentIsTask = itemIsTask
    }
    currentItems.push(item)
  }
  flush()
  return lists
}

function convertBlock(node: MdNode, ctx: MarkdownConvertContext): JSONContent | JSONContent[] | null {
  switch (node.type) {
    case 'heading':
      return withContent(
        { type: 'heading', attrs: { level: clampHeadingLevel(node.depth) } },
        convertInline(node.children, ctx),
      )
    case 'paragraph': {
      const children = node.children ?? []
      if (isTocParagraph(children)) return { type: 'tocBlock' }
      return withContent({ type: 'paragraph' }, convertInline(children, ctx))
    }
    case 'blockquote': {
      const children = convertBlocks(node.children ?? [], ctx)
      return { type: 'blockquote', content: children.length > 0 ? children : [{ type: 'paragraph' }] }
    }
    case 'list': {
      return convertListBlocks(node, ctx)
    }
    case 'code': {
      const language = typeof node.lang === 'string' && node.lang.length > 0 ? node.lang : null
      const meta = node.meta ?? null
      const value = typeof node.value === 'string' ? node.value : ''
      return {
        type: 'codeBlock',
        attrs: { language, meta },
        ...(value.length > 0 ? { content: [{ type: 'text', text: value }] } : {}),
      }
    }
    case 'thematicBreak':
      return { type: 'horizontalRule' }
    case 'table': {
      const rows = (node.children ?? []).filter((child) => child.type === 'tableRow')
      const align = Array.isArray(node.align) ? node.align : []
      return {
        type: 'table',
        content: rows.map((row, rowIndex) => {
          const cells = (row.children ?? []).filter((child) => child.type === 'tableCell')
          return {
            type: 'tableRow',
            content: cells.map((cell, colIndex) => {
              const inline = convertInline(cell.children, ctx)
              return {
                type: rowIndex === 0 ? 'tableHeader' : 'tableCell',
                attrs: {
                  colspan: 1,
                  rowspan: 1,
                  colwidth: null,
                  align: normalizeAlign(align[colIndex]),
                },
                content: [withContent({ type: 'paragraph' }, inline)],
              }
            }),
          }
        }),
      }
    }
    default:
      return null
  }
}

/** Markdown → TipTap JSON 文档（无法无损映射的块自动降级为 rawMarkdown） */
export function markdownToTiptapDoc(md: string, ctx: MarkdownConvertContext = {}): JSONContent {
  const source = typeof md === 'string' ? md : ''
  const content: JSONContent[] = []
  const frontmatter = FRONTMATTER_RE.exec(source)
  let frontmatterEnd = 0
  if (frontmatter) {
    content.push({
      type: 'rawMarkdown',
      attrs: { content: frontmatter[0], kind: 'frontmatter' },
    })
    frontmatterEnd = frontmatter[0].length
  }
  const tree = parseMarkdown(source)
  for (const node of tree.children ?? []) {
    const start = node.position?.start?.offset ?? 0
    if (frontmatterEnd > 0 && start < frontmatterEnd) continue
    const rawKind = rawKindOf(node)
    if (rawKind) {
      content.push(rawMarkdownNode(node, source, rawKind))
      continue
    }
    const converted = convertBlock(node, ctx)
    if (Array.isArray(converted)) content.push(...converted)
    else content.push(converted ?? rawMarkdownNode(node, source, 'raw'))
  }
  if (content.length === 0) content.push({ type: 'paragraph' })
  return { type: 'doc', content }
}

function listRunCount(items: MdNode[]): number {
  let count = 0
  let previousIsTask: boolean | null = null
  for (const item of items) {
    const isTask = isTaskListItem(item)
    if (previousIsTask === null || isTask !== previousIsTask) {
      count += 1
      previousIsTask = isTask
    }
  }
  return count
}

function convertedBlockCount(node: MdNode): number {
  return isMixedTaskList(node) ? Math.max(1, listRunCount(node.children ?? [])) : 1
}

function listRunIndexForLine(node: MdNode, line: number): number {
  let runIndex = 0
  let previousIsTask: boolean | null = null
  let resolved = 0
  for (const item of node.children ?? []) {
    const isTask = isTaskListItem(item)
    if (previousIsTask !== null && isTask !== previousIsTask) runIndex += 1
    previousIsTask = isTask
    const start = item.position?.start?.line
    const end = item.position?.end?.line
    if (typeof start === 'number' && start <= line) resolved = runIndex
    if (typeof start === 'number' && typeof end === 'number' && start <= line && line <= end) {
      return runIndex
    }
  }
  return resolved
}

function countOccurrencesInLines(
  lines: string[],
  fromLine1: number,
  toLine1Exclusive: number,
  query: string,
): number {
  const lower = query.trim().toLowerCase()
  if (!lower) return 0
  let count = 0
  const startIdx = Math.max(0, fromLine1 - 1)
  const endIdx = Math.min(lines.length, Math.max(startIdx, toLine1Exclusive - 1))
  for (let i = startIdx; i < endIdx; i++) {
    const lineLower = lines[i].toLowerCase()
    let pos = 0
    while (pos <= lineLower.length - lower.length) {
      const hit = lineLower.indexOf(lower, pos)
      if (hit === -1) break
      count++
      pos = hit + Math.max(1, lower.length)
    }
  }
  return count
}

function listRunStartLine(listNode: MdNode, runIndex: number): number | null {
  let run = -1
  let prevTask: boolean | null = null
  for (const item of listNode.children ?? []) {
    const isTask = typeof item.checked === 'boolean'
    if (prevTask === null || isTask !== prevTask) {
      run++
      prevTask = isTask
      if (run === runIndex) return item.position?.start?.line ?? null
    }
  }
  return null
}

/**
 * 将源码行号映射到所见即所得文档的顶层 block 索引、目标行去除首尾空白后的片段，
 * 以及 `query` 在该块内容中位于目标行之前的出现次数（0-based）。
 * 支持 Frontmatter 作为首个 rawMarkdown 块，以及无序混合任务列表拆分为多个块后的索引偏移。
 */
export function findBlockIndexForSourceLine(
  md: string,
  line: number,
  query?: string,
): { blockIndex: number; snippet: string; occurrenceInBlock: number } | null {
  if (typeof md !== 'string' || !Number.isFinite(line)) return null
  const targetLine = Math.trunc(line)
  if (targetLine < 1) return null
  const lines = md.split(/\r?\n/)
  if (targetLine > lines.length) return null
  const snippet = (lines[targetLine - 1] ?? '').trim()

  const frontmatter = FRONTMATTER_RE.exec(md)
  let blockIndex = 0
  let frontmatterEnd = 0
  if (frontmatter) {
    const frontmatterLines = frontmatter[0].split(/\r?\n/).length
    if (targetLine <= frontmatterLines) {
      return {
        blockIndex: 0,
        snippet,
        occurrenceInBlock: query ? countOccurrencesInLines(lines, 1, targetLine, query) : 0,
      }
    }
    blockIndex = 1
    frontmatterEnd = frontmatter[0].length
  }

  const tree = parseMarkdown(md)
  for (const node of tree.children ?? []) {
    const startOffset = node.position?.start?.offset ?? 0
    if (frontmatterEnd > 0 && startOffset < frontmatterEnd) continue
    const startLine = node.position?.start?.line
    const endLine = node.position?.end?.line
    if (typeof startLine !== 'number' || typeof endLine !== 'number') {
      blockIndex += convertedBlockCount(node)
      continue
    }
    if (targetLine >= startLine && targetLine <= endLine) {
      const mixed = isMixedTaskList(node)
      const relative = mixed ? listRunIndexForLine(node, targetLine) : 0
      let contentStartLine = startLine
      if (mixed) {
        contentStartLine = listRunStartLine(node, relative) ?? startLine
      } else if (node.type === 'code' && /^\s*(?:`{3,}|~{3,})/.test(lines[startLine - 1] ?? '')) {
        // 围栏代码块首行是 ```lang 元信息，不在 ProseMirror 代码文本节点内
        contentStartLine = startLine + 1
      }
      return {
        blockIndex: blockIndex + relative,
        snippet,
        occurrenceInBlock: query ? countOccurrencesInLines(lines, contentStartLine, targetLine, query) : 0,
      }
    }
    blockIndex += convertedBlockCount(node)
  }
  return null
}

function decodeLocalAssetPath(src: string): string | null {
  if (!src.startsWith(MARKEDIT_LOCAL_PREFIX)) return null
  try {
    const url = new URL(src)
    return url.searchParams.get('path') || null
  } catch {
    const match = /[?&]path=([^&]+)/.exec(src)
    if (!match) return null
    try {
      return decodeURIComponent(match[1])
    } catch {
      return null
    }
  }
}

function resolveWritebackImageSrc(attrs: Record<string, unknown> | undefined): string {
  const rawSrc = typeof attrs?.rawSrc === 'string' ? attrs.rawSrc.trim() : ''
  const src = typeof attrs?.src === 'string' ? attrs.src.trim() : ''
  const candidate = rawSrc || src
  if (!candidate) return ''
  if (candidate.startsWith(MARKEDIT_LOCAL_PREFIX)) {
    // 绝不把受控显示协议写回磁盘：尽量反解为原始路径
    const decoded = decodeLocalAssetPath(candidate)
    return decoded && !decoded.startsWith(MARKEDIT_LOCAL_PREFIX) ? decoded : ''
  }
  return isSafeImageSrc(candidate) ? candidate : ''
}

function textContent(nodes: JSONContent[] | undefined): string {
  let text = ''
  for (const node of nodes ?? []) {
    if (node.type === 'text' && typeof node.text === 'string') text += node.text
    else if (node.content) text += textContent(node.content)
  }
  return text
}

function inlineToMdast(nodes: JSONContent[] | undefined): MdNode[] {
  const out: MdNode[] = []
  for (const node of nodes ?? []) {
    if (node.type === 'text') {
      const value = typeof node.text === 'string' ? node.text : ''
      if (!value) continue
      const marks = Array.isArray(node.marks) ? node.marks : []
      const hasCode = marks.some((mark) => mark.type === 'code')
      let current: MdNode = hasCode ? { type: 'inlineCode', value } : { type: 'text', value }
      for (const mark of marks) {
        if (mark.type === 'bold') current = { type: 'strong', children: [current] }
        else if (mark.type === 'italic') current = { type: 'emphasis', children: [current] }
        else if (mark.type === 'strike') current = { type: 'delete', children: [current] }
        else if (mark.type === 'link') {
          const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : ''
          if (isSafeLinkHref(href)) {
            const title = typeof mark.attrs?.title === 'string' ? mark.attrs.title : null
            current = { type: 'link', url: href, title, children: [current] }
          }
        }
      }
      out.push(current)
    } else if (node.type === 'hardBreak') {
      out.push({ type: 'break' })
    } else if (node.type === 'image') {
      const url = resolveWritebackImageSrc(node.attrs as Record<string, unknown> | undefined)
      if (!url) continue
      const attrs = node.attrs as Record<string, unknown> | undefined
      const image: MdNode = {
        type: 'image',
        url,
        alt: typeof attrs?.alt === 'string' ? attrs.alt : '',
        title: typeof attrs?.title === 'string' ? attrs.title : null,
      }
      const marks = Array.isArray(node.marks) ? node.marks : []
      const linkMark = marks.find((mark) => mark.type === 'link')
      const href = typeof linkMark?.attrs?.href === 'string' ? linkMark.attrs.href : ''
      if (linkMark && isSafeLinkHref(href)) {
        const title = typeof linkMark.attrs?.title === 'string' ? linkMark.attrs.title : null
        out.push({ type: 'link', url: href, title, children: [image] })
      } else {
        out.push(image)
      }
    }
  }
  return out
}

function tableToMdast(node: JSONContent): MdNode {
  const rows = (node.content ?? []).filter((row) => row.type === 'tableRow')
  const columnCount = rows.reduce((max, row) => {
    const count = (row.content ?? []).filter(
      (cell) => cell.type === 'tableCell' || cell.type === 'tableHeader',
    ).length
    return Math.max(max, count)
  }, 0)
  const align: (string | null)[] = Array.from({ length: columnCount }, () => null)
  for (const row of rows) {
    const cells = (row.content ?? []).filter(
      (cell) => cell.type === 'tableCell' || cell.type === 'tableHeader',
    )
    cells.forEach((cell, colIndex) => {
      if (colIndex >= columnCount) return
      if (align[colIndex] === null) {
        align[colIndex] = normalizeAlign((cell.attrs as Record<string, unknown> | undefined)?.align)
      }
    })
  }
  const mdRows: MdNode[] = rows.map((row) => {
    const cells = (row.content ?? []).filter(
      (cell) => cell.type === 'tableCell' || cell.type === 'tableHeader',
    )
    return {
      type: 'tableRow',
      children: cells.map((cell) => {
        const inline: MdNode[] = []
        for (const block of cell.content ?? []) {
          if (block.type !== 'paragraph') continue
          if (inline.length > 0) inline.push({ type: 'break' })
          inline.push(...inlineToMdast(block.content))
        }
        return { type: 'tableCell', children: inline }
      }),
    }
  })
  return { type: 'table', align, children: mdRows }
}

function blockToMdast(node: JSONContent): MdNode[] | null {
  switch (node.type) {
    case 'heading':
      return [
        {
          type: 'heading',
          depth: clampHeadingLevel(node.attrs?.level),
          children: inlineToMdast(node.content),
        },
      ]
    case 'paragraph':
      return [{ type: 'paragraph', children: inlineToMdast(node.content) }]
    case 'blockquote': {
      const children = blocksToMdast(node.content)
      return [
        {
          type: 'blockquote',
          children: children.length > 0 ? children : [{ type: 'paragraph', children: [] }],
        },
      ]
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList': {
      const ordered = node.type === 'orderedList'
      const isTaskList = node.type === 'taskList'
      const items: MdNode[] = (node.content ?? [])
        .filter((item) => item.type === 'listItem' || item.type === 'taskItem')
        .map((item) => {
          const children = blocksToMdast(item.content)
          const itemChildren = children.length > 0 ? children : [{ type: 'paragraph', children: [] }]
          const mdItem: MdNode = {
            type: 'listItem',
            spread: itemChildren.length > 1,
            children: itemChildren,
          }
          if (isTaskList || item.type === 'taskItem') {
            mdItem.checked = Boolean((item.attrs as Record<string, unknown> | undefined)?.checked)
          } else {
            mdItem.checked = null
          }
          return mdItem
        })
      const listNode: MdNode = {
        type: 'list',
        ordered,
        spread: items.some((item) => item.spread === true),
        children: items,
      }
      if (ordered) {
        const start = Number((node.attrs as Record<string, unknown> | undefined)?.start)
        listNode.start = Number.isFinite(start) && start > 0 ? Math.trunc(start) : 1
      } else {
        listNode.start = null
      }
      return [listNode]
    }
    case 'codeBlock': {
      const language =
        typeof node.attrs?.language === 'string' && node.attrs.language
          ? node.attrs.language
          : null
      const meta = typeof node.attrs?.meta === 'string' ? node.attrs.meta : null
      return [{ type: 'code', lang: language, meta, value: textContent(node.content) }]
    }
    case 'horizontalRule':
      return [{ type: 'thematicBreak' }]
    case 'table':
      return [tableToMdast(node)]
    case 'tocBlock':
      return [{ type: 'html', value: '[TOC]' }]
    case 'rawMarkdown': {
      const content = typeof node.attrs?.content === 'string' ? node.attrs.content : ''
      return content ? [{ type: 'html', value: content }] : []
    }
    default:
      return null
  }
}

function blocksToMdast(nodes: JSONContent[] | undefined): MdNode[] {
  const out: MdNode[] = []
  for (const node of nodes ?? []) {
    const converted = blockToMdast(node)
    if (converted) out.push(...converted)
  }
  return out
}

/** TipTap JSON 文档 → Markdown 文本 */
export function tiptapDocToMarkdown(doc: JSONContent): string {
  const children = blocksToMdast(doc?.content)
  if (children.length === 0) return ''
  const output = stringifyMarkdown({ type: 'root', children })
  return output.replace(/\n+$/, '\n')
}

function tiptapPlainText(nodes: JSONContent[] | undefined): string {
  let text = ''
  for (const node of nodes ?? []) {
    if (node.type === 'text' && typeof node.text === 'string') text += node.text
    else if (node.type === 'image' || node.type === 'hardBreak') continue
    else if (node.content) text += tiptapPlainText(node.content)
  }
  return text
}

/** 与 markdownEngine/github-slugger 一致的基线 slug */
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

/** 从 TipTap 文档提取实时大纲（支持嵌套标题，重名标题做全局 slug 去重） */
export function extractTocFromTiptapDoc(doc: JSONContent): TocItem[] {
  const items: TocItem[] = []
  const occurrences = new Map<string, number>()
  const visit = (node: JSONContent): void => {
    if (node.type === 'heading') {
      const level = clampHeadingLevel(node.attrs?.level)
      const text = tiptapPlainText(node.content)
      const id = nextSlug(occurrences, slugHeadingText(text))
      items.push({ id, text, level })
      return
    }
    for (const child of node.content ?? []) visit(child)
  }
  for (const child of doc?.content ?? []) visit(child)
  return items
}
