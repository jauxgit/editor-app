export type Lang = 'en' | 'zh'

type Params = Record<string, string | number>

const messages: Record<Lang, Record<string, string>> = {
  en: {
    // Menu
    'menu.file': 'File',
    'menu.edit': 'Edit',
    'menu.view': 'View',
    'menu.newFile': 'New File',
    'menu.openFile': 'Open File...',
    'menu.openFolder': 'Open Folder...',
    'menu.save': 'Save',
    'menu.closeTab': 'Close Tab',
    'menu.exit': 'Exit',

    // Confirm dialogs
    'confirm.unsavedTitle': 'Unsaved Changes',
    'confirm.unsavedMessage': 'Save changes to "{name}" before closing?',
    'confirm.save': 'Save',
    'confirm.discard': "Don't Save",
    'confirm.cancel': 'Cancel',
    'menu.undo': 'Undo',
    'menu.redo': 'Redo',
    'menu.cut': 'Cut',
    'menu.copy': 'Copy',
    'menu.paste': 'Paste',
    'menu.selectAll': 'Select All',
    'menu.find': 'Find',
    'menu.replace': 'Replace',
    'menu.toggleFileTree': 'Toggle File Tree',
    'menu.sourceMode': 'Source Mode',
    'menu.previewMode': 'Preview Mode',
    'menu.splitMode': 'Split Mode',
    'menu.toggleTheme': 'Toggle Theme',
    'menu.commandPalette': 'Command Palette',
    'menu.help': 'Help',
    'menu.settings': 'Settings...',
    'menu.pluginManager': 'Plugin Manager',
    'menu.about': 'About MarkEdit · 码记',
    'menu.toggleDevTools': 'Toggle DevTools',
    'menu.zoomIn': 'Zoom In',
    'menu.zoomOut': 'Zoom Out',
    'menu.resetZoom': 'Reset Zoom',
    'menu.quit': 'Quit',

    // File dialog filters
    'dialog.markdown': 'Markdown',
    'dialog.allFiles': 'All Files',

    // Toolbar
    'toolbar.toggleFileTree': 'Toggle File Tree',
    'toolbar.source': 'Source',
    'toolbar.preview': 'Preview',
    'toolbar.split': 'Split',
    'toolbar.noFolderOpen': 'No folder open',

    // Status bar
    'status.lines': '{n} lines',
    'status.words': '{n} words',
    'status.chars': '{n} chars',
    'status.noFile': '—',
    'status.utf8': 'UTF-8',
    'status.markdown': 'Markdown',

    // Empty state
    'empty.title': 'Open a file to start',
    'empty.hint': 'Mod+O Open File  |  Mod+Shift+O Open Folder',

    // Brand & Window
    'brand.name': 'MarkEdit',
    'window.minimize': 'Minimize',
    'window.maximize': 'Maximize',
    'window.restore': 'Restore',
    'window.close': 'Close',
    'toolbar.themeCycleTooltip': '{name} — click to cycle',
    'cmdPalette.clearSearch': 'Clear search',
    'toast.dismiss': 'Dismiss notification',
    'code.copy': 'Copy code',

    // Format Toolbar
    'format.bold': 'Bold ({shortcut})',
    'format.italic': 'Italic ({shortcut})',
    'format.inlineCode': 'Inline Code',
    'format.link': 'Link',
    'format.heading': 'Heading (cycle)',
    'format.unorderedList': 'Unordered List',
    'format.orderedList': 'Ordered List',
    'format.taskList': 'Task List',
    'format.blockquote': 'Blockquote',
    'format.hr': 'Horizontal Rule',
    'format.linkPlaceholder': 'https://',
    'format.linkAriaLabel': 'Link URL',
    'format.confirmLink': 'Confirm',
    'format.cancelLink': 'Cancel',

    // File tree
    'fileTree.title': 'Files',
    'fileTree.empty': 'Empty folder',
    'fileTree.hint': 'Open a folder to start',
    'fileTree.addFile': 'New File',
    'fileTree.newFilePlaceholder': 'filename.md',

    // Sidebar tabs
    'sidebar.tabFiles': 'Files',
    'sidebar.tabOutline': 'Outline',

    // Command palette
    'cmdPalette.placeholder': 'Type a command...',
    'cmdPalette.noResults': 'No matching commands',
    'cmdPalette.navigate': '↑↓ Navigate',
    'cmdPalette.execute': '↵ Execute',
    'cmdPalette.close': 'Esc Close',

    // Command labels
    'cmd.view.source': 'View: Source Mode',
    'cmd.view.preview': 'View: Preview Mode',
    'cmd.view.split': 'View: Split Mode',
    'cmd.view.toggleFileTree': 'View: Toggle File Tree',
    'cmd.view.search': 'View: Toggle Search',
    'cmd.view.toggleTheme': 'View: Toggle Dark/Light Theme',
    'cmd.file.new': 'File: New File',
    'cmd.file.open': 'File: Open File',
    'cmd.file.openFolder': 'File: Open Folder',
    'cmd.file.save': 'File: Save',
    'cmd.plugins.manager': 'Plugins: Manager',

    // Command categories
    'cmd.category.view': 'View',
    'cmd.category.file': 'File',
    'cmd.category.highlight': 'Highlight Theme',
    'cmd.category.editorTheme': 'Editor Theme',
    'cmd.category.font': 'Editor Font',
    'cmd.category.language': 'Language',

    // Language names
    'language.en': 'English',
    'language.zh': '中文',

    // Highlight themes (display names stay English — proper nouns)
    'theme.github-dark': 'GitHub Dark',
    'theme.github': 'GitHub',
    'theme.atom-one-dark': 'Atom One Dark',
    'theme.atom-one-light': 'Atom One Light',
    'theme.monokai': 'Monokai',
    'theme.night-owl': 'Night Owl',
    'theme.github-dark-dimmed': 'GitHub Dark Dimmed',
    'theme.a11y-light': 'A11y Light',

    // Editor theme names
    'editorTheme.warm-light': 'Ember',
    'editorTheme.warm-dark': 'Ember Dark',
    'editorTheme.nord': 'Nordic',
    'editorTheme.tokyo-night': 'Tokyo Night',
    'editorTheme.paper': 'Paper Ink',
    // Editor Fonts
    'editorFont.default': 'Default (Sora + JetBrains Mono)',
    'editorFont.grotesk': 'Space Grotesk + JetBrains Mono',
    'editorFont.fira': 'Inter + Fira Code',
    'editorFont.cascadia': 'Sora + Cascadia Code',
    'editorFont.source': 'Source Sans + Source Code Pro',
    'editorFont.system': 'System UI',
    // TOC / Outline
    'toc.title': 'Outline',
    'toc.empty': 'No headings found',

    // Plugin Manager
    'plugin.title': 'Plugin Manager',
    'plugin.noPlugins': 'No plugins found.',
    'plugin.help': 'Place plugins in the plugins/ directory.',
    'plugin.openDir': 'Open Plugin Directory',
    'plugin.refresh': 'Refresh',
    'plugin.pluginsCount': '{n} plugins, {m} active',

    // Settings
    'settings.title': 'Settings',
    'settings.editor': 'Editor',
    'settings.theme': 'Theme',
    'settings.language': 'Language',
    'settings.fontSize': 'Font Size',
    'settings.font': 'Font',
    'settings.highlightTheme': 'Highlight Theme',
    'settings.autoSave': 'Auto Save',

    // Global search
    'search.title': 'Search',
    'search.placeholder': 'Search files...',
    'search.noFolder': 'Open a folder to search',
    'search.searching': 'Searching...',
    'search.noResults': 'No results found',
    'search.resultsCount': '{n} results',

    // Drag and drop
    'drag.trust.title': 'Trust Folder',
    'drag.trust.message': 'Do you trust this folder and allow MarkEdit to read all files within it?\n\n{folder}',

    // About
    'about.description': 'A desktop Markdown editor that blends Sublime Text\'s multi-cursor power with Obsidian\'s rich content rendering. Built for notes, code, and everything in between.',
    'about.author': 'Developer & Designer',
    'about.close': 'Close',
    'about.checkUpdate': 'Check for Updates',
    'about.checking': 'Checking...',
    'about.latest': 'Already up to date (v{version})',
    'about.updateAvailable': 'New version v{latest} available',
    'about.download': 'Download',
    'about.checkFailed': 'Check failed, please try again',
    'about.downloading': 'Downloading... {percent}%',
    'about.downloadComplete': 'Download complete',
    'about.restartToUpdate': 'Restart to Update',
    'about.openFile': 'Open File',
  },
  zh: {
    'menu.file': '文件',
    'menu.edit': '编辑',
    'menu.view': '查看',
    'menu.newFile': '新建文件',
    'menu.openFile': '打开文件...',
    'menu.openFolder': '打开文件夹...',
    'menu.save': '保存',
    'menu.closeTab': '关闭标签',
    'menu.exit': '退出',

    // Confirm dialogs
    'confirm.unsavedTitle': '未保存的更改',
    'confirm.unsavedMessage': '关闭前是否保存 "{name}" 的更改？',
    'confirm.save': '保存',
    'confirm.discard': '不保存',
    'confirm.cancel': '取消',
    'menu.undo': '撤销',
    'menu.redo': '重做',
    'menu.cut': '剪切',
    'menu.copy': '复制',
    'menu.paste': '粘贴',
    'menu.selectAll': '全选',
    'menu.find': '查找',
    'menu.replace': '替换',
    'menu.toggleFileTree': '切换文件树',
    'menu.sourceMode': '源码模式',
    'menu.previewMode': '预览模式',
    'menu.splitMode': '分屏模式',
    'menu.toggleTheme': '切换主题',
    'menu.commandPalette': '命令面板',
    'menu.help': '帮助',
    'menu.settings': '设置...',
    'menu.pluginManager': '插件管理',
    'menu.about': '关于 MarkEdit · 码记',
    'menu.toggleDevTools': '开发者工具',
    'menu.zoomIn': '放大',
    'menu.zoomOut': '缩小',
    'menu.resetZoom': '重置缩放',
    'menu.quit': '退出',

    'dialog.markdown': 'Markdown',
    'dialog.allFiles': '所有文件',

    'toolbar.toggleFileTree': '切换文件树',
    'toolbar.source': '源码',
    'toolbar.preview': '预览',
    'toolbar.split': '分屏',
    'toolbar.noFolderOpen': '未打开文件夹',

    'status.lines': '{n} 行',
    'status.words': '{n} 词',
    'status.chars': '{n} 字',
    'status.noFile': '—',
    'status.utf8': 'UTF-8',
    'status.markdown': 'Markdown',

    'empty.title': '打开文件开始编辑',
    'empty.hint': 'Mod+O 打开文件  |  Mod+Shift+O 打开文件夹',

    // Brand & Window
    'brand.name': '码记',
    'window.minimize': '最小化',
    'window.maximize': '最大化',
    'window.restore': '还原',
    'window.close': '关闭',
    'toolbar.themeCycleTooltip': '{name} — 点击切换主题',
    'cmdPalette.clearSearch': '清空搜索',
    'toast.dismiss': '关闭通知',
    'code.copy': '复制代码',

    // Format Toolbar
    'format.bold': '加粗 ({shortcut})',
    'format.italic': '斜体 ({shortcut})',
    'format.inlineCode': '行内代码',
    'format.link': '链接',
    'format.heading': '标题（循环级别）',
    'format.unorderedList': '无序列表',
    'format.orderedList': '有序列表',
    'format.taskList': '任务列表',
    'format.blockquote': '引用',
    'format.hr': '分隔线',
    'format.linkPlaceholder': 'https://',
    'format.linkAriaLabel': '链接地址',
    'format.confirmLink': '确定',
    'format.cancelLink': '取消',

    'fileTree.title': '文件',
    'fileTree.empty': '空文件夹',
    'fileTree.hint': '打开文件夹开始',
    'fileTree.addFile': '新建文件',
    'fileTree.newFilePlaceholder': '文件名.md',

    // Sidebar tabs
    'sidebar.tabFiles': '文件',
    'sidebar.tabOutline': '大纲',

    'cmdPalette.placeholder': '输入命令...',
    'cmdPalette.noResults': '无匹配命令',
    'cmdPalette.navigate': '↑↓ 导航',
    'cmdPalette.execute': '↵ 执行',
    'cmdPalette.close': 'Esc 关闭',

    'cmd.view.source': '视图: 源码模式',
    'cmd.view.preview': '视图: 预览模式',
    'cmd.view.split': '视图: 分屏模式',
    'cmd.view.toggleFileTree': '视图: 切换文件树',
    'cmd.view.search': '视图: 切换搜索面板',
    'cmd.view.toggleTheme': '视图: 切换明暗主题',
    'cmd.file.new': '文件: 新建文件',
    'cmd.file.open': '文件: 打开文件',
    'cmd.file.openFolder': '文件: 打开文件夹',
    'cmd.file.save': '文件: 保存',
    'cmd.plugins.manager': '插件: 管理',

    'cmd.category.view': '视图',
    'cmd.category.file': '文件',
    'cmd.category.highlight': '高亮主题',
    'cmd.category.editorTheme': '编辑器主题',
    'cmd.category.font': '编辑器字体',
    'cmd.category.language': '语言',

    'language.en': 'English',
    'language.zh': '中文',

    'theme.github-dark': 'GitHub Dark',
    'theme.github': 'GitHub',
    'theme.atom-one-dark': 'Atom One Dark',
    'theme.atom-one-light': 'Atom One Light',
    'theme.monokai': 'Monokai',
    'theme.night-owl': 'Night Owl',
    'theme.github-dark-dimmed': 'GitHub Dark Dimmed',
    'theme.a11y-light': 'A11y Light',

    // Editor theme names
    'editorTheme.warm-light': '焦橙',
    'editorTheme.warm-dark': '焦橙暗夜',
    'editorTheme.nord': '北欧冰蓝',
    'editorTheme.tokyo-night': '东京之夜',
    'editorTheme.paper': '宣纸墨绿',
    // Editor Fonts
    'editorFont.default': '默认 (Sora + JetBrains Mono)',
    'editorFont.grotesk': 'Space Grotesk + JetBrains Mono',
    'editorFont.fira': 'Inter + Fira Code',
    'editorFont.cascadia': 'Sora + Cascadia Code',
    'editorFont.source': 'Source Sans + Source Code Pro',
    'editorFont.system': '系统默认',
    // TOC / Outline
    'toc.title': '目录',
    'toc.empty': '未找到标题',

    // Plugin Manager
    'plugin.title': '插件管理',
    'plugin.noPlugins': '未找到插件。',
    'plugin.help': '将插件放在 plugins/ 目录下。',
    'plugin.openDir': '打开插件目录',
    'plugin.refresh': '重新扫描',
    'plugin.pluginsCount': '{n} 个插件，{m} 个已启用',

    // Settings
    'settings.title': '设置',
    'settings.editor': '编辑器',
    'settings.theme': '主题',
    'settings.language': '语言',
    'settings.fontSize': '字号',
    'settings.font': '字体',
    'settings.highlightTheme': '高亮主题',
    'settings.autoSave': '自动保存',

    // Global search
    'search.title': '搜索',
    'search.placeholder': '搜索文件...',
    'search.noFolder': '打开文件夹以搜索',
    'search.searching': '搜索中...',
    'search.noResults': '未找到结果',
    'search.resultsCount': '共 {n} 个结果',

    // Drag and drop
    'drag.trust.title': '信任文件夹',
    'drag.trust.message': '是否信任此文件夹并允许 MarkEdit 读取其中的所有文件？\n\n{folder}',

    // About
    'about.description': '一款融合 Sublime Text 多光标编辑与 Obsidian 富内容渲染的桌面 Markdown 编辑器。专为笔记、代码和混合编辑而设计。',
    'about.author': '开发者与设计师',
    'about.close': '关闭',
    'about.checkUpdate': '检查更新',
    'about.checking': '正在检查...',
    'about.latest': '已是最新版本 (v{version})',
    'about.updateAvailable': '发现新版本 v{latest}',
    'about.download': '下载',
    'about.checkFailed': '检查失败，请重试',
    'about.downloading': '正在下载... {percent}%',
    'about.downloadComplete': '下载完成',
    'about.restartToUpdate': '重启以更新',
    'about.openFile': '打开文件',
  },
}


Object.assign(messages.en, {
  'home.title': 'Welcome to MarkEdit',
  'home.subtitle': 'Open a workspace, continue a recent document, or create a new Markdown note.',
  'home.openFolder': 'Open Folder',
  'home.openFolderDesc': 'Use a local folder as your workspace.',
  'home.openFile': 'Open File',
  'home.openFileDesc': 'Open one Markdown or code file.',
  'home.newDocument': 'New Document',
  'home.newDocumentDesc': 'Create a file in the workspace or an untitled tab.',
  'home.commandPalette': 'Command Palette',
  'home.commandPaletteDesc': 'Find every action by name.',
  'home.recentFiles': 'Recent Files',
  'home.recentFolders': 'Recent Folders',
  'home.noRecentFiles': 'No recent files yet.',
  'home.noRecentFolders': 'No recent folders yet.',
  'drag.dropFile': 'Drop to open file',
  'drag.dropFolder': 'Drop to open folder',
  'drag.dropMixed': 'Drop to open files and folders',
  'drag.dropHint': 'Files open as tabs. Folders become the workspace after confirmation.',
  'status.unsaved': 'Unsaved',
  'status.saving': 'Saving...',
  'status.saved': 'Saved',
  'status.savedJustNow': 'Saved just now',
  'status.autoSaveOff': 'Auto-save off',
  'status.saveError': 'Save failed',
  'toast.saveSuccess': 'Saved',
  'toast.saveFailed': 'Save failed',
  'toast.autoSaveSuccess': 'Auto-saved',
  'toast.autoSaveFailed': 'Auto-save failed',
  'toast.fileOpened': 'File opened',
  'toast.fileOpenFailed': 'Failed to open file',
  'toast.folderOpened': 'Folder opened',
  'toast.folderOpenFailed': 'Failed to open folder',
  'toast.fileCreated': 'File created',
  'toast.untitledCreated': 'Untitled document created',
  'toast.fileCreateFailed': 'Failed to create file',
  'toast.noActiveFile': 'No active file',
  'toast.fileDeleted': 'File deleted',
  'toast.folderDeleted': 'Folder deleted',
  'toast.deleteFailed': 'Delete failed',
  'toast.renamed': 'Renamed',
  'toast.renameFailed': 'Rename failed',
  'toast.fileTreeRefreshed': 'File tree refreshed',
  'toast.invalidFileName': 'Invalid file name',
  'toast.fileNameExists': '"{name}" already exists',
  'toast.updateAvailable': 'Update available: v{version}',
  'toast.updateAvailableDetail': 'A new version of MarkEdit is ready to download.',
  'toast.updateDownload': 'Download',
  'toast.updateLater': 'Later',
  'toast.updateDownloading': 'Downloading update... {percent}%',
  'toast.updateReady': 'Update ready',
  'toast.updateReadyDetail': 'v{version} downloaded. Restart to install silently.',
  'toast.updateRestart': 'Restart & Update',
  'toast.updateFailed': 'Update failed',
  'toast.updateFailedDetail': 'Could not check or download the update. Try again later.',
  'confirm.deleteFile': 'Delete file "{name}"? This cannot be undone.',
  'confirm.deleteFolder': 'Delete folder "{name}" and all contents? This cannot be undone.',
  'fileTree.rename': 'Rename',
  'fileTree.delete': 'Delete',
  'fileTree.deleteFolder': 'Delete Folder',
  'fileTree.refresh': 'Refresh',
  'fileTree.collapseAll': 'Collapse All',
  'settings.autoSaveDelay': 'Auto-save delay',
  'cmd.settings.open': 'Settings: Open Settings',
  'cmd.settings.autoSaveOn': 'Settings: Turn Auto-save On',
  'cmd.settings.autoSaveOff': 'Settings: Turn Auto-save Off',
  'cmd.file.closeTab': 'File: Close Current Tab',
  'cmd.tabs.next': 'Tabs: Next Tab',
  'cmd.tabs.previous': 'Tabs: Previous Tab',
  'cmd.editor.increaseFontSize': 'Editor: Increase Font Size',
  'cmd.editor.decreaseFontSize': 'Editor: Decrease Font Size',
  'cmd.editor.resetFontSize': 'Editor: Reset Font Size',
  'cmd.category.settings': 'Settings',
  'cmd.category.tabs': 'Tabs',
  'cmd.category.editor': 'Editor',
  'cmd.category.plugins': 'Plugins',
  'cmd.disabled.noActiveFile': 'Open a file first',
  'cmd.disabled.needMultipleTabs': 'Open at least two tabs',
})

Object.assign(messages.zh, {
  'home.title': '欢迎使用 MarkEdit',
  'home.subtitle': '打开工作区、继续最近文档，或创建新的 Markdown 笔记。',
  'home.openFolder': '打开文件夹',
  'home.openFolderDesc': '将本地文件夹作为工作区。',
  'home.openFile': '打开文件',
  'home.openFileDesc': '打开单个 Markdown 或代码文件。',
  'home.newDocument': '新建文档',
  'home.newDocumentDesc': '在工作区创建文件，或新建未命名标签。',
  'home.commandPalette': '命令面板',
  'home.commandPaletteDesc': '按名称查找所有操作。',
  'home.recentFiles': '最近文件',
  'home.recentFolders': '最近文件夹',
  'home.noRecentFiles': '还没有最近文件。',
  'home.noRecentFolders': '还没有最近文件夹。',
  'drag.dropFile': '拖放以打开文件',
  'drag.dropFolder': '拖放以打开文件夹',
  'drag.dropMixed': '拖放以打开文件和文件夹',
  'drag.dropHint': '文件会作为标签打开；文件夹确认后成为工作区。',
  'status.unsaved': '未保存',
  'status.saving': '保存中...',
  'status.saved': '已保存',
  'status.savedJustNow': '刚刚保存',
  'status.autoSaveOff': '自动保存已关闭',
  'status.saveError': '保存失败',
  'toast.saveSuccess': '已保存',
  'toast.saveFailed': '保存失败',
  'toast.autoSaveSuccess': '已自动保存',
  'toast.autoSaveFailed': '自动保存失败',
  'toast.fileOpened': '文件已打开',
  'toast.fileOpenFailed': '打开文件失败',
  'toast.folderOpened': '文件夹已打开',
  'toast.folderOpenFailed': '打开文件夹失败',
  'toast.fileCreated': '文件已创建',
  'toast.untitledCreated': '已创建未命名文档',
  'toast.fileCreateFailed': '创建文件失败',
  'toast.noActiveFile': '没有活动文件',
  'toast.fileDeleted': '文件已删除',
  'toast.folderDeleted': '文件夹已删除',
  'toast.deleteFailed': '删除失败',
  'toast.renamed': '已重命名',
  'toast.renameFailed': '重命名失败',
  'toast.fileTreeRefreshed': '文件树已刷新',
  'toast.invalidFileName': '文件名无效',
  'toast.fileNameExists': '「{name}」已存在',
  'toast.updateAvailable': '发现新版本：v{version}',
  'toast.updateAvailableDetail': 'MarkEdit 有可用更新，可立即下载。',
  'toast.updateDownload': '下载更新',
  'toast.updateLater': '稍后',
  'toast.updateDownloading': '正在下载更新... {percent}%',
  'toast.updateReady': '更新已就绪',
  'toast.updateReadyDetail': 'v{version} 已下载完成，重启后将静默安装。',
  'toast.updateRestart': '重启并更新',
  'toast.updateFailed': '更新失败',
  'toast.updateFailedDetail': '检查或下载更新失败，请稍后重试。',
  'confirm.deleteFile': '删除文件“{name}”？此操作不可撤销。',
  'confirm.deleteFolder': '删除文件夹“{name}”及其中全部内容？此操作不可撤销。',
  'fileTree.rename': '重命名',
  'fileTree.delete': '删除',
  'fileTree.deleteFolder': '删除文件夹',
  'fileTree.refresh': '刷新',
  'fileTree.collapseAll': '全部折叠',
  'settings.autoSaveDelay': '自动保存延迟',
  'cmd.settings.open': '设置：打开设置',
  'cmd.settings.autoSaveOn': '设置：开启自动保存',
  'cmd.settings.autoSaveOff': '设置：关闭自动保存',
  'cmd.file.closeTab': '文件：关闭当前标签',
  'cmd.tabs.next': '标签：下一个标签',
  'cmd.tabs.previous': '标签：上一个标签',
  'cmd.editor.increaseFontSize': '编辑器：增大字号',
  'cmd.editor.decreaseFontSize': '编辑器：减小字号',
  'cmd.editor.resetFontSize': '编辑器：重置字号',
  'cmd.category.settings': '设置',
  'cmd.category.tabs': '标签',
  'cmd.category.editor': '编辑器',
  'cmd.category.plugins': '插件',
  'cmd.disabled.noActiveFile': '请先打开文件',
  'cmd.disabled.needMultipleTabs': '至少需要两个标签',
})

/** Detect macOS platform for shortcut display */
export function isMacPlatform(platform?: string): boolean {
  const p =
    platform ??
    (typeof window !== 'undefined' ? window.electronAPI?.platform : undefined) ??
    (typeof navigator !== 'undefined' ? navigator.platform : '')
  return /darwin|mac/i.test(p || '')
}

/** Format shortcut string (`Mod`/`Ctrl`/`Cmd`) for current platform */
export function formatShortcut(shortcut: string, platform?: string): string {
  if (!shortcut) return ''
  const mac = isMacPlatform(platform)
  return shortcut.replace(/\b(Mod|Cmd|Ctrl)\b/gi, mac ? 'Cmd' : 'Ctrl')
}

/** Direct lookup (for non-React contexts like Electron main process) */
export function translate(lang: Lang, key: string, params?: Params): string {
  let text = messages[lang]?.[key] ?? key
  if (key === 'empty.hint') {
    text = formatShortcut(text)
  }
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(`{${k}}`, String(v))
    }
  }
  return text
}

/** Export for Electron main process — a plain object it can import */
export { messages }

/** React hook: returns a t() function bound to the current language */
import { useEditorStore } from '../stores/editorStore'

export function useT() {
  const lang = useEditorStore(s => s.language)
  return (key: string, params?: Params) => translate(lang, key, params)
}
