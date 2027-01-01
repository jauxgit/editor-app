/**
 * highlight.js 预览代码高亮主题元数据与按需 CSS 加载。
 * 8 套主题 CSS 均通过动态 import（?raw）按需拉取，首屏只加载当前激活的 1 套。
 */

export type HighlightThemeId =
  | 'github-dark'
  | 'github'
  | 'atom-one-dark'
  | 'atom-one-light'
  | 'monokai'
  | 'night-owl'
  | 'github-dark-dimmed'
  | 'a11y-light'

export interface HighlightTheme {
  id: HighlightThemeId
  label: string
  variant: 'light' | 'dark'
}

export const highlightThemes: HighlightTheme[] = [
  { id: 'github-dark', label: 'GitHub Dark', variant: 'dark' },
  { id: 'github', label: 'GitHub', variant: 'light' },
  { id: 'atom-one-dark', label: 'Atom One Dark', variant: 'dark' },
  { id: 'atom-one-light', label: 'Atom One Light', variant: 'light' },
  { id: 'monokai', label: 'Monokai', variant: 'dark' },
  { id: 'night-owl', label: 'Night Owl', variant: 'dark' },
  { id: 'github-dark-dimmed', label: 'GitHub Dark Dimmed', variant: 'dark' },
  { id: 'a11y-light', label: 'A11y Light', variant: 'light' },
]

export const highlightThemeMap: Record<HighlightThemeId, HighlightTheme> = Object.fromEntries(
  highlightThemes.map((theme) => [theme.id, theme]),
) as Record<HighlightThemeId, HighlightTheme>

const cssLoaders: Record<HighlightThemeId, () => Promise<{ default: string }>> = {
  'github-dark': () => import('highlight.js/styles/github-dark.css?raw'),
  github: () => import('highlight.js/styles/github.css?raw'),
  'atom-one-dark': () => import('highlight.js/styles/atom-one-dark.css?raw'),
  'atom-one-light': () => import('highlight.js/styles/atom-one-light.css?raw'),
  monokai: () => import('highlight.js/styles/monokai.css?raw'),
  'night-owl': () => import('highlight.js/styles/night-owl.css?raw'),
  'github-dark-dimmed': () => import('highlight.js/styles/github-dark-dimmed.css?raw'),
  'a11y-light': () => import('highlight.js/styles/a11y-light.css?raw'),
}

const cssCache = new Map<HighlightThemeId, string>()
const cssLoading = new Map<HighlightThemeId, Promise<string>>()
let styleElement: HTMLStyleElement | null = null
let applySeq = 0

/** 按需加载指定高亮主题 CSS 文本（带内存缓存与并发去重） */
export function loadHighlightThemeCss(themeId: HighlightThemeId): Promise<string> {
  const cached = cssCache.get(themeId)
  if (cached !== undefined) return Promise.resolve(cached)
  const inflight = cssLoading.get(themeId)
  if (inflight) return inflight
  const loader = cssLoaders[themeId]
  if (!loader) return Promise.resolve('')
  const promise = loader()
    .then((mod) => {
      const css = typeof mod.default === 'string' ? mod.default : ''
      cssCache.set(themeId, css)
      cssLoading.delete(themeId)
      return css
    })
    .catch((err) => {
      cssLoading.delete(themeId)
      console.error(`[highlight] failed to load theme ${themeId}:`, err)
      return ''
    })
  cssLoading.set(themeId, promise)
  return promise
}

/**
 * 应用代码高亮主题。返回 Promise 便于调用方等待；内部用递增序号防止
 * 快速切换主题时旧主题的异步加载结果覆盖新主题。
 */
export function applyHighlightTheme(themeId: HighlightThemeId): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve()
  const theme = highlightThemeMap[themeId]
  if (!theme) return Promise.resolve()

  const seq = ++applySeq
  if (!styleElement) {
    styleElement = document.createElement('style')
    styleElement.id = 'hljs-theme-dynamic'
    document.head.appendChild(styleElement)
  }

  const cached = cssCache.get(themeId)
  if (cached !== undefined) {
    styleElement.textContent = cached
    return Promise.resolve()
  }
  return loadHighlightThemeCss(themeId).then((css) => {
    if (seq !== applySeq || !styleElement) return
    styleElement.textContent = css
  })
}
