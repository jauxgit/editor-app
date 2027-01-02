import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import {
  AlignmentType,
  BorderStyle,
  convertInchesToTwip,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IParagraphOptions,
  type ParagraphChild,
} from 'docx'
import { resolveLocalImagePath } from '../markdownEngine'
import { isSafeLinkHref } from '../urlSafety'
import type { LocalImageReader } from './types'

interface MdastNode {
  type: string
  depth?: number
  value?: string
  url?: string
  alt?: string | null
  title?: string | null
  lang?: string | null
  ordered?: boolean
  start?: number | null
  checked?: boolean | null
  align?: Array<'left' | 'right' | 'center' | null>
  children?: MdastNode[]
}

export interface DocxBuildOptions {
  title?: string
  docPath?: string | null
  workspaceRoot?: string | null
  readLocalImage?: LocalImageReader
}

type DocxImageType = 'png' | 'jpg' | 'gif' | 'bmp'

interface DecodedImage {
  data: Uint8Array
  type: DocxImageType
  width: number
  height: number
}

interface InlineStyle {
  bold?: boolean
  italics?: boolean
  strike?: boolean
  color?: string
  underline?: boolean
}

const HEADING_LEVELS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
] as const

const MAX_DOCX_IMAGE_WIDTH = 560
const MAX_DOCX_IMAGE_HEIGHT = 720
const MAX_TOTAL_DOCX_IMAGE_BYTES = 32 * 1024 * 1024

function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64')
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function mapMimeToDocxImageType(mime: string): DocxImageType | null {
  const lower = mime.toLowerCase()
  if (lower === 'image/png') return 'png'
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'jpg'
  if (lower === 'image/gif') return 'gif'
  if (lower === 'image/bmp') return 'bmp'
  return null
}

/** 从 PNG / JPEG / GIF / BMP 头部解析原始像素宽高（失败时返回保守默认值） */
function probeImageDimensions(bytes: Uint8Array, type: DocxImageType): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  try {
    if (type === 'png' && bytes.length >= 24) {
      return { width: view.getUint32(16, false), height: view.getUint32(20, false) }
    }
    if (type === 'gif' && bytes.length >= 10) {
      return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
    }
    if (type === 'bmp' && bytes.length >= 26) {
      return { width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) }
    }
    if (type === 'jpg' && bytes.length >= 4) {
      let offset = 2
      while (offset + 8 < bytes.length) {
        if (bytes[offset] !== 0xff) break
        const marker = bytes[offset + 1]
        offset += 2
        if (marker === 0xd8 || marker === 0xd9) continue
        if (offset + 2 > bytes.length) break
        const len = view.getUint16(offset, false)
        if (
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf)
        ) {
          if (offset + 7 <= bytes.length) {
            return {
              height: view.getUint16(offset + 3, false),
              width: view.getUint16(offset + 5, false),
            }
          }
        }
        if (len < 2) break
        offset += len
      }
    }
  } catch {
    /* ignore malformed header */
  }
  return { width: 480, height: 300 }
}

function fitImageDimensions(width: number, height: number): { width: number; height: number } {
  const safeW = width > 0 ? width : 480
  const safeH = height > 0 ? height : 300
  const scale = Math.min(1, MAX_DOCX_IMAGE_WIDTH / safeW, MAX_DOCX_IMAGE_HEIGHT / safeH)
  return {
    width: Math.max(24, Math.round(safeW * scale)),
    height: Math.max(24, Math.round(safeH * scale)),
  }
}

function parseDataUrlImage(rawUrl: string): DecodedImage | null {
  const m = /^data:(image\/[a-z0-9+.-]+);base64,([a-z0-9+/=\s]+)$/i.exec(rawUrl.trim())
  if (!m) return null
  const type = mapMimeToDocxImageType(m[1])
  if (!type) return null
  try {
    const data = decodeBase64ToBytes(m[2].replace(/\s+/g, ''))
    if (data.byteLength === 0) return null
    const dims = fitImageDimensions(...Object.values(probeImageDimensions(data, type)) as [number, number])
    return { data, type, width: dims.width, height: dims.height }
  } catch {
    return null
  }
}

async function resolveDocxImage(
  rawUrl: string,
  options: DocxBuildOptions,
  cache: Map<string, DecodedImage | null>,
  budget: { used: number },
): Promise<DecodedImage | null> {
  const trimmed = (rawUrl || '').trim()
  if (!trimmed) return null

  if (trimmed.startsWith('data:')) {
    const cached = cache.get(trimmed)
    if (cached !== undefined) return cached
    const decoded = parseDataUrlImage(trimmed)
    if (decoded && budget.used + decoded.data.byteLength <= MAX_TOTAL_DOCX_IMAGE_BYTES) {
      budget.used += decoded.data.byteLength
      cache.set(trimmed, decoded)
      return decoded
    }
    cache.set(trimmed, null)
    return null
  }

  if (!options.readLocalImage) return null
  const absPath = resolveLocalImagePath(trimmed, options.docPath, options.workspaceRoot)
  if (!absPath) return null

  const cached = cache.get(absPath)
  if (cached !== undefined) return cached

  try {
    const res = await options.readLocalImage(absPath)
    if (!res.ok || !res.dataUrl) {
      cache.set(absPath, null)
      return null
    }
    const decoded = parseDataUrlImage(res.dataUrl)
    if (decoded && budget.used + decoded.data.byteLength <= MAX_TOTAL_DOCX_IMAGE_BYTES) {
      budget.used += decoded.data.byteLength
      cache.set(absPath, decoded)
      return decoded
    }
  } catch {
    /* ignore */
  }
  cache.set(absPath, null)
  return null
}

async function buildInlineChildren(
  nodes: MdastNode[] | undefined,
  style: InlineStyle,
  options: DocxBuildOptions,
  imageCache: Map<string, DecodedImage | null>,
  imageBudget: { used: number },
): Promise<ParagraphChild[]> {
  if (!nodes || nodes.length === 0) return []
  const runs: ParagraphChild[] = []

  for (const node of nodes) {
    switch (node.type) {
      case 'text': {
        const parts = (node.value ?? '').split('\n')
        parts.forEach((part, idx) => {
          if (idx > 0) runs.push(new TextRun({ break: 1 }))
          if (part) {
            runs.push(
              new TextRun({
                text: part,
                bold: style.bold,
                italics: style.italics,
                strike: style.strike,
                color: style.color,
                underline: style.underline ? {} : undefined,
              }),
            )
          }
        })
        break
      }
      case 'break':
        runs.push(new TextRun({ break: 1 }))
        break
      case 'inlineCode':
        runs.push(
          new TextRun({
            text: node.value ?? '',
            font: 'Consolas',
            size: 20,
            color: style.color ?? '1E293B',
            underline: style.underline ? {} : undefined,
            shading: { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' },
            bold: style.bold,
            italics: style.italics,
            strike: style.strike,
          }),
        )
        break
      case 'strong':
        runs.push(
          ...(await buildInlineChildren(
            node.children,
            { ...style, bold: true },
            options,
            imageCache,
            imageBudget,
          )),
        )
        break
      case 'emphasis':
        runs.push(
          ...(await buildInlineChildren(
            node.children,
            { ...style, italics: true },
            options,
            imageCache,
            imageBudget,
          )),
        )
        break
      case 'delete':
        runs.push(
          ...(await buildInlineChildren(
            node.children,
            { ...style, strike: true },
            options,
            imageCache,
            imageBudget,
          )),
        )
        break
      case 'link': {
        const href = (node.url ?? '').trim()
        const isSafeExternal =
          Boolean(href) && isSafeLinkHref(href) && /^(https?:|mailto:|tel:)/i.test(href)
        if (isSafeExternal) {
          const linkChildren = await buildInlineChildren(
            node.children,
            { ...style, color: '2563EB', underline: true },
            options,
            imageCache,
            imageBudget,
          )
          runs.push(
            new ExternalHyperlink({
              link: href,
              children:
                linkChildren.length > 0
                  ? linkChildren
                  : [
                      new TextRun({
                        text: href,
                        color: '2563EB',
                        underline: {},
                        bold: style.bold,
                        italics: style.italics,
                        strike: style.strike,
                      }),
                    ],
            }),
          )
        } else {
          const inner = await buildInlineChildren(
            node.children,
            style,
            options,
            imageCache,
            imageBudget,
          )
          if (inner.length > 0) runs.push(...inner)
        }
        break
      }
      case 'image': {
        const decoded = await resolveDocxImage(node.url ?? '', options, imageCache, imageBudget)
        if (decoded) {
          runs.push(
            new ImageRun({
              type: decoded.type,
              data: decoded.data,
              transformation: { width: decoded.width, height: decoded.height },
              altText: {
                title: node.title || node.alt || 'image',
                description: node.alt || 'image',
                name: node.alt || 'image',
              },
            }),
          )
        } else {
          const fallback = node.alt ? `[Image: ${node.alt}]` : node.url ? `[Image: ${node.url}]` : '[Image]'
          runs.push(new TextRun({ text: fallback, italics: true, color: '64748B' }))
        }
        break
      }
      case 'html': {
        const plain = (node.value ?? '').replace(/<[^>]*>/g, '')
        if (plain) {
          runs.push(
            new TextRun({
              text: plain,
              bold: style.bold,
              italics: style.italics,
              strike: style.strike,
              color: style.color,
              underline: style.underline ? {} : undefined,
            }),
          )
        }
        break
      }
      default:
        if (node.children) {
          runs.push(
            ...(await buildInlineChildren(node.children, style, options, imageCache, imageBudget)),
          )
        } else if (typeof node.value === 'string' && node.value) {
          runs.push(
            new TextRun({
              text: node.value,
              bold: style.bold,
              italics: style.italics,
              strike: style.strike,
              color: style.color,
              underline: style.underline ? {} : undefined,
            }),
          )
        }
        break
    }
  }

  return runs
}

function mapAlignment(align: 'left' | 'right' | 'center' | null | undefined) {
  if (align === 'center') return AlignmentType.CENTER
  if (align === 'right') return AlignmentType.RIGHT
  return AlignmentType.LEFT
}

async function buildBlocks(
  nodes: MdastNode[] | undefined,
  options: DocxBuildOptions,
  imageCache: Map<string, DecodedImage | null>,
  imageBudget: { used: number },
  orderedListCounter: { next: number },
  context: { quoteDepth: number; listLevel: number; listIndentLevel: number } = {
    quoteDepth: 0,
    listLevel: 0,
    listIndentLevel: 0,
  },
): Promise<Array<Paragraph | Table>> {
  if (!nodes || nodes.length === 0) return []
  const output: Array<Paragraph | Table> = []

  const containerDecor = (): Partial<IParagraphOptions> => {
    const baseIndent =
      context.listIndentLevel > 0 ? convertInchesToTwip(0.32 * context.listIndentLevel) : 0
    if (context.quoteDepth > 0) {
      return {
        indent: { left: baseIndent + convertInchesToTwip(0.32 * context.quoteDepth) },
        border: {
          left: { style: BorderStyle.SINGLE, size: 18, space: 10, color: '2563EB' },
        },
        shading: { type: ShadingType.CLEAR, fill: 'F8FAFC', color: 'auto' },
      }
    }
    return baseIndent > 0 ? { indent: { left: baseIndent } } : {}
  }

  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const depth = Math.min(Math.max(node.depth ?? 1, 1), 6)
        const children = await buildInlineChildren(
          node.children,
          {},
          options,
          imageCache,
          imageBudget,
        )
        output.push(
          new Paragraph({
            heading: HEADING_LEVELS[depth - 1],
            spacing: { before: depth <= 2 ? 280 : 200, after: 120 },
            ...containerDecor(),
            children,
          }),
        )
        break
      }
      case 'paragraph': {
        const children = await buildInlineChildren(
          node.children,
          context.quoteDepth > 0 ? { italics: false } : {},
          options,
          imageCache,
          imageBudget,
        )
        output.push(
          new Paragraph({
            spacing: { after: 140, line: 320 },
            ...containerDecor(),
            children,
          }),
        )
        break
      }
      case 'code': {
        const lines = (node.value ?? '').replace(/\r\n/g, '\n').split('\n')
        const langLabel = (node.lang ?? '').trim()
        if (langLabel) {
          output.push(
            new Paragraph({
              spacing: { before: 140, after: 0 },
              indent: { left: convertInchesToTwip(0.12), right: convertInchesToTwip(0.12) },
              shading: { type: ShadingType.CLEAR, fill: 'E2E8F0', color: 'auto' },
              children: [
                new TextRun({
                  text: langLabel,
                  font: 'Consolas',
                  size: 17,
                  color: '475569',
                  bold: true,
                }),
              ],
            }),
          )
        }
        const codeRuns: ParagraphChild[] = []
        lines.forEach((line, idx) => {
          if (idx > 0) codeRuns.push(new TextRun({ break: 1 }))
          codeRuns.push(
            new TextRun({
              text: line || ' ',
              font: 'Consolas',
              size: 19,
              color: '0F172A',
            }),
          )
        })
        output.push(
          new Paragraph({
            spacing: { before: langLabel ? 0 : 140, after: 160, line: 276 },
            indent: { left: convertInchesToTwip(0.12), right: convertInchesToTwip(0.12) },
            border: {
              top: { style: BorderStyle.SINGLE, size: 4, space: 6, color: 'CBD5E1' },
              bottom: { style: BorderStyle.SINGLE, size: 4, space: 6, color: 'CBD5E1' },
              left: { style: BorderStyle.SINGLE, size: 4, space: 8, color: 'CBD5E1' },
              right: { style: BorderStyle.SINGLE, size: 4, space: 8, color: 'CBD5E1' },
            },
            shading: { type: ShadingType.CLEAR, fill: 'F8FAFC', color: 'auto' },
            children: codeRuns,
          }),
        )
        break
      }
      case 'blockquote': {
        const quoted = await buildBlocks(
          node.children,
          options,
          imageCache,
          imageBudget,
          orderedListCounter,
          {
            ...context,
            quoteDepth: context.quoteDepth + 1,
          },
        )
        output.push(...quoted)
        break
      }
      case 'list': {
        const level = Math.min(context.listLevel, 5)
        const isOrdered = Boolean(node.ordered)
        const listInstance = isOrdered ? orderedListCounter.next++ : 0
        for (const item of node.children ?? []) {
          const itemChildren = item.children ?? []
          const isTask = typeof item.checked === 'boolean'
          const taskPrefix = isTask ? (item.checked ? '☑ ' : '☐ ') : ''
          const listStyleProps = isTask
            ? { indent: { left: convertInchesToTwip(0.32 * (level + 1)) } }
            : isOrdered
              ? { numbering: { reference: 'markedit-ordered', level, instance: listInstance } }
              : { bullet: { level } }

          if (itemChildren.length === 0) {
            output.push(
              new Paragraph({
                spacing: { after: 80 },
                ...listStyleProps,
                children: taskPrefix ? [new TextRun({ text: taskPrefix })] : [],
              }),
            )
            continue
          }

          const first = itemChildren[0]
          if (first.type === 'paragraph') {
            const inlineRuns = await buildInlineChildren(
              first.children,
              {},
              options,
              imageCache,
              imageBudget,
            )
            if (taskPrefix) {
              inlineRuns.unshift(new TextRun({ text: taskPrefix, bold: true }))
            }
            output.push(
              new Paragraph({
                spacing: { after: 80, line: 310 },
                ...listStyleProps,
                children: inlineRuns,
              }),
            )
            if (itemChildren.length > 1) {
              const nested = await buildBlocks(
                itemChildren.slice(1),
                options,
                imageCache,
                imageBudget,
                orderedListCounter,
                {
                  ...context,
                  listLevel: context.listLevel + 1,
                  listIndentLevel: level + 1,
                },
              )
              output.push(...nested)
            }
          } else {
            // 列表项首块为代码块/引用等非段落时，先放标记行再缩进子块，避免倒挂空项目符号
            if (taskPrefix || isOrdered) {
              output.push(
                new Paragraph({
                  spacing: { after: 40 },
                  ...listStyleProps,
                  children: taskPrefix ? [new TextRun({ text: taskPrefix, bold: true })] : [],
                }),
              )
            }
            const nested = await buildBlocks(
              itemChildren,
              options,
              imageCache,
              imageBudget,
              orderedListCounter,
              {
                ...context,
                listLevel: context.listLevel + 1,
                listIndentLevel: level + 1,
              },
            )
            output.push(...nested)
          }
        }
        break
      }
      case 'table': {
        const aligns = node.align ?? []
        const rawRows = node.children ?? []
        const maxCols = Math.max(0, ...rawRows.map((row) => (row.children ?? []).length))
        const tableRows: TableRow[] = []
        for (let rIdx = 0; rIdx < rawRows.length; rIdx++) {
          const row = rawRows[rIdx]
          const isHeader = rIdx === 0
          const cells: TableCell[] = []
          const rawCells = row.children ?? []
          for (let cIdx = 0; cIdx < maxCols; cIdx++) {
            const cell = rawCells[cIdx]
            const inlineRuns = cell
              ? await buildInlineChildren(
                  cell.children,
                  isHeader ? { bold: true } : {},
                  options,
                  imageCache,
                  imageBudget,
                )
              : []
            cells.push(
              new TableCell({
                shading: isHeader
                  ? { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' }
                  : undefined,
                margins: {
                  top: 80,
                  bottom: 80,
                  left: 120,
                  right: 120,
                },
                children: [
                  new Paragraph({
                    alignment: mapAlignment(aligns[cIdx]),
                    spacing: { after: 0 },
                    children: inlineRuns,
                  }),
                ],
              }),
            )
          }
          if (cells.length > 0) {
            tableRows.push(new TableRow({ tableHeader: isHeader, children: cells }))
          }
        }
        if (tableRows.length > 0) {
          output.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
              },
              rows: tableRows,
            }),
          )
          output.push(new Paragraph({ spacing: { after: 100 }, children: [] }))
        }
        break
      }
      case 'thematicBreak':
        output.push(
          new Paragraph({
            spacing: { before: 160, after: 160 },
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 6, space: 1, color: 'CBD5E1' },
            },
            children: [],
          }),
        )
        break
      case 'html': {
        const plain = (node.value ?? '').replace(/<[^>]*>/g, '').trim()
        if (plain) {
          output.push(
            new Paragraph({
              spacing: { after: 120 },
              children: [new TextRun({ text: plain })],
            }),
          )
        }
        break
      }
      default: {
        if (node.children) {
          output.push(
            ...(await buildBlocks(
              node.children,
              options,
              imageCache,
              imageBudget,
              orderedListCounter,
              context,
            )),
          )
        }
        break
      }
    }
  }

  return output
}

/** 将 Markdown 编译为标准 OOXML (.docx) 字节流（独立懒加载 chunk，不影响首屏） */
export async function markdownToDocxBytes(
  markdown: string,
  options: DocxBuildOptions = {},
): Promise<Uint8Array> {
  const normalized = (markdown ?? '').replace(/\r\n/g, '\n')
  const tree = unified().use(remarkParse).use(remarkGfm).parse(normalized) as unknown as MdastNode
  const imageCache = new Map<string, DecodedImage | null>()
  const imageBudget = { used: 0 }
  const orderedListCounter = { next: 1 }
  const children = await buildBlocks(
    tree.children,
    options,
    imageCache,
    imageBudget,
    orderedListCounter,
  )

  const doc = new Document({
    title: options.title || 'MarkEdit Document',
    creator: 'MarkEdit',
    styles: {
      default: {
        document: {
          run: {
            font: {
              ascii: 'Calibri',
              hAnsi: 'Calibri',
              eastAsia: 'Microsoft YaHei',
              cs: 'Calibri',
            },
            size: 22,
            color: '14161A',
          },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: 'markedit-ordered',
          levels: Array.from({ length: 6 }, (_, level) => ({
            level,
            format: LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: {
              paragraph: {
                indent: {
                  left: convertInchesToTwip(0.35 * (level + 1)),
                  hanging: convertInchesToTwip(0.25),
                },
              },
            },
          })),
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: convertInchesToTwip(0.85),
              right: convertInchesToTwip(0.85),
              bottom: convertInchesToTwip(0.85),
              left: convertInchesToTwip(0.85),
            },
          },
        },
        children: children.length > 0 ? children : [new Paragraph({ children: [] })],
      },
    ],
  })

  const base64 = await Packer.toBase64String(doc)
  return decodeBase64ToBytes(base64)
}
