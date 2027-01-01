/**
 * 轻量 Markdown 工具（零重型依赖，可安全进入首屏包）：
 * 字/词统计、围栏语言提取、图片相对路径计算。
 * 重型渲染引擎见 `./markdownEngine`（懒加载预览组件使用），此处保留同名导出兼容既有调用方与测试。
 */
import { dirnameCompat, normalizePath } from './pathUtils'

export {
  getHighlightCacheStats,
  rehypeCachedHighlight,
  rehypeLocalImages,
  renderMarkdown,
  renderMarkdownWithPlugins,
  resolveLocalImagePath,
  remarkSoftBreaks,
} from './markdownEngine'
export type { LocalImageRewriteOptions } from './markdownEngine'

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
  const root = normalizePath(workspaceRoot)
  const doc = normalizePath(docPath)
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

/**
 * 单遍扫描统计词数与字符数：
 * - words：CJK 字符逐字计数 + 非 CJK 的非空白连续片段（拉丁/数字等）逐词计数
 * - chars：非空白字符数（JS `\s` 语义）
 * 结果与「replace(CJK→空格).split(/\s+/).filter(Boolean)」+ 正则计数完全一致，
 * 且不分配临时数组或复制字符串。
 * JS `\s` 空白集合：TAB/LF/VT/FF/CR、空格、NBSP、蒙古文空格、Unicode 空格分隔符
 * （2000–200A / 202F / 205F / 3000）、LS/PS 与 ZWNBSP。
 */
export function countWordsFast(text: string): { words: number; chars: number } {
  let words = 0
  let chars = 0
  let inWord = false
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    // 热路径：可打印 ASCII（中英文混合文档中占比最高）
    if (c > 0x20 && c < 0x7f) {
      chars++
      if (!inWord) {
        words++
        inWord = true
      }
      continue
    }
    if (c <= 0x20) {
      if (c === 0x09 || c === 0x0a || c === 0x0b || c === 0x0c || c === 0x0d || c === 0x20) {
        inWord = false
        continue
      }
      // 其余控制字符（非 JS `\s`）按普通字符计入
      chars++
      if (!inWord) {
        words++
        inWord = true
      }
      continue
    }
    if (c < 0xa0) {
      chars++
      if (!inWord) {
        words++
        inWord = true
      }
      continue
    }
    if (
      c === 0xa0 ||
      c === 0x1680 ||
      c === 0x2028 ||
      c === 0x2029 ||
      c === 0x202f ||
      c === 0x205f ||
      c === 0x3000 ||
      c === 0xfeff ||
      (c >= 0x2000 && c <= 0x200a)
    ) {
      inWord = false
      continue
    }
    chars++
    if (
      (c >= 0x4e00 && c <= 0x9fff) ||
      (c >= 0x3400 && c <= 0x4dbf) ||
      (c >= 0xf900 && c <= 0xfaff)
    ) {
      words++
      inWord = false
    } else if (!inWord) {
      words++
      inWord = true
    }
  }
  return { words, chars }
}

/** 提取 Markdown 围栏代码块（``` / ~~~）声明的语言，用于 CM6 语言包按需加载 */
export function extractFenceLanguages(md: string): string[] {
  const langs = new Set<string>()
  // 支持引用块/列表容器前缀（如 `> ```python`、`> > ~~~ts`、`- ```go`、`1. ```rust`），
  // 同时保留「4 空格缩进代码块不是围栏」的规则
  const re =
    /^(?:[ \t]{0,3}|(?:[ \t]*(?:>[ \t]?|[-+*][ \t]+|\d+[.)][ \t]+))+[ \t]{0,3})(?:`{3,}|~{3,})[ \t]*([A-Za-z0-9_+#.-]+)/gm
  let match: RegExpExecArray | null
  while ((match = re.exec(md)) !== null) {
    const lang = match[1].toLowerCase()
    if (lang) langs.add(lang)
  }
  return [...langs]
}
