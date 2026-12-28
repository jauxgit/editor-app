import { unified, type Plugin } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeSlug from 'rehype-slug'
import rehypeHighlight from 'rehype-highlight'
import rehypeStringify from 'rehype-stringify'
import { rehypeMarkExplicitLanguage, rehypeCodeLabels } from './rehype-code-labels'

// ===== URL 协议白名单 =====
// remark-rehype 会把 [x](javascript:...) 原样转成 <a href="javascript:...">，
// 预览又用 dangerouslySetInnerHTML 直出，点击即执行脚本。
// 原始 HTML 已由 allowDangerousHtml:false 转义，这里只处理链接/图片地址协议。
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])
const IMAGE_PROTOCOLS = new Set(['http:', 'https:', 'data:', 'blob:', 'file:', 'markedit:'])

function isAllowedUrl(raw: string, allowed: Set<string>): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  // 浏览器解析 URL 时会忽略控制字符/空白，这里按同样规则归一化后再判断协议
  let compact = ''
  for (const ch of trimmed) {
    const code = ch.codePointAt(0) ?? 0
    if (code > 0x20 && code !== 0x7f) compact += ch
  }
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compact)
  if (!scheme) return true // 相对路径 / 锚点 / 查询串
  return allowed.has(`${scheme[1].toLowerCase()}:`)
}

interface HastNode {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

function sanitizeUrlAttributes(node: HastNode): void {
  if (node.type === 'element' && node.properties) {
    if (node.tagName === 'a') {
      const href = node.properties.href
      if (typeof href === 'string' && !isAllowedUrl(href, LINK_PROTOCOLS)) {
        delete node.properties.href
      }
    } else if (node.tagName === 'img') {
      const src = node.properties.src
      if (typeof src === 'string' && !isAllowedUrl(src, IMAGE_PROTOCOLS)) {
        delete node.properties.src
      }
    }
  }
  for (const child of node.children ?? []) sanitizeUrlAttributes(child)
}

function rehypeSafeUrls() {
  return (tree: HastNode) => sanitizeUrlAttributes(tree)
}

interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
}

/**
 * 段落（非 code/inlineCode）内的单换行 → mdast `break` 节点（渲染为 `<br>`）。
 * 不再用全局正则预处理，避免给围栏/缩进代码块追加尾随空格。
 */
export function remarkSoftBreaks() {
  const transform = (node: MdNode, insideParagraph: boolean): void => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'code' || node.type === 'inlineCode') return
    const inParagraph = insideParagraph || node.type === 'paragraph'
    if (!Array.isArray(node.children)) return
    const nextChildren: MdNode[] = []
    for (const child of node.children) {
      if (
        inParagraph &&
        child?.type === 'text' &&
        typeof child.value === 'string' &&
        child.value.includes('\n')
      ) {
        const parts = child.value.split('\n')
        parts.forEach((part, index) => {
          if (index > 0) nextChildren.push({ type: 'break' })
          if (part.length > 0) nextChildren.push({ ...child, value: part })
        })
        continue
      }
      transform(child, inParagraph)
      nextChildren.push(child)
    }
    node.children = nextChildren
  }
  return (tree: MdNode) => transform(tree, false)
}

export interface LocalImageRewriteOptions {
  docPath?: string | null
  workspaceRoot?: string | null
  enabled?: boolean
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function dirnameCompat(p: string): string {
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  if (idx < 0) return ''
  if (idx === 0) return p.slice(0, 1)
  if (idx === 2 && /^[a-zA-Z]:/.test(p)) return p.slice(0, 3)
  return p.slice(0, idx)
}

function joinAndNormalizeLocalPath(base: string, relative: string): string {
  const combined = `${base.replace(/[\\/]+$/, '')}/${relative}`
  const isWin = /^[a-zA-Z]:/.test(base) || base.includes('\\')
  const sepChar = isWin ? '\\' : '/'
  const driveMatch = /^([a-zA-Z]:)[/\\]/.exec(combined)
  const drive = driveMatch ? driveMatch[1] : ''
  const rest = drive ? combined.slice(drive.length + 1) : combined
  const absolute = !drive && combined.startsWith('/')
  const stack: string[] = []
  for (const seg of rest.split(/[/\\]/)) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      stack.pop()
      continue
    }
    stack.push(seg)
  }
  if (drive) return `${drive}${sepChar}${stack.join(sepChar)}`
  return `${absolute ? sepChar : ''}${stack.join(sepChar)}`
}

/**
 * 将相对图片路径解析为绝对路径（基于文档目录优先，退到工作区根）。
 * 仅处理相对路径；http(s)/data/blob/markedit/file 等协议与锚点原样保留。
 */
export function resolveLocalImagePath(
  src: string,
  docPath?: string | null,
  workspaceRoot?: string | null,
): string | null {
  if (typeof src !== 'string') return null
  let raw = src.trim()
  if (!raw) return null
  if (raw.startsWith('#')) return null
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) return null
  if (raw.startsWith('//')) return null
  const queryIdx = raw.search(/[?#]/)
  if (queryIdx >= 0) raw = raw.slice(0, queryIdx)
  if (!raw) return null
  const decoded = safeDecodeURIComponent(raw)
  if (!decoded) return null
  if (decoded.startsWith('/') || decoded.startsWith('\\')) return null
  if (/^[a-zA-Z]:/.test(decoded)) return null
  const base = docPath ? dirnameCompat(docPath) || workspaceRoot || '' : workspaceRoot || ''
  if (!base) return null
  return joinAndNormalizeLocalPath(base, decoded)
}

function normalizeFsPath(p: string): string {
  let s = p.trim()
  if (s.startsWith('\\\\?\\UNC\\')) s = '\\\\' + s.slice('\\\\?\\UNC\\'.length)
  else if (s.startsWith('\\\\?\\')) s = s.slice('\\\\?\\'.length)
  s = s.replace(/\\/g, '/')
  if (s.startsWith('//')) s = '//' + s.slice(2).replace(/\/+/g, '/')
  else s = s.replace(/\/+/g, '/')
  if (s.length > 3) s = s.replace(/\/+$/, '')
  return s
}

/**
 * 将工作区相对的图片路径（如 `assets/images/x.png`）转换为相对于当前文档所在
 * 目录的 POSIX 相对路径。子目录文档（如 `docs/note.md`）会得到 `../assets/...`；
 * 根目录文档、untitled 文档或不在工作区内的文档原样返回。
 */
export function toDocRelativeImagePath(
  workspaceRelative: string,
  docPath?: string | null,
  workspaceRoot?: string | null,
): string {
  const rel = workspaceRelative.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!rel || !docPath || !workspaceRoot) return rel
  const root = normalizeFsPath(workspaceRoot)
  const doc = normalizeFsPath(docPath)
  if (!root || !doc) return rel
  const rootPrefix = root.endsWith('/') ? root : `${root}/`
  if (!doc.toLowerCase().startsWith(rootPrefix.toLowerCase())) return rel
  const docRel = doc.slice(rootPrefix.length)
  if (!docRel) return rel
  const docDir = dirnameCompat(docRel)
  const fromSegs = docDir ? docDir.split('/').filter(Boolean) : []
  const toSegs = rel.split('/').filter((seg) => seg && seg !== '.')
  let common = 0
  while (
    common < fromSegs.length &&
    common < toSegs.length &&
    fromSegs[common].toLowerCase() === toSegs[common].toLowerCase()
  ) {
    common++
  }
  const parts = [
    ...Array.from({ length: fromSegs.length - common }, () => '..'),
    ...toSegs.slice(common),
  ]
  return parts.join('/')
}

function rewriteLocalImagesInTree(
  node: HastNode,
  options: { docPath?: string | null; workspaceRoot?: string | null },
): void {
  if (node.type === 'element' && node.tagName === 'img' && node.properties) {
    const src = node.properties.src
    if (typeof src === 'string') {
      const absPath = resolveLocalImagePath(src, options.docPath, options.workspaceRoot)
      if (absPath) {
        node.properties.src = `markedit://local-asset/?path=${encodeURIComponent(absPath)}`
      }
    }
  }
  for (const child of node.children ?? []) rewriteLocalImagesInTree(child, options)
}

/** 将相对 `<img src>` 改写为受控的 `markedit://local-asset/?path=...` */
export function rehypeLocalImages(options: LocalImageRewriteOptions = {}) {
  return (tree: HastNode) => {
    if (!options.enabled) return
    rewriteLocalImagesInTree(tree, options)
  }
}

const defaultProcessor = (unified() as any)
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkSoftBreaks)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeSlug)
  .use(rehypeMarkExplicitLanguage)
  .use(rehypeHighlight)
  .use(rehypeCodeLabels)
  .use(rehypeSafeUrls)
  .use(rehypeStringify, { allowDangerousHtml: false })

/** Markdown → HTML（remark/rehype 管线，processSync） */
export function renderMarkdown(md: string): string {
  const result = defaultProcessor.processSync(md)
  return String(result)
}

/** Markdown → HTML（接收动态插件） */
export function renderMarkdownWithPlugins(
  md: string,
  options: {
    remarkPlugins?: [Plugin, unknown?][]
    rehypePlugins?: [Plugin, unknown?][]
  }
): string {
  let processor: any = (unified() as any).use(remarkParse as any)

  for (const [plugin, opts] of options.remarkPlugins ?? []) {
    processor = processor.use(plugin as any, opts as any)
  }

  processor = processor.use(remarkSoftBreaks)
  processor = processor.use(remarkRehype as any, { allowDangerousHtml: false })

  for (const [plugin, opts] of options.rehypePlugins ?? []) {
    processor = processor.use(plugin as any, opts as any)
  }

  processor = processor.use(rehypeSafeUrls)
  processor = processor.use(rehypeStringify as any, { allowDangerousHtml: false })
  const result = processor.processSync(md)
  return String(result)
}

/** 提取文档中所有图片引用 ![](path) */
export function extractImageRefs(md: string): string[] {
  const refs: string[] = []
  const re = /!\[[^\]]*\]\(([^)]+)\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(md)) !== null) {
    refs.push(m[1])
  }
  return refs
}
