/**
 * 零依赖 URL 协议校验，可安全进入首屏与 CM6 chunk。
 */

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])
const IMAGE_PROTOCOLS = new Set(['http:', 'https:', 'data:', 'blob:', 'file:', 'markedit:'])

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

/** 图片协议白名单：允许 http/https/data/blob/file/markedit 及相对路径，拦截 javascript: 等危险协议 */
export function isSafeImageSrc(rawSrc: string): boolean {
  if (typeof rawSrc !== 'string') return false
  const trimmed = rawSrc.trim()
  if (!trimmed || trimmed.startsWith('#')) return false
  const scheme = urlScheme(trimmed)
  if (scheme) return IMAGE_PROTOCOLS.has(scheme)
  return !trimmed.startsWith('//')
}
