/**
 * 纯路径工具（无 DOM / 无 Node 依赖），供 store、actions、markdown 与组件复用。
 * 统一处理 Windows `\` vs `/`、盘符大小写与 Win32 长路径前缀。
 */

export function parentDir(path: string): string {
  return path.substring(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')))
}

/** 兼容 Windows 盘符根（`C:\`）与 POSIX 根（`/`）的父目录（用于 markdown 相对路径解析） */
export function dirnameCompat(path: string): string {
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  if (idx < 0) return ''
  if (idx === 0) return path.slice(0, 1)
  if (idx === 2 && /^[a-zA-Z]:/.test(path)) return path.slice(0, 3)
  return path.slice(0, idx)
}

/**
 * Normalize for comparison only (does not change storage form).
 * - strip Win32 long-path / device prefixes
 * - unify separators to `/`
 * - drop trailing slashes (except drive root `C:/`)
 */
export function normalizePath(path: string): string {
  let p = path.trim()
  // \\?\C:\foo → C:\foo ; \\?\UNC\server\share → //server/share
  if (p.startsWith('\\\\?\\UNC\\')) p = '\\\\' + p.slice('\\\\?\\UNC\\'.length)
  else if (p.startsWith('\\\\?\\')) p = p.slice('\\\\?\\'.length)
  p = p.replace(/\\/g, '/')
  // Collapse duplicate slashes but keep leading // for UNC
  if (p.startsWith('//')) {
    p = '//' + p.slice(2).replace(/\/+/g, '/')
  } else {
    p = p.replace(/\/+/g, '/')
  }
  // Strip trailing slash except "C:/" style roots
  if (p.length > 3) p = p.replace(/\/+$/, '')
  return p
}

/**
 * True if `filePath` is inside `root` (or is the root itself).
 * Must tolerate Windows `\` vs `/`, drive-letter case, and long-path prefixes —
 * otherwise openFile wrongly setRoot(parentDir) and the file tree "jumps" to
 * the file's parent as the new workspace root (search-result click repro).
 */
export function isPathUnderRoot(filePath: string, root: string): boolean {
  const a = normalizePath(filePath).toLowerCase()
  const b = normalizePath(root).toLowerCase()
  if (!b || !a) return false
  return a === b || a.startsWith(b + '/')
}
