# MarkEdit · 码记

> 一款跨平台桌面端 Markdown 编辑器：Typora 式所见即所得 + CodeMirror 6 源码编辑，内置多格式导出、本地插件扩展与安全的自动更新。

![Electron](https://img.shields.io/badge/Electron-42-blue) ![React](https://img.shields.io/badge/React-19-61dafb) ![TipTap](https://img.shields.io/badge/TipTap-v3-68d391) ![CodeMirror](https://img.shields.io/badge/CodeMirror-6-c27f0e) ![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178c6) ![Vite](https://img.shields.io/badge/Vite-8-646cff) ![License](https://img.shields.io/badge/License-MIT-green)

---

## 功能特性

### 双编辑模式

- **所见即所得（默认）**：基于 TipTap v3 / ProseMirror 的 Typora 式富文本编辑，支持表格浮层工具栏、任务列表、图片直显、标题与侧栏大纲；经 mdast 双向桥转换，Frontmatter、原始 HTML、脚注、引用定义等复杂语法以 `rawMarkdown` 原子块无损保留。
- **源码模式**：基于 CodeMirror 6，支持多光标编辑、矩形列选择、Markdown 与多语言代码高亮，适合精细控制源码。
- **一键切换**：`Ctrl+/` 在所见即所得与源码模式间切换；非 Markdown 文件自动锁定源码模式。
- **统一内容刷出**：保存、重命名、关闭与导出前均通过 `flushEditorContentToTab` 从当前活动内核刷出最新内容，不直接依赖具体编辑器实例。

### 多格式导出

- 顶部 **文件 → 导出** 子菜单与命令面板（`Ctrl/Cmd+Shift+P`）支持 4 种格式，仅对 Markdown 文档可用：
  - **PDF**：导出前弹出设置窗，可配置纸张（A4 / Letter / Legal / A3 / A5）、纵向 / 横向、边距预设（标准 / 窄 / 宽 / 无）、页眉与页码、强制浅色打印，并自动记住上次设置。
  - **HTML**：离线自包含网页，内联编辑器主题、代码高亮样式与主题字体，受控将工作区内相对路径图片内联为 `data:` URI，带受限 CSP。
  - **Word（`.docx`）**：按需懒加载 `docx` 引擎，保留标题、行内样式、有序 / 无序 / 任务列表、引用、代码块、GFM 表格、安全链接与真实嵌入的本地图片。
  - **纯文本（`.txt`）**：基于 mdast 剥离 Markdown 语法，输出干净文本。
- **安全隔离渲染**：PDF 由无 JavaScript 的隐藏离屏窗口渲染，使用独立非持久化 session 并拦截任意本地协议子资源请求；全部导出经主进程路径校验后原子写盘。

### 界面与主题

- **Crisp Studio 视觉体系**：单行合并顶栏、浮起纸面画布、紧凑状态栏与统一 5 级圆角 / hairline 边框，全套主题弱文本与注释对比度达到 WCAG AA。
- **7 套编辑器主题**：Crisp Studio（清冽画室，默认）、Studio Dark（曜石暗室）、Ember（暖曦焦橙）、Ember Dark（焦橙暗夜）、Nordic（北欧冰蓝）、Tokyo Night（东京之夜）、Paper Ink（素笺松烟）。
- **8 种代码高亮主题**：切换编辑器主题时联动默认高亮主题，可单独调整，用于预览与导出。
- **「折墨 M」品牌图标**：自绘多尺寸应用图标与界面品牌标识。
- **中英文界面切换**：完整双语菜单、命令面板与提示文案。
- **字体与字号**：6 套 UI / 等宽字体预设，字号 10–24px 可在设置中调整（源码模式支持 `Ctrl+滚轮` 快捷缩放）。

### 编辑体验

- **文件树与大纲**：递归展开、懒加载、双击重命名、右键删除（系统回收站）、垂直缩进导轨；侧栏切换文件树 / 标题大纲，点击大纲跳转对应标题。
- **多标签页**：脏状态实时指示、标签切换、关闭前校验。
- **自动保存**：默认开启 2 秒防抖自动写盘，可在设置中关闭或调整间隔。
- **浮动格式工具栏**：选中文本后在所见即所得与源码模式均提供格式工具栏（加粗 / 斜体 / 删除线 / 行内代码 / 链接 / 标题 / 列表 / 引用 / 分割线等）。
- **图片拖入 / 粘贴**：自动写入工作区 `assets/images/`（带缩略图）并以相对路径渲染，支持图片拖放与剪贴板粘贴。
- **状态栏**：实时显示行数、词数（中文按字计）、字符数、保存状态、当前编辑模式、语言与字号。
- **命令面板**：`Ctrl/Cmd+Shift+P` 调出，覆盖文件、编辑、视图、主题、语言、导出等命令。
- **统一右键菜单**：所见即所得与源码模式均支持 Markdown 语法插入与插件扩展项。
- **首页**：最近打开的文件 / 文件夹、新建与打开入口。

### 文件与搜索

- **文件系统**：拖拽文件 / 文件夹到窗口打开；拖拽到可执行文件冷 / 热启动；单实例锁与二次启动参数路由；启动记忆恢复左侧目录与最近文件。
- **新建文件**：菜单「新建」创建虚拟 untitled 标签，首次保存走另存为；文件树「+」支持先命名再落盘。
- **全局搜索**：`Ctrl+Shift+F` 跨文件全文搜索，主进程维护按 64MB 预算计费的内存索引，使用 4096-bit 二元组 Bloom 预筛 + 精确匹配定位行号与行内容；输入变更时取消在途请求并即时失效。
- **跨平台路径**：Windows / macOS 大小写不敏感冲突检测，Linux 保持大小写敏感；符号链接按真实路径校验并拒绝逃逸。
- **CRLF 保真**：打开与保存保持原换行符风格，避免误标脏与行尾污染。

### 插件系统

- **PluginRegistry**：统一注册代码语言、Markdown 渲染管线（remark / rehype）、右键菜单项与快捷键扩展。
- **双模式统一编辑 API**：`window.markeditAPI.editor` 提供模式无关的文本、选区、标题、格式、列表、链接 / 图片插入与撤销重做能力，在所见即所得与源码模式下行为一致。
- **外置插件热加载**：通过自定义协议 `markedit://plugins/` 加载用户数据目录下的本地插件；仓库内 `plugins/` 与 `examples/plugins/` 提供 `hello-world`、`md-syntax` 示例。

### 应用内自动更新

- 基于 GitHub Releases 检测新版本，在「关于」对话框与右下角提示条展示下载进度；下载失败时可直接重试下载而无需重新检查版本。
- 主进程通过 Electron `net.request({ redirect: 'manual' })`（继承系统代理）逐跳同步校验重定向白名单（最多 5 跳），独立 `.part` 流式写盘、512MB 上限、原子替换并登记可信安装包。
- 安装前由主进程强制确认未保存文档，确认后在 Windows 上静默安装并重启。

### 安全与桌面集成

- **分层信任模型**：信任根（打开的文件夹）+ 单文件能力；所有写入、新建、改名、删除、图片与导出 IPC 均经 `assertTrustedSender` 与真实路径 canonical 校验。
- **敏感目录保护**：磁盘根、用户主目录、`userData`、`pluginsDir`、`appPath` 等路径一律拒绝写入；删除统一走 `shell.trashItem`。
- **协议与内容安全**：`markedit://` 自定义协议精确校验入口与资源路径；拦截 `javascript:` / `vbscript:` 等危险链接与图片协议；WYSIWYG 不静默丢弃无法映射的 Markdown 语法。
- **跨平台桌面体验**：Windows 无边框自绘标题栏与窗口控制，原子写盘、重命名退避重试，preload 保持 CommonJS 以兼容沙箱。

---

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面框架 | Electron 42 |
| UI 框架 | React 19 + TypeScript 6 |
| 所见即所得内核 | TipTap v3（ProseMirror）、mdast 双向桥 |
| 源码编辑内核 | CodeMirror 6（原生多光标、Lezer 语法高亮） |
| Markdown 管线 | unified（`remark-parse` / `remark-gfm` / `remark-rehype` / `rehype-highlight` / `rehype-slug` / `remark-stringify`） |
| 样式 | Tailwind CSS 4 + CSS 变量主题系统 |
| 状态管理 | Zustand 5（persist 持久化设置） |
| 文档导出 | `docx`（按需懒加载 chunk）、自研离线 HTML / 纯文本构建、Electron `printToPDF` |
| 构建与打包 | Vite 8 + electron-builder 26 |
| 测试与检查 | Node 原生测试运行器（`node --test`）、ESLint、`tsc -b` |
| 字体 | Sora / Noto Sans SC / JetBrains Mono 等 6 套预设字体组合 |

---

## 目录结构

```
editor-app/
├── build/                  # 应用图标（多尺寸 ICO / PNG）
├── electron/
│   ├── main.js             # 主进程：协议、IPC、搜索索引、更新、导出与安全边界
│   └── preload.cjs         # CommonJS preload 桥
├── plugins/                # 开发期外置插件（hello-world / md-syntax）
├── examples/plugins/       # 外置插件参考示例
├── scripts/                # 发版版本推算脚本
├── src/
│   ├── main.tsx            # React 入口、window.markeditAPI 注入
│   ├── App.tsx
│   ├── index.css           # Tailwind + 设计系统与 CSS 变量
│   ├── components/
│   │   ├── Editor/         # TipTap / CM6 双内核、格式栏、图片处理
│   │   ├── Preview/        # Markdown 预览组件（兼容保留）
│   │   ├── FileTree/       # 文件树与大纲（TocView）
│   │   ├── Search/         # 全局搜索面板
│   │   ├── Home/           # 首页（最近文件 / 文件夹）
│   │   ├── Common/         # 通用弹层、Toast、更新提示
│   │   ├── Layout/         # 应用布局、标题栏、命令面板
│   │   ├── Settings/       # 设置、ExportPdfDialog、插件管理、关于
│   │   └── ContextMenu/    # 通用右键菜单
│   ├── lib/
│   │   ├── export/         # PDF / HTML / DOCX / TXT 导出构建与服务
│   │   └── ...             # 双内核适配、wysiwygMarkdown、命令、主题、i18n、插件注册表等
│   ├── plugins/            # 内置插件注册入口
│   ├── stores/             # Zustand 状态（工作区、编辑器、更新等）
│   └── types/              # Electron API 与全局类型声明
├── tests/                  # Node 原生单元测试套件
├── .github/workflows/      # PR CI 与自动发布流水线
├── index.html
├── package.json
├── vite.config.ts
└── tsconfig.json
```

---

## 开始使用

### 开发模式

```bash
# 安装依赖（Node 24）
npm install

# 启动开发模式（Vite + Electron 并行启动）
npm run dev

# 仅构建前端
npm run build

# 类型检查 + 生产构建（合入前必跑）
npm run build:check

# 打包安装程序（Windows NSIS / macOS DMG / Linux AppImage）
npm run dist
```

### 测试与检查

```bash
# 全量单元测试
node --test tests/*.test.mjs

# 主进程语法检查（与 CI 门禁一致）
node --check electron/main.js && node --check electron/preload.cjs

# 静态检查指定文件
npx eslint <files>
```

### 产物

```
release/
├── win-unpacked/
│   └── MarkEdit · 码记.exe            # 免安装（绿色）可执行文件
└── MarkEdit.Setup.<version>.exe      # NSIS 安装程序
```

---

## 开发说明

### 关键设计决策

- **双内核适配层**：Markdown 默认 `'wysiwyg'`（TipTap v3），`Ctrl+/` 切 `'source'`（CM6）；非 Markdown 文件锁定源码模式。保存、关闭与导出统一经 `flushEditorContentToTab` 刷出内容。
- **无损 Markdown 保真**：WYSIWYG 通过 mdast 双向桥与 `rawMarkdown` 原子块保留 Frontmatter、原始 HTML、脚注、引用定义等无法安全结构化的语法。
- **首屏分包**：TipTap / markdown-engine / `docx` / 代码语言包均为按需懒加载 chunk，入口不静态引入重引擎，`vite.config.ts` 显式维护分包组优先级。
- **自定义协议 `markedit://`**：解决 Vite ESM + `file://` 的 CORS / MIME 问题，并精确限制可访问的应用与插件资源。
- **Preload 使用 CommonJS**：`electron/preload.cjs` 保持 `.cjs` 以免沙箱环境下 ESM 加载不稳定。
- **Zustand persist**：`partialize` 持久化主题、语言、字号等用户设置；`viewMode` 不持久化，默认 `'wysiwyg'`。
- **写盘竞态与原子写**：工作区文档保存前快照内容并在落盘后比对标记干净；更新安装包与导出文件采用独立临时 `.part` 文件 + 原子替换（Windows 下遇占用自动退避重试）。
- **插件系统**：`PluginRegistry` 单例管理渲染管线、语言、右键菜单与快捷键；第三方插件通过 `window.markeditAPI.editor` 以模式无关方式操作活动编辑器。
- **版本与发布**：版本号以 Git Tag（`v*.*.*`）为唯一真相来源，由 GitHub Actions 完成 PR 校验与 Tag 驱动发布。

---

## License

MIT
