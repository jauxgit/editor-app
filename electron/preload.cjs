const { contextBridge, ipcRenderer, webUtils } = require('electron')

let beforeCloseHandler = null

ipcRenderer.on('app:beforeClose', async () => {
  let allow = true
  if (beforeCloseHandler) {
    try {
      allow = (await beforeCloseHandler()) !== false
    } catch (err) {
      console.error('[preload] beforeClose handler failed', err)
      allow = false
    }
  }
  ipcRenderer.invoke('window:confirmClose', allow).catch((err) => {
    console.error('[preload] window:confirmClose failed', err)
  })
})

// 更新重启前由主进程强制发起的未保存确认（复用关闭前确认回调）
ipcRenderer.on('app:beforeUpdateInstall', async (_e, requestId) => {
  let allow = true
  if (beforeCloseHandler) {
    try {
      allow = (await beforeCloseHandler()) !== false
    } catch (err) {
      console.error('[preload] beforeUpdateInstall handler failed', err)
      allow = false
    }
  }
  ipcRenderer.invoke('window:confirmUpdateInstall', requestId, allow).catch((err) => {
    console.error('[preload] window:confirmUpdateInstall failed', err)
  })
})

contextBridge.exposeInMainWorld('electronAPI', {
  // ===== 平台与文件路径 =====
  platform: process.platform,
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },

  // ===== 文件操作 =====
  readFile: (filePath) => ipcRenderer.invoke('file:read', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('file:write', filePath, content),
  createFile: (filePath, content = '') => ipcRenderer.invoke('file:create', filePath, content),
  saveDialog: (defaultPath) => ipcRenderer.invoke('file:saveDialog', defaultPath),
  rename: (oldPath, newPath) => ipcRenderer.invoke('file:rename', oldPath, newPath),
  deleteFile: (filePath) => ipcRenderer.invoke('file:delete', filePath),
  deleteDir: (dirPath) => ipcRenderer.invoke('dir:delete', dirPath),
  openFileDialog: () => ipcRenderer.invoke('dialog:openFile'),
  openFolderDialog: () => ipcRenderer.invoke('dialog:openFolder'),

  // ===== 目录操作 =====
  listDir: (dirPath) => ipcRenderer.invoke('dir:list', dirPath),
  ensureDir: (dirPath) => ipcRenderer.invoke('dir:ensure', dirPath),

  // ===== 对话框 =====
  showConfirmDialog: (message, title, trustFolderPath) =>
    ipcRenderer.invoke('dialog:confirm', message, title, trustFolderPath),
  confirmUnsaved: (message, title) => ipcRenderer.invoke('dialog:confirmUnsaved', message, title),

  // ===== 图片操作 =====
  copyImage: (sourcePath, workspaceRoot) =>
    ipcRenderer.invoke('image:copy', sourcePath, workspaceRoot),
  writeBase64Image: (workspaceRoot, base64Data, filename) =>
    ipcRenderer.invoke('image:writeBase64', workspaceRoot, base64Data, filename),

  // ===== 事件监听 =====
  onFileOpened: (callback) => {
    const listener = (_e, data) => callback(data)
    ipcRenderer.on('file:opened', listener)
    return () => ipcRenderer.removeListener('file:opened', listener)
  },
  onFolderOpened: (callback) => {
    const listener = (_e, data) => callback(data)
    ipcRenderer.on('folder:opened', listener)
    return () => ipcRenderer.removeListener('folder:opened', listener)
  },
  onMenuSave: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('menu:save', listener)
    return () => ipcRenderer.removeListener('menu:save', listener)
  },
  onBeforeClose: (callback) => {
    beforeCloseHandler = callback
  },

  // ===== 系统 =====
  getAppPath: () => ipcRenderer.invoke('app:getPath'),
  getStartupArgs: () => ipcRenderer.invoke('app:getStartupArgs'),

  // ===== 插件系统 =====
  openPluginDir: () => ipcRenderer.invoke('plugins:openDir'),
  scanPlugins: () => ipcRenderer.invoke('plugins:scan'),

  // ===== 语言切换 =====
  setLanguage: (lang) => ipcRenderer.send('language:changed', lang),

  // ===== 下载 / 更新 =====
  startDownload: (url, filename) => ipcRenderer.invoke('download:start', { url, filename }),
  onDownloadProgress: (callback) => {
    const listener = (_e, data) => callback(data)
    ipcRenderer.on('download:progress', listener)
    return () => ipcRenderer.removeListener('download:progress', listener)
  },
  installAndRestart: (installerPath) =>
    ipcRenderer.invoke('update:installAndRestart', installerPath),

  // ===== 文档导出 =====
  readLocalImageForExport: (filePath) => ipcRenderer.invoke('export:readLocalImage', filePath),
  exportSaveFile: (payload) => ipcRenderer.invoke('export:saveFile', payload),
  exportPdf: (payload) => ipcRenderer.invoke('export:pdf', payload),
  exportPng: (payload) => ipcRenderer.invoke('export:png', payload),

  // ===== 全局搜索 =====
  searchFiles: (root, query) => ipcRenderer.invoke('search:files', root, query),

  // ===== 窗口控制（Windows frameless） =====
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onWindowMaximizedChange: (callback) => {
    const listener = (_e, maximized) => callback(maximized)
    ipcRenderer.on('window:maximized-changed', listener)
    return () => ipcRenderer.removeListener('window:maximized-changed', listener)
  },
})
