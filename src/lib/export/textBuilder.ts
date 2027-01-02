import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'

interface MdastNode {
  type: string
  value?: string
  url?: string
  alt?: string | null
  title?: string | null
  lang?: string | null
  ordered?: boolean
  start?: number | null
  checked?: boolean | null
  children?: MdastNode[]
}

function renderInline(nodes: MdastNode[] | undefined): string {
  if (!nodes || nodes.length === 0) return ''
  let out = ''
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
      case 'inlineCode':
        out += node.value ?? ''
        break
      case 'break':
        out += '\n'
        break
      case 'emphasis':
      case 'strong':
      case 'delete':
        out += renderInline(node.children)
        break
      case 'link': {
        const label = renderInline(node.children).trim()
        const url = (node.url ?? '').trim()
        if (!label) out += url
        else if (!url || label === url) out += label
        else out += `${label} (${url})`
        break
      }
      case 'image': {
        const alt = (node.alt ?? '').trim()
        out += alt ? `[${alt}]` : ''
        break
      }
      case 'html': {
        const stripped = (node.value ?? '').replace(/<[^>]*>/g, '')
        out += stripped
        break
      }
      default:
        if (node.children) out += renderInline(node.children)
        else if (typeof node.value === 'string') out += node.value
        break
    }
  }
  return out
}

function renderBlocks(nodes: MdastNode[] | undefined, indent = ''): string {
  if (!nodes || nodes.length === 0) return ''
  const parts: string[] = []

  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const text = renderInline(node.children).trim()
        if (text) parts.push(`${indent}${text}`)
        break
      }
      case 'paragraph': {
        const text = renderInline(node.children)
          .split('\n')
          .map((line) => `${indent}${line.trimEnd()}`)
          .join('\n')
          .trimEnd()
        if (text) parts.push(text)
        break
      }
      case 'code': {
        const raw = (node.value ?? '').replace(/\r\n/g, '\n')
        const indented = raw
          .split('\n')
          .map((line) => (indent ? `${indent}${line}` : line))
          .join('\n')
        parts.push(indented)
        break
      }
      case 'blockquote': {
        const inner = renderBlocks(node.children, '')
        if (inner) {
          const quoted = inner
            .split('\n')
            .map((line) => (line ? `${indent}> ${line}` : `${indent}>`))
            .join('\n')
          parts.push(quoted)
        }
        break
      }
      case 'list': {
        const start = typeof node.start === 'number' ? node.start : 1
        const itemLines: string[] = []
        ;(node.children ?? []).forEach((item, idx) => {
          const marker =
            typeof item.checked === 'boolean'
              ? item.checked
                ? '[x] '
                : '[ ] '
              : node.ordered
                ? `${start + idx}. `
                : '- '
          const childIndent = `${indent}${' '.repeat(marker.length)}`
          const itemBlocks = item.children ?? []
          const first = itemBlocks[0]
          if (first && first.type === 'paragraph') {
            const firstText = renderInline(first.children)
              .split('\n')
              .map((line, lineIdx) => (lineIdx === 0 ? `${indent}${marker}${line}` : `${childIndent}${line}`))
              .join('\n')
            const rest = renderBlocks(itemBlocks.slice(1), childIndent)
            itemLines.push(rest ? `${firstText}\n${rest}` : firstText)
          } else {
            const rendered = renderBlocks(itemBlocks, childIndent)
            const trimmed = rendered.startsWith(childIndent)
              ? `${indent}${marker}${rendered.slice(childIndent.length)}`
              : `${indent}${marker}${rendered}`
            itemLines.push(trimmed)
          }
        })
        if (itemLines.length > 0) parts.push(itemLines.join('\n'))
        break
      }
      case 'table': {
        const rows = (node.children ?? []).map((row) =>
          (row.children ?? []).map((cell) => renderInline(cell.children).replace(/\s+/g, ' ').trim()),
        )
        if (rows.length > 0) {
          const colCount = Math.max(...rows.map((r) => r.length))
          const widths = Array.from({ length: colCount }, (_, col) =>
            Math.max(1, ...rows.map((r) => (r[col] ?? '').length)),
          )
          const formatted = rows.map((row) =>
            `${indent}${row.map((cell, col) => cell.padEnd(widths[col])).join('  |  ').trimEnd()}`,
          )
          parts.push(formatted.join('\n'))
        }
        break
      }
      case 'thematicBreak':
        parts.push(`${indent}---`)
        break
      case 'html': {
        const stripped = (node.value ?? '').replace(/<[^>]*>/g, '').trim()
        if (stripped) parts.push(`${indent}${stripped}`)
        break
      }
      default: {
        if (node.children) {
          const nested = renderBlocks(node.children, indent)
          if (nested) parts.push(nested)
        } else if (typeof node.value === 'string' && node.value.trim()) {
          parts.push(`${indent}${node.value.trim()}`)
        }
        break
      }
    }
  }

  return parts.join('\n\n')
}

/** 将 Markdown 文档经 mdast 剥离语法标记，输出结构清晰的纯文本 */
export function markdownToPlainText(markdown: string): string {
  const normalized = (markdown ?? '').replace(/\r\n/g, '\n')
  if (!normalized.trim()) return ''
  const tree = unified().use(remarkParse).use(remarkGfm).parse(normalized) as unknown as MdastNode
  const text = renderBlocks(tree.children).replace(/\n{3,}/g, '\n\n').trim()
  return text ? `${text}\n` : ''
}
