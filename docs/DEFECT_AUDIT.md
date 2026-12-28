# MarkEdit · 码记（v1.7.0）软件缺陷盘点与修复方案

> 盘点基准：分支 `master`（commit `081e2ff`，版本 `1.7.0`）  
> 缺陷总计：**41 项**（P0：3 项 / P1：9 项 / P2：20 项 / P3：9 项）

---

## 一、总览与分批修复计划

| 级别 | 数量 | 定义 | 修复批次 | 当前状态 |
| --- | ---: | --- | --- | --- |
| **P0** | 3 | 安全信任边界突破、任意执行/越界写入或路径穿越 | 第 1 批 | 已完成（`2d50d68`） |
| **P1** | 9 | 数据丢失、覆盖已有文件、桌面端核心功能彻底失效或交互阻断 | 第 1 批 | 已完成（`2d50d68`） |
| **P2** | 20 | 重要功能残缺、错误路径、性能/内存泄漏、布局与无障碍缺陷 | 第 2 批 | 已完成（`c9d26cb`） |
| **P3** | 9 | 跨平台细节、工程依赖声明、废弃文件清理与文档/i18n 一致性 | 第 3 批 | 已完成（`9785422`） |

---

## 二、P0：安全与信任边界缺陷（3 项）

### P0-1：`update:installAndRestart` 允许执行任意本地可执行文件，`download:start` 缺少来源与流式写盘校验
- **位置**：`electron/main.js:746-856`
- **现象与触发路径**：
  1. `update:installAndRestart` 仅检查 `existsSync(installerPath)` 即直接 `spawn(installerPath, ...)`，未校验路径位于 `userData/updates` 目录内，存在本地任意命令执行（RCE）风险。
  2. `download:start` 对入参 `url` 无协议/域名白名单校验，且将整个安装包全量缓存至内存 `chunks` + `Buffer.alloc(totalLength)`，存在双倍内存峰值与无上限 OOM 风险。
- **修复方案**：
  1. `download:start` 强制校验 `https:` 协议及 GitHub Release 域名白名单，改为流式写盘（临时文件完成后原子重命名），限制大小上限。
  2. 主进程记录本次可信下载产物路径，`update:installAndRestart` 严格校验目标位于 `updatesDir` 内且为受信任下载文件。
- **状态**：已修复（`2d50d68`）

### P0-2：`image:writeBase64` 未净化 `filename`，存在目录穿越覆盖任意文件风险
- **位置**：`electron/main.js:488-491`
- **现象与触发路径**：直接使用调用方传入的 `filename` 拼接 `join(imagesDir, imageFilename)` 并 `writeFile`，未取 `basename` 或校验 `isPathInside(imagesDir, destPath)`，含 `../` 可写盘至工作区外任意位置。
- **修复方案**：统一由安全哈希 + 白名单图片扩展名生成唯一文件名，独占创建并校验 `isPathInside(imagesDir, destPath)`。
- **状态**：已修复（`2d50d68`）

### P0-3：外置插件共享主渲染上下文且主进程高危文件 IPC 缺乏来源与边界校验
- **位置**：`src/lib/pluginRegistry.ts:249-277`、`electron/preload.cjs:20-31`、`electron/main.js:309-362`
- **现象与触发路径**：外置插件直接通过 `import('markedit://plugins/...')` 在主渲染进程运行，可直接调用主进程未做 `senderFrame` 校验和路径边界校验的 `dir:delete`（`rm -rf`）、`file:delete`、`file:rename`、`file:write` 等 IPC。
- **修复方案**：
  1. 主进程统一校验 IPC `event.senderFrame` 来源（仅允许应用自身入口源）。
  2. 主进程维护受信任工作区根目录集合与已打开文件集合，限制 `file:delete` / `dir:delete` / `file:rename` 仅作用于受信任边界内；删除操作优先使用 `shell.trashItem()` 移入系统回收站而非不可逆 `rm -rf`。
- **状态**：已修复（`2d50d68`）

---

## 三、P1：数据丢失与核心功能阻断缺陷（9 项）

### P1-1：写盘竞态导致保存期间的新编辑被静默吞掉
- **位置**：`src/stores/workspaceStore.ts:195-200`、`src/lib/workspaceActions.ts:224-225`
- **现象与触发路径**：自动保存与手动保存写入磁盘期间若用户继续输入，写完后 `markClean(path)` 直接以当前最新内容覆盖 `savedContent` 并标为干净，导致磁盘旧内容、界面误判已保存。
- **修复方案**：`markClean(path, writtenContent)` 按本次实际写入内容更新 `savedContent`，仅当 `tab.content === writtenContent` 时置 `isDirty = false`，否则保持脏态并重新调度自动保存。
- **状态**：已修复（`2d50d68`）

### P1-2：大小写不敏感文件系统上同名冲突检查失效，会覆盖已有文件
- **位置**：`src/lib/commands.ts:56-60`、`src/lib/workspaceActions.ts:159-163`
- **现象与触发路径**：新建/重命名仅做 `e.name === fileName` 精确比较，Windows/macOS 下新建 `Note.md` 会直接覆盖已有 `note.md`。
- **修复方案**：引入平台感知的大小写归一化冲突检测，并为主进程新建文件提供独占写入标志（`flag: 'wx'`）。
- **状态**：已修复（`2d50d68`）

### P1-3：Electron 42 移除 `File.path`，拖放文件/文件夹打开彻底失效
- **位置**：`src/components/Layout/AppLayout.tsx:320-343`、`electron/preload.cjs`、`package.json:77`
- **现象与触发路径**：Electron 32+ 移除了渲染进程 `File.path`，`preload.cjs` 未暴露 `webUtils.getPathForFile`，导致窗口拖放全部获取 `undefined`。
- **修复方案**：在 `preload.cjs` 暴露 `getPathForFile: (file) => webUtils.getPathForFile(file)`，在拖放处理中统一使用。
- **状态**：已修复（`2d50d68`）

### P1-4：粘贴截图按原始 `File.name`（`image.png`）落盘覆盖已有图片
- **位置**：`electron/main.js:484-491`
- **现象与触发路径**：剪贴板截图常名为 `image.png`，每次粘贴都会覆盖 `assets/images/image.png`，破坏文档中已有图片。
- **修复方案**：与 P0-2 一并修复，始终使用哈希唯一文件名 + 独占写入。
- **状态**：已修复（`2d50d68`）

### P1-5：更新重启未等待安装器拉起且绕过未保存确认
- **位置**：`electron/main.js:840-869`、`src/stores/updateStore.ts`
- **现象与触发路径**：`spawn` 异步 `error` 事件不会进入 `try/catch`，失败时仍退出应用；同时直接置 `__allowClose = true` 绕过脏标签保存确认。
- **修复方案**：触发安装前先执行未保存确认流程；主进程等待子进程 `spawn` 成功事件后再放行关闭并退出，监听 `error` 返回失败原因。
- **状态**：已修复（`2d50d68`）

### P1-6：浮动格式工具栏坐标重复叠加 `domRect` 严重飘移，且插入链接调用 `window.prompt` 失效
- **位置**：`src/components/Editor/EditorWrapper.tsx:145-154`、`src/components/Editor/FormatToolbar.tsx:80,135-146`
- **现象与触发路径**：CM6 `coordsAtPos` 已是视口坐标，却又叠加 `view.dom.getBoundingClientRect()`；同时 Electron 默认禁用 `window.prompt()` 导致插入链接失效。
- **修复方案**：直接使用视口坐标并做四向边界夹紧与顶部翻转、滚动时同步关闭/更新；用内置轻量 URL 输入框替代 `window.prompt`。
- **状态**：已修复（`2d50d68`）

### P1-7：`SearchPanel` 隐藏态常驻 DOM 且仅挂载时抢焦点，打开后无法自动聚焦
- **位置**：`src/components/Layout/AppLayout.tsx:861-878`、`src/components/Search/SearchPanel.tsx:22-26`
- **现象与触发路径**：隐藏时仅 `width: '0px'`，导致挂载即抢占首屏焦点、后续打开搜索面板不聚焦、`Tab` 导航落入不可见控件。
- **修复方案**：隐藏态设置 `inert`/条件渲染，在 `showSearchPanel` 变为 `true` 时显式聚焦并选中搜索框。
- **状态**：已修复（`2d50d68`）

### P1-8：自定义标题栏缺少跨平台适配与窗口状态同步
- **位置**：`electron/main.js:187-194`、`src/components/Layout/TitleBar.tsx:44-52,321-336,410-413`
- **现象与触发路径**：macOS 下 `hiddenInset` 红绿灯遮挡 Logo 与菜单且右侧重复渲染 Windows 按钮；双击最大化错绑在右侧按钮容器；`resize` 同步最大化状态为空实现。
- **修复方案**：`preload` 暴露真实平台与窗口 `maximize`/`unmaximize` 事件；macOS 预留左侧安全区并隐藏右侧自绘按钮；双击逻辑绑定到空白拖拽区。
- **状态**：已修复（`2d50d68`）

### P1-9：右键菜单视口边界计算缺左上界夹紧且无溢出滚动
- **位置**：`src/components/ContextMenu/index.tsx:42-49`
- **现象与触发路径**：仅 `Math.min` 未夹紧最小坐标，窗口较矮或菜单项较多时 `top` 为负值飞出视口且无法滚动。
- **修复方案**：渲染后用真实 `getBoundingClientRect()` 动态定位，`Math.max(8, ...)` 夹紧并加 `max-h-[calc(100vh-16px)] overflow-y-auto`。
- **状态**：已修复（`2d50d68`）

---

## 四、P2：重要功能、性能、布局与无障碍缺陷（20 项）

| 编号 | 缺陷摘要 | 位置 | 修复方案 | 状态 |
| --- | --- | --- | --- | --- |
| **P2-1** | 图片 IPC 返回结构与渲染端约定不一致，桌面端始终回退插入 data URL | `electron/main.js:501`、`src/components/Editor/ImageDropHandler.tsx:36-53`、`src/types/electron.d.ts:40-45` | 统一返回 `{ success, relativePath, thumbnailPath, filename }` 与类型声明 | 已修复（`c9d26cb`） |
| **P2-2** | 预览区无法解析工作区相对图片路径（404） | `src/components/Preview/MarkdownPreview.tsx:188-194`、`electron/main.js:127-133` | 传入文档目录/工作区根，通过受控自定义协议路由重写本地图片 URL | 已修复（`c9d26cb`） |
| **P2-3** | `markedit://` 未 `decodeURIComponent`，含空格/中文路径 404 | `electron/main.js:116-135` | 解码 `url.pathname`（异常返回 400）后再执行 `isPathInside` 校验 | 已修复（`c9d26cb`） |
| **P2-4** | `preload.cjs` IPC 事件监听无注销返回，重挂持续泄漏 | `electron/preload.cjs:44-52,68-70`、`EditorWrapper.tsx:206`、`AppLayout.tsx:395-406` | 所有 `on*` 返回 unsubscribe 函数并在 React cleanup 注销 | 已修复（`c9d26cb`） |
| **P2-5** | 自动更新产物选择硬编码 `.exe`，macOS/Linux 下载错误安装包 | `src/lib/update.ts:39-45` | 按平台/架构筛选 `.exe`/`.dmg`/`.AppImage`，无匹配则引导前往 Release 页 | 已修复（`c9d26cb`） |
| **P2-6** | 打包后外置插件目录位于只读程序目录，与 README 冲突 | `electron/main.js:102-105`、`README.md:59` | 打包模式改用 `join(app.getPath('userData'), 'plugins')` | 已修复（`c9d26cb`） |
| **P2-7** | 软换行正则预处理篡改代码块（每行追加双空格） | `src/lib/markdown.ts:71-74` | 在 remark AST 层仅对段落内文本转换软换行，跳过代码块 | 已修复（`c9d26cb`） |
| **P2-8** | 主题或插件变更销毁重建 `EditorView`，清空撤销栈与选区 | `src/components/Editor/EditorWrapper.tsx:190` | 改用 CM6 `Compartment` 动态 reconfigure 主题与扩展 | 已修复（`c9d26cb`） |
| **P2-9** | 外置插件重载未绕过 ESM URL 缓存，热重载不生效 | `src/lib/pluginRegistry.ts:200-210,257` | 动态 `import` 附带递增 `?v=` 查询参数 | 已修复（`c9d26cb`） |
| **P2-10** | 外置插件加载不调用 `activate`，卸载/重载不调用 `deactivate` | `src/lib/pluginRegistry.ts:69-73,200-210,259-277` | 统一异步激活与卸载生命周期调用 | 已修复（`c9d26cb`） |
| **P2-11** | 无外置右键菜单项时仍拦截原生右键菜单并渲染空浮层 | `src/components/Editor/EditorWrapper.tsx:297-309` | 无自定义项时放行原生菜单或内置基础菜单项 | 已修复（`c9d26cb`） |
| **P2-12** | 刷新文件树未失效 `childrenMap` 子目录缓存 | `src/components/FileTree/FileTree.tsx:422-437` | 刷新时清理缓存并并发重载已展开子目录 | 已修复（`c9d26cb`） |
| **P2-13** | 删除目录时未关闭其下已打开的标签页 | `src/components/FileTree/FileTree.tsx:734-736` | 改为目录前缀匹配，删除前处理脏标签并关闭下属标签 | 已修复（`c9d26cb`） |
| **P2-14** | 全局搜索无请求序号/取消机制，乱序响应覆盖最新结果 | `src/components/Search/SearchPanel.tsx:27-43` | 递增 `requestId` 只接受最新请求结果 | 已修复（`c9d26cb`） |
| **P2-15** | 全局搜索在主进程同步 `readFileSync` 阻塞事件循环 | `electron/main.js:523-546,611-640` | 改用异步 `stat`/`readFile` 并限制并发度 | 已修复（`c9d26cb`） |
| **P2-16** | 分屏滚动同步仅单向且每帧 `rAF` 触发 `AppLayout` 整树重渲染 | `AppLayout.tsx:825-842`、`EditorWrapper.tsx:227-249`、`MarkdownPreview.tsx:78-100` | 改用带防回环锁的 `scroll` 事件与 ref 回调实现双向同步 | 已修复（`c9d26cb`） |
| **P2-17** | 预览代码块 4 个 CSS 变量未定义，亮色主题黑底撕裂且复制按钮低对比 | `src/index.css:202-203,249-259`、`src/lib/editorThemes.ts:36-229` | 在 5 套主题中补全 `--code-block-*`/`--code-header-*` 变量 | 已修复（`c9d26cb`） |
| **P2-18** | 5 套主题 `--text-dim` 对比度仅 2.0–2.6:1，低于 WCAG AA | `src/lib/editorThemes.ts:53,94,135,176,217` | 调优 5 套主题 `--text-dim` 达到 ≥ 4.5:1 对比度 | 已修复（`c9d26cb`） |
| **P2-19** | 命令面板忽略 `disabledReason`/`shortcut` 且缺滚动跟踪；弹窗缺 ARIA/Focus Trap 且 `SettingsDialog` ESC 监听泄漏 | `CommandPalette.tsx:49-56,141-177,252-286`、`SettingsDialog.tsx:35-46,194-213` | 展示快捷键并拦截禁用命令、滚动可见；修 `isOpen` 守卫、语义开关按钮、Focus Trap 与 `:focus-visible` | 已修复（`c9d26cb`） |
| **P2-20** | `ToastContainer` 与 `UpdateToast` 固定定位重叠；窄屏与标签栏溢出适配缺陷 | `ToastContainer.tsx:79`、`UpdateToast.tsx:24`、`AppLayout.tsx:582-655,746-805,883-906` | 统一通知布局避免重叠；窄屏侧栏互斥与最小编辑区保护；标签栏滚轮横向滚动与活动标签滚动可见 | 已修复（`c9d26cb`） |

---

## 五、P3：工程配置、跨平台细节、文档与体验一致性缺陷（9 项）

| 编号 | 缺陷摘要 | 位置 | 修复方案 | 状态 |
| --- | --- | --- | --- | --- |
| **P3-1** | `FileTree` `pathKey` 全平台转小写，Linux 区分大小写路径碰撞 | `src/components/FileTree/FileTree.tsx:14-16` | 仅在大小写不敏感平台（win32/darwin）归一化小写 | 已修复（`9785422`） |
| **P3-2** | 源码直接引用的 `highlight.js` 与 `@types/node` 未在 `package.json` 显式声明 | `package.json`、`src/lib/highlightThemes.ts:1-8`、`tsconfig.node.json` | 显式补齐依赖声明并确保构建稳定 | 已修复（`9785422`） |
| **P3-3** | 废弃目录 `.staging/` 误提交进 Git，`plugins/` 与 `examples/plugins/` 双份分叉 | `.staging/*`、`plugins/`、`examples/plugins/` | 清理废弃 `.staging/`，对齐外置插件示例单一数据源 | 已修复（`9785422`） |
| **P3-4** | `README.md` 产物版本号仍为 `1.6.0`；dev 模式启动参数误把 `.` 当打开目录 | `README.md:141`、`electron/main.js:64-78,285-307` | 同步文档版本号，按 `app.isPackaged` 正确切片并过滤标志参数 | 已修复（`9785422`） |
| **P3-5** | 未同步 `<html lang>`、暗色主题缺 `color-scheme`、`:root` 缺字体兜底 | `index.html:2`、`src/index.css:40-67`、`ThemeProvider.tsx:22-35` | 同步 `lang` 与 `colorScheme`，`:root` 补充默认字体变量 | 已修复（`9785422`） |
| **P3-6** | 首屏全量拉取 9 套 Google Fonts，`editorFonts.ts` 内 `googleFont` 为死字段 | `index.html:11`、`src/lib/editorFonts.ts:5-56` | 按当前所选字体按需加载并完善 Linux CJK 回退栈 | 已修复（`9785422`） |
| **P3-7** | `HomePage` 移动端单列布局保留 `border-l pl-10` 视觉错位 | `src/components/Home/HomePage.tsx:76,143` | 改为响应式边框 `border-t pt-8 md:border-t-0 md:pt-0 md:border-l md:pl-10` | 已修复（`9785422`） |
| **P3-8** | 4 个弹窗关闭退场动画不可达；`TitleBar` 菜单悬停采用 DOM 内联样式突变 | `SettingsDialog.tsx:48`、`PluginManager.tsx:61`、`AboutDialog.tsx:44`、`CommandPalette.tsx:69`、`TitleBar.tsx:371-382` | 清理无效退场动画或实现延后卸载；悬停改用 CSS 类控制 | 已修复（`9785422`） |
| **P3-9** | i18n 硬编码混杂与平台快捷键文案不统一；`FileTree` 空工作区头部按钮未禁用 | `TitleBar.tsx`、`FormatToolbar.tsx`、`SettingsDialog.tsx`、`rehype-code-labels.ts`、`FileTree.tsx`、`i18n.ts` | 全部收敛至 `i18n.ts` 并按平台格式化修饰键；`!root` 禁用树头部工具按钮并改行内操作为 `<button>` | 已修复（`9785422`） |
