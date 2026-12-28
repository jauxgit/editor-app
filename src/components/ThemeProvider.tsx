import type { ReactNode } from 'react'
import { useEffect } from 'react'
import { useEditorStore } from '../stores/editorStore'
import { getTheme, editorThemes } from '../lib/editorThemes'
import { getFont, editorFonts } from '../lib/editorFonts'
import { applyHighlightTheme } from '../lib/highlightThemes'

interface Props {
  children: ReactNode
}

const GOOGLE_FONT_LINK_ID = 'markedit-google-font'

/**
 * 全局样式注入组件。
 * 负责在 documentElement 上设置主题 CSS 变量、color-scheme、lang、按需加载 Google Fonts 和高亮主题 CSS。
 */
export function ThemeProvider({ children }: Props) {
  const theme = useEditorStore(s => s.theme)
  const font = useEditorStore(s => s.font)
  const highlightTheme = useEditorStore(s => s.highlightTheme)
  const language = useEditorStore(s => s.language)

  // 同步文档语言属性，确保无障碍朗读与中文排印断词正确
  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
  }, [language])

  // 应用主题 CSS 变量与原生 color-scheme
  useEffect(() => {
    const def = getTheme(theme) || editorThemes[0]
    const root = document.documentElement
    root.style.colorScheme = def.isDark ? 'dark' : 'light'
    for (const [key, val] of Object.entries(def.vars)) {
      root.style.setProperty(key, val)
    }
  }, [theme])

  // 应用字体 CSS 变量，并按当前预设按需注入 Google Fonts
  useEffect(() => {
    const def = getFont(font) || editorFonts[0]
    const root = document.documentElement
    root.style.setProperty('--font-ui', def.uiFont)
    root.style.setProperty('--font-mono', def.monoFont)

    const existing = document.getElementById(GOOGLE_FONT_LINK_ID) as HTMLLinkElement | null
    if (!def.googleFont) {
      existing?.remove()
      return
    }

    const href = `https://fonts.googleapis.com/css2?${def.googleFont}&display=swap`
    if (existing) {
      if (existing.href !== href) existing.href = href
      return
    }

    const link = document.createElement('link')
    link.id = GOOGLE_FONT_LINK_ID
    link.rel = 'stylesheet'
    link.href = href
    document.head.appendChild(link)
  }, [font])

  // 注入 highlight.js 预览代码高亮 CSS
  useEffect(() => {
    applyHighlightTheme(highlightTheme)
  }, [highlightTheme])

  return <>{children}</>
}
