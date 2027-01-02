export interface FileEntry {
  name: string
  isDirectory: boolean
  path: string
}

export interface SearchResult {
  path: string
  line: number
  content: string
}

export interface PluginManifest {
  id: string
  name: string
  version: string
  entry: string
  description?: string
}

export interface ElectronAPI {
  /** process.platform of the main process */
  platform: string
  /** Resolve the on-disk path of a dropped/picked File (Electron 32+ removed File.path) */
  getPathForFile: (file: File) => string
  readFile: (filePath: string) => Promise<{ path: string; content: string }>
  writeFile: (filePath: string, content: string) => Promise<boolean>
  createFile: (filePath: string, content?: string) => Promise<{ ok: boolean; reason?: string }>
  saveDialog: (defaultPath?: string) => Promise<string | null>
  rename: (oldPath: string, newPath: string) => Promise<boolean>
  deleteFile: (filePath: string) => Promise<boolean>
  deleteDir: (dirPath: string) => Promise<boolean>
  openFileDialog: () => Promise<{ path: string; content: string } | null>
  openFolderDialog: () => Promise<{ path: string } | null>
  listDir: (dirPath: string) => Promise<FileEntry[]>
  ensureDir: (dirPath: string) => Promise<void>
  showConfirmDialog: (
    message: string,
    title: string,
    trustFolderPath?: string,
  ) => Promise<boolean>
  confirmUnsaved: (message: string, title: string) => Promise<'save' | 'discard' | 'cancel'>
  copyImage: (sourcePath: string, workspaceRoot: string) => Promise<{
    success: boolean
    relativePath: string
    thumbnailPath: string | null
    filename: string
    path?: string
    reason?: string
  }>
  writeBase64Image: (workspaceRoot: string, base64Data: string, filename: string) => Promise<{
    success: boolean
    relativePath: string
    thumbnailPath: string | null
    filename: string
    path?: string
    reason?: string
  }>
  onFileOpened: (cb: (data: { path: string; content: string }) => void) => () => void
  onFolderOpened: (cb: (data: { path: string }) => void) => () => void
  onMenuSave: (cb: () => void) => () => void
  /** 窗口关闭前回调；返回 false 取消关闭（用于逐标签确认未保存内容） */
  onBeforeClose: (cb: () => boolean | Promise<boolean>) => void
  getAppPath: () => Promise<string>
  setLanguage: (lang: string) => void
  getStartupArgs: () => Promise<{ type: 'file' | 'folder'; path: string; content?: string }[]>
  openPluginDir: () => Promise<void>
  scanPlugins: () => Promise<PluginManifest[]>
  // 下载更新
  startDownload: (url: string, filename?: string) => Promise<{ success: boolean; filePath?: string; reason?: string }>
  onDownloadProgress: (callback: (data: { received: number; total: number; percent: number; done?: boolean; filePath?: string }) => void) => () => void
  /** 静默安装已下载的安装包并退出当前进程，安装完成后自动重启 */
  installAndRestart: (installerPath: string) => Promise<{ success: boolean; reason?: string }>
  // 文档多格式导出
  readLocalImageForExport: (filePath: string) => Promise<{
    ok: boolean
    dataUrl?: string
    mime?: string
    byteLength?: number
    reason?: string
  }>
  exportSaveFile: (payload: {
    defaultPath?: string
    title?: string
    filters?: Array<{ name: string; extensions: string[] }>
    content?: string
    bytes?: Uint8Array
  }) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; reason?: string }>
  exportPdf: (payload: {
    html: string
    defaultPath?: string
    title?: string
    options?: {
      pageSize?: 'A3' | 'A4' | 'A5' | 'Letter' | 'Legal'
      landscape?: boolean
      marginsType?: 'default' | 'narrow' | 'wide' | 'none'
      displayHeaderFooter?: boolean
      headerTitle?: string
      printBackground?: boolean
    }
  }) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; reason?: string }>
  exportPng: (payload: {
    html: string
    defaultPath?: string
    title?: string
    width?: number
  }) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; truncated?: boolean; reason?: string }>
  // 全局搜索
  searchFiles: (root: string, query: string) => Promise<SearchResult[]>

  // 窗口控制（Windows frameless）
  minimizeWindow: () => Promise<void>
  maximizeWindow: () => Promise<void>
  closeWindow: () => Promise<void>
  isWindowMaximized: () => Promise<boolean>
  /** Subscribe to main-process maximize/unmaximize events. Returns an unsubscribe function. */
  onWindowMaximizedChange: (cb: (maximized: boolean) => void) => () => void
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI
  }
  /** 注入自 package.json 的版本号，由 Vite define 在构建时替换 */
  const __APP_VERSION__: string
}

export {}
