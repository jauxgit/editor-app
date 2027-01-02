/** Shared update helpers for MarkEdit auto-update. */

import { isSafeLinkHref } from './urlSafety'

export const APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0'

export const GITHUB_URL = 'https://github.com/jauxgit/editor-app'

export const GITHUB_API =
  'https://api.github.com/repos/jauxgit/editor-app/releases/latest'

export const GITHUB_RELEASES =
  'https://github.com/jauxgit/editor-app/releases/latest'

export interface ReleaseAsset {
  version: string
  url: string
  name: string
}

export interface LatestRelease {
  version: string
  assets: ReleaseAsset[]
  hasUpdate: boolean
  releaseName: string
  releaseNotes: string
  publishedAt: string | null
  releaseUrl: string
}

export type ReleaseNoteInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; text: string }
  | { type: 'code'; text: string }
  | { type: 'link'; text: string; href: string }

export type ReleaseNoteBlock =
  | { type: 'heading'; level: 1 | 2 | 3; inlines: ReleaseNoteInline[] }
  | { type: 'paragraph'; inlines: ReleaseNoteInline[] }
  | { type: 'list'; ordered: boolean; items: ReleaseNoteInline[][] }
  | { type: 'code'; language: string; text: string }
  | { type: 'divider' }

/** 仅允许语法合法的绝对 http/https 链接，拦截 javascript: / vbscript: 等危险协议 */
function sanitizeNoteHref(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || !isSafeLinkHref(trimmed)) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.toString()
  } catch {
    return null
  }
}

const GITHUB_PR_URL_RE =
  /^https?:\/\/(?:www\.)?github\.com\/[^/\s]+\/[^/\s]+\/pull\/(\d+)(?:[/?#].*)?$/i

function appendInline(target: ReleaseNoteInline[], segment: ReleaseNoteInline): void {
  if (segment.type === 'text') {
    if (!segment.text) return
    const last = target[target.length - 1]
    if (last?.type === 'text') {
      target[target.length - 1] = { type: 'text', text: last.text + segment.text }
      return
    }
  }
  target.push(segment)
}

// 仅接受合法的可见 ASCII URL 字符，遇到空白、中文及中文标点立即截断
const BARE_URL_RE = /^https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/i
const TRAILING_URL_PUNCT = new Set(['.', ',', ';', ':', '!', '?', "'", '"'])
const MD_LINK_RE = /^\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/

function isUrlBoundary(prev: string | undefined): boolean {
  if (prev === undefined) return true
  if (/\s/.test(prev)) return true
  if ('([{<'.includes(prev)) return true
  // 任意非 ASCII 字符（汉字、中文标点、全角符号等）均可作为 URL 前边界
  return prev.charCodeAt(0) > 0x7f
}

function countChar(text: string, target: string): number {
  let count = 0
  for (const char of text) {
    if (char === target) count += 1
  }
  return count
}

function stripTrailingUrlPunctuation(raw: string): { url: string; trailing: string } {
  let url = raw
  let trailing = ''
  while (url.length > 0) {
    const last = url[url.length - 1]
    if (TRAILING_URL_PUNCT.has(last)) {
      trailing = last + trailing
      url = url.slice(0, -1)
      continue
    }
    if (last === ')' && countChar(url, '(') < countChar(url, ')')) {
      trailing = last + trailing
      url = url.slice(0, -1)
      continue
    }
    if (last === ']' && countChar(url, '[') < countChar(url, ']')) {
      trailing = last + trailing
      url = url.slice(0, -1)
      continue
    }
    break
  }
  return { url, trailing }
}

function parseReleaseInline(raw: string): ReleaseNoteInline[] {
  const out: ReleaseNoteInline[] = []
  let buffer = ''
  const flush = () => {
    if (!buffer) return
    appendInline(out, { type: 'text', text: buffer })
    buffer = ''
  }

  let index = 0
  while (index < raw.length) {
    const rest = raw.slice(index)
    const char = raw[index]

    if (char === '`') {
      const end = raw.indexOf('`', index + 1)
      if (end > index + 1) {
        flush()
        appendInline(out, { type: 'code', text: raw.slice(index + 1, end) })
        index = end + 1
        continue
      }
    }

    if (char === '*' && raw[index + 1] === '*') {
      const end = raw.indexOf('**', index + 2)
      if (end > index + 2) {
        flush()
        appendInline(out, { type: 'strong', text: raw.slice(index + 2, end) })
        index = end + 2
        continue
      }
    }

    if (char === '[') {
      const match = MD_LINK_RE.exec(rest)
      if (match) {
        const href = sanitizeNoteHref(match[2])
        flush()
        if (href) {
          appendInline(out, { type: 'link', text: match[1], href })
        } else {
          appendInline(out, { type: 'text', text: match[1] })
        }
        index += match[0].length
        continue
      }
    }

    const atUrlBoundary = isUrlBoundary(index > 0 ? raw[index - 1] : undefined)
    if (
      atUrlBoundary &&
      (char === 'h' || char === 'H') &&
      /^https?:\/\//i.test(rest)
    ) {
      const match = BARE_URL_RE.exec(rest)
      if (match) {
        const { url: candidate, trailing } = stripTrailingUrlPunctuation(match[0])
        const href = sanitizeNoteHref(candidate)
        if (href) {
          flush()
          const prMatch = GITHUB_PR_URL_RE.exec(href)
          appendInline(out, {
            type: 'link',
            text: prMatch ? `#${prMatch[1]}` : candidate,
            href,
          })
          index += match[0].length
          buffer += trailing
          continue
        }
      }
    }

    buffer += char
    index += 1
  }

  flush()
  return out
}

function parseListMarker(line: string): { ordered: boolean; text: string } | null {
  const unordered = /^\s*[-*+]\s+(.+)$/.exec(line)
  if (unordered) return { ordered: false, text: unordered[1].trim() }
  const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line)
  if (ordered) return { ordered: true, text: ordered[1].trim() }
  return null
}

function isNoteBlockStart(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) return true
  if (/^\s*(?:```|~~~)/.test(line)) return true
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) return true
  if (/^#{1,6}\s+/.test(trimmed)) return true
  return parseListMarker(line) !== null
}

function isFenceClose(line: string, marker: string, minLength: number): boolean {
  const trimmed = line.trim()
  if (trimmed.length < minLength) return false
  for (const char of trimmed) {
    if (char !== marker) return false
  }
  return true
}

/**
 * 将 GitHub Release Notes 的常用 Markdown 子集解析为安全声明式块，
 * 供前端直接渲染文本节点，避免任何 HTML 注入风险。
 */
export function parseReleaseNotes(markdown: string): ReleaseNoteBlock[] {
  if (typeof markdown !== 'string' || !markdown.trim()) return []
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReleaseNoteBlock[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    const trimmed = line.trim()
    if (!trimmed) {
      index += 1
      continue
    }

    const fenceOpen = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(line)
    if (fenceOpen) {
      const marker = fenceOpen[1][0]
      const fenceLength = fenceOpen[1].length
      const language = fenceOpen[2] || ''
      const codeLines: string[] = []
      index += 1
      while (index < lines.length) {
        if (isFenceClose(lines[index], marker, fenceLength)) {
          index += 1
          break
        }
        codeLines.push(lines[index])
        index += 1
      }
      blocks.push({ type: 'code', language, text: codeLines.join('\n') })
      continue
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'divider' })
      index += 1
      continue
    }

    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed)
    if (heading) {
      const level = Math.min(3, heading[1].length) as 1 | 2 | 3
      blocks.push({ type: 'heading', level, inlines: parseReleaseInline(heading[2].trim()) })
      index += 1
      continue
    }

    const firstItem = parseListMarker(line)
    if (firstItem) {
      const ordered = firstItem.ordered
      const items: ReleaseNoteInline[][] = []
      while (index < lines.length) {
        const current = lines[index]
        if (!current.trim()) {
          let next = index + 1
          while (next < lines.length && !lines[next].trim()) next += 1
          if (next < lines.length) {
            const nextItem = parseListMarker(lines[next])
            if (nextItem && nextItem.ordered === ordered) {
              index = next
              continue
            }
          }
          break
        }
        const marker = parseListMarker(current)
        if (marker) {
          if (marker.ordered !== ordered) break
          items.push(parseReleaseInline(marker.text))
          index += 1
          continue
        }
        if (isNoteBlockStart(current)) break
        const previous = items[items.length - 1]
        if (previous) {
          appendInline(previous, { type: 'text', text: ' ' })
          for (const segment of parseReleaseInline(current.trim())) {
            appendInline(previous, segment)
          }
        }
        index += 1
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }

    const paragraphLines: string[] = []
    while (index < lines.length) {
      const current = lines[index]
      if (!current.trim() || isNoteBlockStart(current)) break
      paragraphLines.push(current.trim())
      index += 1
    }
    if (paragraphLines.length > 0) {
      blocks.push({ type: 'paragraph', inlines: parseReleaseInline(paragraphLines.join(' ')) })
    } else {
      index += 1
    }
  }

  return blocks
}

function resolveReleaseUrl(raw: unknown): string {
  if (typeof raw !== 'string') return GITHUB_RELEASES
  const trimmed = raw.trim()
  if (!trimmed || !isSafeLinkHref(trimmed)) return GITHUB_RELEASES
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' ? parsed.toString() : GITHUB_RELEASES
  } catch {
    return GITHUB_RELEASES
  }
}

/** Simple semver-ish compare: true if latest > current */
export function isNewerVersion(latest: string, current: string): boolean {
  const la = latest.replace(/^v/, '').split('.').map(Number)
  const ca = current.replace(/^v/, '').split('.').map(Number)
  for (let i = 0; i < Math.max(la.length, ca.length); i++) {
    const l = la[i] || 0
    const c = ca[i] || 0
    if (l !== c) return l > c
  }
  return false
}

function detectPlatform(): string | undefined {
  if (typeof window !== 'undefined' && window.electronAPI?.platform) {
    return window.electronAPI.platform
  }
  return undefined
}

function detectArch(): string | undefined {
  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
    if (/arm64|aarch64/i.test(ua)) return 'arm64'
    if (/x64|x86_64|win64|intel/i.test(ua)) return 'x64'
  } catch {
    /* ignore */
  }
  return undefined
}

const UNIVERSAL_TOKENS = ['universal', 'all']
const ALL_ARCH_TOKENS = [
  'arm64',
  'aarch64',
  'x64',
  'x86_64',
  'amd64',
  'ia32',
  'x86',
  'armv7l',
  'armhf',
  'arm',
  'ppc64le',
  's390x',
  'riscv64',
  ...UNIVERSAL_TOKENS,
]

function archTokens(arch: string): string[] {
  const normalized = arch.toLowerCase()
  if (normalized === 'arm64' || normalized === 'aarch64') return ['arm64', 'aarch64']
  if (normalized === 'x64' || normalized === 'x86_64' || normalized === 'amd64') {
    return ['x64', 'x86_64', 'amd64']
  }
  return [normalized]
}

function hasArchToken(name: string, tokens: string[]): boolean {
  const lower = name.toLowerCase()
  return tokens.some((token) => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(lower)
  })
}

function pickByArch(assets: ReleaseAsset[], arch?: string): ReleaseAsset | null {
  if (assets.length === 0) return null
  if (arch) {
    const archMatch = assets.find((a) => hasArchToken(a.name, archTokens(arch)))
    if (archMatch) return archMatch
    const universal = assets.find((a) => hasArchToken(a.name, UNIVERSAL_TOKENS))
    if (universal) return universal
    const unmarked = assets.find((a) => !hasArchToken(a.name, ALL_ARCH_TOKENS))
    if (unmarked) return unmarked
    return null
  }
  const universal = assets.find((a) => hasArchToken(a.name, UNIVERSAL_TOKENS))
  if (universal) return universal
  return assets[0] ?? null
}

/** Pick the installer asset matching the current platform/arch; never falls back to unrelated files. */
export function pickInstallerAsset(
  assets: ReleaseAsset[],
  platform: string | undefined = detectPlatform(),
  arch: string | undefined = detectArch(),
): ReleaseAsset | null {
  if (assets.length === 0 || !platform) return null
  if (platform === 'win32') {
    const exes = assets.filter((a) => /\.exe$/i.test(a.name))
    return exes.find((a) => /setup/i.test(a.name)) ?? exes[0] ?? null
  }
  if (platform === 'darwin') {
    const dmgs = assets.filter((a) => /\.dmg$/i.test(a.name))
    const dmg = pickByArch(dmgs, arch)
    if (dmg) return dmg
    const pkgs = assets.filter((a) => /\.pkg$/i.test(a.name))
    return pickByArch(pkgs, arch)
  }
  if (platform === 'linux') {
    const appImages = assets.filter((a) => /\.appimage$/i.test(a.name))
    return pickByArch(appImages, arch)
  }
  return null
}

export async function fetchLatestRelease(): Promise<LatestRelease> {
  const res = await fetch(GITHUB_API)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = await res.json()
  const tag: string = data.tag_name || ''
  const version = tag.replace(/^v/, '')
  const assets: ReleaseAsset[] = (data.assets || []).map(
    (asset: { browser_download_url: string; name: string }) => ({
      version,
      url: asset.browser_download_url,
      name: asset.name,
    }),
  )
  return {
    version,
    assets,
    hasUpdate: isNewerVersion(version, APP_VERSION),
    releaseName: typeof data.name === 'string' ? data.name : '',
    releaseNotes: typeof data.body === 'string' ? data.body : '',
    publishedAt:
      typeof data.published_at === 'string' && data.published_at ? data.published_at : null,
    releaseUrl: resolveReleaseUrl(data.html_url),
  }
}
