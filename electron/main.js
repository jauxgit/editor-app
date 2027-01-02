import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  protocol,
  session,
  shell,
} from 'electron';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  parse,
  relative,
  resolve as resolvePath,
  sep,
} from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Work around Chromium GPU process crashes on some Windows dev environments.
// Must be configured before app is ready.
if (!app.isPackaged) {
  // Disable Chromium sandbox only in dev to avoid GPU process launch failures on
  // some Windows environments. `disable-gpu-sandbox` can make the renderer blank
  // on affected machines, so use the broader dev-only `no-sandbox` fallback.
  app.commandLine.appendSwitch('no-sandbox');
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'markedit',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

// ===== 单实例锁：处理拖拽到 exe 的情况 =====
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    processExternalArgs(commandLine, win);
    if (win.isMinimized()) win.restore();
    win.focus();
  });
}

/**
 * 从命令行参数中提取用户希望打开的文件/文件夹。
 * - 打包：argv = [exe, ...args]
 * - 开发：argv = [electronBin, <入口>, ...args]，入口可能是 `.`、`./`、
 *   `electron/main.js` 或 app.getAppPath()，必须跳过
 * 空值、executable 路径与所有 `-` / `--` 开头的 CLI 标志一律忽略。
 */
function extractExternalArgs(argv, isPackaged, execPath, appPath) {
  if (!Array.isArray(argv)) return [];
  const normalize = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const exec = typeof execPath === 'string' ? execPath : '';
  const execNorm = exec ? normalize(exec) : '';
  const appNorm = typeof appPath === 'string' && appPath ? normalize(appPath) : '';
  const appEntryNorm = appNorm ? `${appNorm}/electron/main.js` : '';
  const result = [];
  let afterDoubleDash = false;
  let skippedDevEntry = false;
  for (const arg of argv.slice(1)) {
    if (typeof arg !== 'string' || !arg.trim()) continue;
    if (!afterDoubleDash && arg === '--') {
      afterDoubleDash = true;
      continue;
    }
    if (!afterDoubleDash && arg.startsWith('-')) continue;
    if (!afterDoubleDash && exec && (arg === exec || normalize(arg) === execNorm)) continue;
    if (!isPackaged && !afterDoubleDash && !skippedDevEntry) {
      const argNorm = normalize(arg);
      const isDevEntry =
        argNorm === '.' ||
        argNorm === 'electron/main.js' ||
        argNorm === './electron/main.js' ||
        (appNorm && (argNorm === appNorm || argNorm === appEntryNorm));
      if (isDevEntry) {
        skippedDevEntry = true;
        continue;
      }
    }
    result.push(arg);
  }
  return result;
}

function processExternalArgs(argv, win) {
  for (const arg of extractExternalArgs(argv, app.isPackaged, process.execPath, app.getAppPath())) {
    if (!existsSync(arg)) continue;
    try {
      const stat = statSync(arg);
      if (stat.isDirectory()) {
        addTrustedRoot(arg);
        win.webContents.send('folder:opened', { path: arg });
      } else if (stat.isFile()) {
        registerTrustedFile(arg);
        const content = readFileSync(arg, 'utf-8');
        win.webContents.send('file:opened', { path: arg, content });
      }
    } catch {
      // Skip binary/unreadable files silently
    }
  }
}

const isDev = !app.isPackaged;

function getElectronDir() {
  if (isDev) {
    return dirname(fileURLToPath(import.meta.url));
  }
  return join(app.getAppPath(), 'electron');
}

function getDistDir() {
  if (isDev) {
    return join(dirname(fileURLToPath(import.meta.url)), '../dist');
  }
  return join(app.getAppPath(), 'dist');
}

const electronDir = getElectronDir();
const distDir = getDistDir();
// 插件目录：dev 时在项目根目录，打包后放在可写的 userData 目录
const pluginsDir = isDev
  ? join(dirname(dirname(fileURLToPath(import.meta.url))), 'plugins')
  : join(app.getPath('userData'), 'plugins');

// 判断 child 是否位于 parent 目录内（或等于 parent）
function isPathWithin(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

// 判断 child 是否真的位于 parent 目录内（避免 plugins-evil 这类同前缀目录绕过）
function isPathInside(parent, child) {
  const rel = relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

// ===== IPC 来源与信任边界 =====

const DEV_RENDERER_ORIGIN = 'http://localhost:5173';
const PROD_RENDERER_HOST = 'app';

function isTrustedSenderUrl(rawUrl, dev) {
  if (typeof rawUrl !== 'string' || rawUrl === '') return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (dev) return parsed.origin === DEV_RENDERER_ORIGIN;
  return parsed.protocol === 'markedit:' && parsed.host === PROD_RENDERER_HOST;
}

function assertTrustedSender(event) {
  const url = event?.senderFrame?.url;
  if (!isTrustedSenderUrl(url, isDev)) {
    throw new Error('Untrusted IPC sender');
  }
}

// 解析路径的真实目标：已存在路径用 realpath；不存在时对最近已存在祖先做 realpath 再拼回剩余段。
// 原始路径含 `..` 段或悬空/循环符号链接时返回 null（调用方按拒绝处理），
// 避免词法折叠 `link/../x` 与实际符号链接语义不一致导致越界。
function resolveRealTargetPath(targetPath) {
  if (typeof targetPath !== 'string' || targetPath.trim() === '') return null;
  if (targetPath.split(/[/\\]/).some((segment) => segment === '..')) return null;
  const resolved = resolvePath(targetPath);
  try {
    return realpathSync(resolved);
  } catch {
    /* 目标可能不存在 */
  }
  try {
    lstatSync(resolved);
    // 目标是悬空/循环符号链接：拒绝，避免写入时跟随链接逃出边界
    return null;
  } catch {
    /* 目标确实不存在 */
  }
  const tail = [];
  let current = resolved;
  while (true) {
    const parent = dirname(current);
    if (parent === current) return resolved;
    tail.unshift(basename(current));
    current = parent;
    try {
      const realAncestor = realpathSync(current);
      return join(realAncestor, ...tail);
    } catch {
      try {
        lstatSync(current);
        // 祖先存在但无法解析真实路径（悬空/循环链接）
        return null;
      } catch {
        /* 继续向上查找 */
      }
    }
  }
}

// 受信任的根目录（随工作区打开/保存/拖入登记），持久化到 userData。
let trustedRoots = null;
let trustedRootsFile = null;

function getTrustedRootsFile() {
  if (!trustedRootsFile) {
    trustedRootsFile = join(app.getPath('userData'), 'trusted-roots.json');
  }
  return trustedRootsFile;
}

function loadTrustedRoots() {
  if (trustedRoots) return trustedRoots;
  trustedRoots = new Set();
  try {
    const parsed = JSON.parse(readFileSync(getTrustedRootsFile(), 'utf-8'));
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (typeof entry === 'string' && entry.trim()) {
          const real = resolveRealTargetPath(entry);
          if (real) trustedRoots.add(real);
        }
      }
    }
  } catch {
    // 首次运行或文件损坏：从空集合开始
  }
  return trustedRoots;
}

function persistTrustedRoots() {
  try {
    const file = getTrustedRootsFile();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify([...loadTrustedRoots()], null, 2), 'utf-8');
  } catch (err) {
    console.error('[main] failed to persist trusted roots', err);
  }
}

// 单文件授权集合：用户经系统对话框/启动参数打开的单个文件可写，不扩大为整个目录。
const trustedFiles = new Set();

function isInsideUserData(realPath) {
  if (!realPath) return false;
  const userDataReal = resolveRealTargetPath(app.getPath('userData'));
  if (!userDataReal) return false;
  return isPathWithin(userDataReal, realPath);
}

function isInsidePluginsDir(realPath) {
  if (!realPath) return false;
  const pluginsReal = resolveRealTargetPath(pluginsDir);
  if (!pluginsReal) return false;
  return isPathWithin(pluginsReal, realPath);
}

function registerTrustedFile(filePath) {
  const real = resolveRealTargetPath(filePath);
  if (!real) return;
  if (isInsideUserData(real) || isInsidePluginsDir(real)) return;
  trustedFiles.add(real);
}

function addTrustedRoot(rootPath) {
  if (typeof rootPath !== 'string' || rootPath.trim() === '') return;
  const real = resolveRealTargetPath(rootPath);
  if (!real) return;
  if (isSensitivePath(real)) return;
  const roots = loadTrustedRoots();
  if (roots.has(real)) return;
  roots.add(real);
  persistTrustedRoots();
}

function getSensitivePaths() {
  const paths = [];
  try {
    paths.push(app.getPath('home'));
  } catch {
    /* ignore */
  }
  try {
    paths.push(app.getPath('userData'));
  } catch {
    /* ignore */
  }
  paths.push(pluginsDir);
  try {
    paths.push(app.getAppPath());
  } catch {
    /* ignore */
  }
  return paths
    .filter((p) => typeof p === 'string' && p.length > 0)
    .map((p) => resolveRealTargetPath(p) || resolvePath(p));
}

// 磁盘根目录、用户主目录、userData、pluginsDir、app 根目录，以及这些目录的上级。
function isSensitivePath(targetPath) {
  const real = resolveRealTargetPath(targetPath);
  if (!real) return true;
  const root = parse(real).root;
  if (root && resolvePath(root) === real) return true;
  for (const sensitive of getSensitivePaths()) {
    if (isPathWithin(real, sensitive)) return true;
  }
  return false;
}

function isPathInTrustedRoot(realPath) {
  if (trustedFiles.has(realPath)) return true;
  for (const root of loadTrustedRoots()) {
    if (isPathWithin(root, realPath)) return true;
  }
  return false;
}

// 校验通过后，基于真实父目录 + 原始末段名构造 canonical 操作路径：
// - 中间符号链接全部按真实路径展开，不再把调用方原始路径交给 fs
// - 保留末段大小写（支持仅改大小写重命名），且对符号链接条目本身操作时不误伤链接目标
function toCanonicalEntryPath(targetPath, validatedRealPath) {
  const resolved = resolvePath(targetPath);
  const parentReal = resolveRealTargetPath(dirname(resolved));
  if (!parentReal) return validatedRealPath;
  return join(parentReal, basename(resolved));
}

// 高危文件操作前校验目标位于受信任根目录/已授权文件；历史目录先询问用户是否信任其父目录。
// 返回已校验的 canonical 路径；拒绝时返回 null。
async function ensureTrustedTarget(targetPath, win) {
  const real = resolveRealTargetPath(targetPath);
  if (!real) return null;
  if (isSensitivePath(real)) return null;
  if (isInsideUserData(real) || isInsidePluginsDir(real)) return null;
  const entryPath = toCanonicalEntryPath(targetPath, real);
  const realTrusted = isPathInTrustedRoot(real);
  const entryTrusted = isPathInTrustedRoot(entryPath);
  if (realTrusted && entryTrusted) return entryPath;
  // 真实目标可信但条目父目录不在信任内（例如不受信任目录里的符号链接指向受信任文件）：拒绝
  if (realTrusted && !entryTrusted) return null;
  if (!win) return null;

  const parent = dirname(real);
  // 不允许把敏感目录（主目录、userData 等）登记为受信任根
  if (isSensitivePath(parent)) return null;

  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    title: 'Trust Folder',
    message: `Allow MarkEdit to modify files in this folder?\n\n${parent}`,
    buttons: ['Cancel', 'Trust'],
    defaultId: 0,
    cancelId: 0,
  });
  if (response !== 1) return null;
  addTrustedRoot(parent);
  return isPathInTrustedRoot(real) && isPathInTrustedRoot(entryPath) ? entryPath : null;
}

// 写入型 IPC 统一校验：受信任根/已授权文件，否则按需询问信任父目录；userData 一律拒绝。
// 返回已校验的 canonical 路径；拒绝时返回 null。
async function ensureWritableTarget(targetPath, win) {
  const real = resolveRealTargetPath(targetPath);
  if (!real) return null;
  if (isInsideUserData(real) || isInsidePluginsDir(real)) return null;
  if (isSensitivePath(real)) return null;
  const entryPath = toCanonicalEntryPath(targetPath, real);
  if (isPathInTrustedRoot(real) && isPathInTrustedRoot(entryPath)) return entryPath;
  if (isPathInTrustedRoot(real)) return null;
  return ensureTrustedTarget(targetPath, win);
}

// ===== 自定义协议：serve dist 文件 + 插件文件 + 受控本地图片 =====

const LOCAL_ASSET_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.svg',
]);

const MIME_BY_EXTENSION = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function decodeUrlPath(pathname) {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

function hasDotDotSegment(p) {
  return p.split(/[/\\]/).some((segment) => segment === '..');
}

// 受控本地图片：必须为绝对路径、真实路径位于受信任工作区/已授权文件所在目录，
// 拒绝敏感目录与符号链接逃逸，且仅放行图片扩展名。
function isAllowedLocalAssetPath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') return null;
  if (!isAbsolute(rawPath)) return null;
  const real = resolveRealTargetPath(rawPath);
  if (!real) return null;
  if (isSensitivePath(real) || isInsideUserData(real) || isInsidePluginsDir(real)) return null;
  if (!LOCAL_ASSET_EXTENSIONS.has(extname(real).toLowerCase())) return null;
  if (isPathInTrustedRoot(real)) return real;
  for (const trustedFile of trustedFiles) {
    if (isPathWithin(dirname(trustedFile), real)) return real;
  }
  return null;
}

function registerCustomProtocol() {
  protocol.handle('markedit', async (request) => {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
    let filePath;

    if (url.host === 'local-asset') {
      // 受控本地图片路由：markedit://local-asset/?path=<encodedAbsPath>
      const rawPath = url.searchParams.get('path') || '';
      const real = isAllowedLocalAssetPath(rawPath);
      if (!real) return new Response('Forbidden', { status: 403 });
      filePath = real;
    } else if (url.host === 'plugins') {
      // 插件文件路由：markedit://plugins/<plugin-id>/<path>
      const decoded = decodeUrlPath(url.pathname);
      if (decoded === null) return new Response('Bad Request', { status: 400 });
      if (hasDotDotSegment(decoded)) return new Response('Forbidden', { status: 403 });
      const realPluginsDir = resolveRealTargetPath(pluginsDir);
      const realPluginFile = resolveRealTargetPath(join(pluginsDir, decoded));
      if (
        !realPluginsDir ||
        !realPluginFile ||
        !isPathInside(realPluginsDir, realPluginFile)
      ) {
        return new Response('Forbidden', { status: 403 });
      }
      filePath = realPluginFile;
    } else if (url.host === PROD_RENDERER_HOST) {
      // 普通 dist 文件（standard: true 的自定义协议必须带固定 host，
      // 否则 Chromium 会将 markedit:///index.html 规范化为 markedit://index.html/）
      const decoded = decodeUrlPath(url.pathname);
      if (decoded === null) return new Response('Bad Request', { status: 400 });
      if (hasDotDotSegment(decoded)) return new Response('Forbidden', { status: 403 });
      const realDistDir = resolveRealTargetPath(distDir);
      const realDistFile = resolveRealTargetPath(
        join(distDir, decoded === '' || decoded === '/' ? '/index.html' : decoded),
      );
      if (!realDistDir || !realDistFile || !isPathInside(realDistDir, realDistFile)) {
        return new Response('Forbidden', { status: 403 });
      }
      filePath = realDistFile;
    } else {
      return new Response('Forbidden', { status: 403 });
    }

    try {
      const data = await readFile(filePath);
      const ext = extname(filePath).toLowerCase();
      const contentType = MIME_BY_EXTENSION[ext] || 'application/octet-stream';
      return new Response(data, {
        headers: { 'Content-Type': contentType },
      });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });
}

// ===== 创建窗口 =====
function createWindow() {
  // Windows 和 macOS 采用不同的标题栏方案
  const isWindows = process.platform === 'win32';
  const winOptions = {
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 500,
    title: 'MarkEdit · 码记',
    icon: join(electronDir, '..', 'build', 'icon.png'),
    // 避免部分机器上「先出白窗再等渲染」：等 ready-to-show 再 show
    show: false,
    // 与默认主题 Crisp Studio / studio-light 的 --bg-app 一致，减少闪白
    backgroundColor: '#f1f2f4',
    webPreferences: {
      preload: join(electronDir, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      // 首屏不依赖后台节流；部分机器最小化后再开会感觉「卡住」
      backgroundThrottling: false,
    },
  };

  if (isWindows) {
    // Windows: 无边框窗口。窗口控制按钮由 React 自绘（跟随 CSS 变量，无帧重建）
    winOptions.frame = false;
    winOptions.roundedCorners = true;
  } else {
    // macOS: 隐藏标题栏，保留红绿灯按钮
    winOptions.titleBarStyle = 'hiddenInset';
  }

  const win = new BrowserWindow(winOptions);

  // 窗口状态变化推送给渲染进程（自定义标题栏用）
  const sendMaximizedState = () => {
    if (!win.isDestroyed()) {
      win.webContents.send('window:maximized-changed', win.isMaximized());
    }
  };
  win.on('maximize', sendMaximizedState);
  win.on('unmaximize', sendMaximizedState);

  // 首帧可绘制后再显示，避免空白等待态
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show();
  });
  // 兜底：极少数环境下 ready-to-show 不触发时仍能显示
  win.webContents.once('did-fail-load', (_e, _code, _desc, validatedURL) => {
    console.error('[main] did-fail-load', validatedURL);
    if (!win.isDestroyed() && !win.isVisible()) win.show();
  });
  setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) win.show();
  }, 8000);

  if (isDev) {
    win.loadURL('http://localhost:5173');
    // 不在启动时自动开 DevTools（拖慢首屏）；仍可用 F12 / Ctrl+Shift+I
    win.webContents.on('before-input-event', (_e, input) => {
      if (
        input.key === 'F12' ||
        (input.control && input.shift && input.key.toLowerCase() === 'i')
      ) {
        win.webContents.toggleDevTools();
      }
    });
  } else {
    win.loadURL(`markedit://${PROD_RENDERER_HOST}/index.html`);
  }

  Menu.setApplicationMenu(null);

  // ===== 外部链接处理：强制使用系统默认浏览器打开 =====
  const handleExternalNav = (url) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return true;
    }
    // 必须用解析后的 origin 精确比对：startsWith 会被
    // http://localhost:5173@evil.com 这类 URL 绕过（真实 host 是 evil.com）
    // 只允许精确的应用入口：//evil.com/ 会以 markedit://app/index.html 为基准
    // 解析成 markedit://evil.com/，不能因为协议是 markedit: 就放行
    if (parsed.protocol === 'markedit:') {
      return !(
        parsed.host === PROD_RENDERER_HOST &&
        (parsed.pathname === '/index.html' || parsed.pathname === '/')
      );
    }
    if (isDev && parsed.origin === 'http://localhost:5173') return false;
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
      shell.openExternal(url);
    }
    return true;
  };

  win.webContents.on('will-navigate', (event, url) => {
    if (handleExternalNav(url)) event.preventDefault();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    handleExternalNav(url);
    return { action: 'deny' };
  });

  // 关闭前交给渲染进程确认未保存文档；确认后置 __allowClose 再真正关闭。
  win.on('close', (event) => {
    if (win.__allowClose) return;
    // 页面尚未就绪时无人处理确认请求，直接放行避免关不掉
    if (win.webContents.isDestroyed() || win.webContents.isLoading()) {
      win.__allowClose = true;
      return;
    }
    event.preventDefault();
    win.webContents.send('app:beforeClose');
  });

  return win;
}

// ===== IPC Handlers =====

// 获取启动参数（用于双击打开文件/文件夹）
ipcMain.handle('app:getStartupArgs', (event) => {
  assertTrustedSender(event);
  // 过滤 executable、CLI 标志与开发入口，只返回文件/文件夹路径
  return extractExternalArgs(process.argv, app.isPackaged, process.execPath, app.getAppPath())
    .map((arg) => {
      try {
        const stat = statSync(arg);
        if (stat.isDirectory()) {
          addTrustedRoot(arg);
          return { type: 'folder', path: arg };
        }
        if (stat.isFile()) {
          registerTrustedFile(arg);
          // 读取文件内容，确保渲染进程打开时不是空白
          try {
            const content = readFileSync(arg, 'utf-8');
            return { type: 'file', path: arg, content };
          } catch {
            // 二进制或不可读文件，返回空内容
            return { type: 'file', path: arg, content: '' };
          }
        }
        return null;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
});

// 文件操作
ipcMain.handle('file:read', async (event, filePath) => {
  assertTrustedSender(event);
  const content = await readFile(filePath, 'utf-8');
  return { path: filePath, content };
});

ipcMain.handle('file:write', async (event, filePath, content) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  const realPath = await ensureWritableTarget(filePath, win);
  if (!realPath) {
    throw new Error('Write target is not trusted');
  }
  await writeFile(realPath, content, 'utf-8');
  updateSearchIndexForFile(realPath, content);
  return true;
});

ipcMain.handle('file:create', async (event, filePath, content = '') => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  const realPath = await ensureWritableTarget(filePath, win);
  if (!realPath) {
    return { ok: false, reason: 'forbidden' };
  }
  try {
    const text = typeof content === 'string' ? content : '';
    await writeFile(realPath, text, {
      encoding: 'utf-8',
      flag: 'wx',
    });
    updateSearchIndexForFile(realPath, text);
    return { ok: true };
  } catch (err) {
    if (err && err.code === 'EEXIST') return { ok: false, reason: 'exists' };
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('file:saveDialog', async (event, defaultPath) => {
  assertTrustedSender(event);
  const win = BrowserWindow.getFocusedWindow();
  if (!win) return null;
  const result = await dialog.showSaveDialog(win, {
    title: 'Save As',
    defaultPath,
    filters: [
      { name: 'Markdown', extensions: ['md'] },
      { name: 'Text', extensions: ['txt'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || !result.filePath) return null;
  registerTrustedFile(result.filePath);
  return result.filePath;
});

ipcMain.handle('file:rename', async (event, oldPath, newPath) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  const realOld = await ensureTrustedTarget(oldPath, win);
  if (!realOld) return false;
  const realNew = await ensureTrustedTarget(newPath, win);
  if (!realNew) return false;
  try {
    await rename(realOld, realNew);
    if (!renameSearchIndexPath(realOld, realNew)) {
      // 旧条目未命中（如原扩展名不可搜索）：若新路径可搜索且已有根索引则补建条目
      if (
        findSearchIndexesForPath(realNew).length > 0 &&
        isSearchableFile(basename(realNew))
      ) {
        try {
          const content = await readFile(realNew, 'utf-8');
          updateSearchIndexForFile(realNew, content);
        } catch {
          /* 忽略不可读文件 */
        }
      }
    }
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('file:delete', async (event, filePath) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  const realPath = await ensureTrustedTarget(filePath, win);
  if (!realPath) return false;
  try {
    await shell.trashItem(realPath);
    removeSearchIndexFile(realPath);
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('dir:delete', async (event, dirPath) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  const realPath = await ensureTrustedTarget(dirPath, win);
  if (!realPath) return false;
  try {
    await shell.trashItem(realPath);
    removeSearchIndexTree(realPath);
    return true;
  } catch {
    return false;
  }
});

// 对话框
ipcMain.handle('dialog:openFile', async (event) => {
  assertTrustedSender(event);
  const win = BrowserWindow.getFocusedWindow();
  if (!win) return null;
  const result = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [
      { name: 'Markdown', extensions: ['md', 'markdown', 'txt'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  registerTrustedFile(filePath);
  const content = await readFile(filePath, 'utf-8');
  return { path: filePath, content };
});

ipcMain.handle('dialog:openFolder', async (event) => {
  assertTrustedSender(event);
  const win = BrowserWindow.getFocusedWindow();
  if (!win) return null;
  const result = await dialog.showOpenDialog(win, {
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const folderPath = result.filePaths[0];
  addTrustedRoot(folderPath);
  return { path: folderPath };
});

// 目录操作
ipcMain.handle('dir:list', async (event, dirPath) => {
  assertTrustedSender(event);
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    // 按类型排序：目录在前，文件在后，各按名称排序
    const dirs = entries
      .filter((e) => e.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));
    const files = entries
      .filter((e) => !e.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));
    return [...dirs, ...files].map((e) => ({
      name: e.name,
      path: join(dirPath, e.name),
      isDirectory: e.isDirectory(),
    }));
  } catch {
    return [];
  }
});

ipcMain.handle('dir:ensure', async (event, dirPath) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  const realPath = await ensureWritableTarget(dirPath, win);
  if (!realPath) {
    throw new Error('Directory target is not trusted');
  }
  await mkdir(realPath, { recursive: true });
  return true;
});

// 确认对话框（用于文件夹信任提示）
ipcMain.handle('dialog:confirm', async (event, message, title, trustFolderPath) => {
  assertTrustedSender(event);
  const win = BrowserWindow.getFocusedWindow();
  if (!win) return false;
  const result = await dialog.showMessageBox(win, {
    type: 'warning',
    title: title || 'Confirm',
    message,
    buttons: ['Cancel', 'Trust'],
    defaultId: 0,
    cancelId: 0,
  });
  const trusted = result.response === 1;
  if (trusted && typeof trustFolderPath === 'string' && trustFolderPath.trim() !== '') {
    addTrustedRoot(trustFolderPath);
  }
  return trusted;
});

// 未保存更改确认对话框（保存 / 不保存 / 取消）
ipcMain.handle('dialog:confirmUnsaved', async (event, message, title) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  if (!win) return 'cancel';
  const result = await dialog.showMessageBox(win, {
    type: 'warning',
    title: title || 'Unsaved Changes',
    message,
    buttons: ['Save', "Don't Save", 'Cancel'],
    defaultId: 0,
    cancelId: 2,
  });
  const actions = ['save', 'discard', 'cancel'];
  return actions[result.response] || 'cancel';
});

// 图片处理
const IMAGE_EXTENSION_BY_FORMAT = {
  png: '.png',
  jpg: '.jpg',
  jpeg: '.jpg',
  gif: '.gif',
  webp: '.webp',
  bmp: '.bmp',
};

const ALLOWED_IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
]);

function getImageExtension(format) {
  const key = typeof format === 'string' ? format.toLowerCase() : '';
  return IMAGE_EXTENSION_BY_FORMAT[key] || '.png';
}

// 从文件头魔数识别图片格式（裸 base64 调用方不带 MIME 前缀）
function detectImageExtension(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return '.png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return '.jpg';
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return '.gif';
  }
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return '.webp';
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return '.bmp';
  }
  return null;
}

function buildUniqueImageFilename(data, ext) {
  const digest = createHash('sha256').update(data).digest('hex').slice(0, 12);
  const nonce = randomBytes(4).toString('hex');
  return `img-${digest}-${Date.now()}-${nonce}${ext}`;
}

async function writeUniqueImageFile(imagesDir, data, ext) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const filename = buildUniqueImageFilename(data, ext);
    const destPath = join(imagesDir, filename);
    if (!isPathInside(imagesDir, destPath)) continue;
    try {
      await writeFile(destPath, data, { flag: 'wx' });
      return { filename, destPath };
    } catch (err) {
      if (err && err.code === 'EEXIST') continue;
      throw err;
    }
  }
  throw new Error('failed_to_allocate_image_name');
}

// 图片写入的工作区根：必须是已存在目录，校验真实路径受信任后返回 canonical 目录。
async function ensureImageWorkspace(workspaceRoot, win) {
  const real = resolveRealTargetPath(workspaceRoot);
  if (!real || isSensitivePath(real) || isInsideUserData(real) || isInsidePluginsDir(real)) {
    return null;
  }
  try {
    if (!statSync(real).isDirectory()) return null;
  } catch {
    return null;
  }
  if (isPathInTrustedRoot(real)) return real;
  const authorized = await ensureWritableTarget(workspaceRoot, win);
  return authorized ? real : null;
}

function imageFailure(reason) {
  return { success: false, relativePath: '', thumbnailPath: null, filename: '', reason };
}

function imageSuccess(filename, destPath, thumbFilename) {
  return {
    success: true,
    relativePath: `assets/images/${filename}`,
    thumbnailPath: thumbFilename ? `assets/images/thumb/${thumbFilename}` : null,
    filename,
    path: destPath,
  };
}

ipcMain.handle('image:copy', async (event, sourcePath, workspaceRoot) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  const realWorkspaceRoot = await ensureImageWorkspace(workspaceRoot, win);
  if (!realWorkspaceRoot) {
    return imageFailure('forbidden');
  }
  const realSource = resolveRealTargetPath(sourcePath);
  if (
    !realSource ||
    isSensitivePath(realSource) ||
    isInsideUserData(realSource) ||
    !isPathInTrustedRoot(realSource) ||
    !ALLOWED_IMAGE_EXTENSIONS.has(extname(realSource).toLowerCase())
  ) {
    return imageFailure('invalid_source');
  }

  // 先解析真实路径并确认不会经 assets 符号链接逃出工作区，再对 canonical 路径 mkdir
  const imagesDir = join(realWorkspaceRoot, 'assets', 'images');
  const thumbsDir = join(realWorkspaceRoot, 'assets', 'images', 'thumb');
  const realImagesDir = resolveRealTargetPath(imagesDir);
  const realThumbsDir = resolveRealTargetPath(thumbsDir);
  if (
    !realImagesDir ||
    !realThumbsDir ||
    !isPathInside(realWorkspaceRoot, realImagesDir) ||
    !isPathInside(realWorkspaceRoot, realThumbsDir)
  ) {
    return imageFailure('forbidden');
  }
  try {
    await mkdir(realImagesDir, { recursive: true });
    await mkdir(realThumbsDir, { recursive: true });

    const hash = createHash('md5')
      .update(realSource + Date.now())
      .digest('hex')
      .slice(0, 8);
    const ext = extname(realSource);
    const filename = `${hash}${ext}`;
    const destPath = join(realImagesDir, filename);

    await copyFile(realSource, destPath);

    // 生成缩略图（通过 nativeImage）
    let thumbFilename = null;
    const img = nativeImage.createFromPath(destPath);
    if (!img.isEmpty()) {
      const thumb = img.resize({ width: 200 });
      thumbFilename = `${hash}_thumb${ext}`;
      await writeFile(join(realThumbsDir, thumbFilename), thumb.toPNG());
    }

    return imageSuccess(filename, destPath, thumbFilename);
  } catch (err) {
    return imageFailure(err instanceof Error ? err.message : String(err));
  }
});

ipcMain.handle('image:writeBase64', async (event, workspaceRoot, base64Data, _filename) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  const realWorkspaceRoot = await ensureImageWorkspace(workspaceRoot, win);
  if (!realWorkspaceRoot) {
    return imageFailure('forbidden');
  }

  // 先解析真实路径并确认不会经 assets 符号链接逃出工作区，再对 canonical 路径 mkdir
  const imagesDir = join(realWorkspaceRoot, 'assets', 'images');
  const thumbsDir = join(realWorkspaceRoot, 'assets', 'images', 'thumb');
  const realImagesDir = resolveRealTargetPath(imagesDir);
  const realThumbsDir = resolveRealTargetPath(thumbsDir);
  if (
    !realImagesDir ||
    !realThumbsDir ||
    !isPathInside(realWorkspaceRoot, realImagesDir) ||
    !isPathInside(realWorkspaceRoot, realThumbsDir)
  ) {
    return imageFailure('forbidden');
  }
  try {
    await mkdir(realImagesDir, { recursive: true });
    await mkdir(realThumbsDir, { recursive: true });

    // 从 base64 解析格式；文件名完全由主进程生成，不信任调用方传入的 filename
    const matches = /^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/.exec(base64Data);
    const data = matches ? Buffer.from(matches[2], 'base64') : Buffer.from(base64Data, 'base64');
    const ext = matches
      ? getImageExtension(matches[1])
      : detectImageExtension(data) || '.png';

    const { filename, destPath } = await writeUniqueImageFile(realImagesDir, data, ext);

    // 缩略图
    let thumbFilename = null;
    const img = nativeImage.createFromPath(destPath);
    if (!img.isEmpty()) {
      const thumb = img.resize({ width: 200 });
      thumbFilename = `${filename.replace(/\.[^.]+$/, '')}_thumb${ext}`;
      await writeFile(join(realThumbsDir, thumbFilename), thumb.toPNG());
    }

    return imageSuccess(filename, destPath, thumbFilename);
  } catch (err) {
    return imageFailure(err instanceof Error ? err.message : String(err));
  }
});

// 系统路径
ipcMain.handle('app:getPath', (event) => {
  assertTrustedSender(event);
  return app.getPath('documents');
});

// ===== 全局搜索（有界内存索引 + 短窗缓存 + mtime 增量校验） =====
const SEARCH_MAX_RESULTS = 200;
const SEARCH_CONCURRENCY = 8;
const SEARCH_MAX_FILE_BYTES = 1048576;
const SEARCH_INDEX_TTL_MS = 2000;
const SEARCH_INDEX_MAX_BYTES = 64 * 1024 * 1024;
const SEARCH_INDEX_MAX_ROOTS = 8;
const SEARCH_INDEX_MAX_ENTRIES = 20000;
const SEARCH_META_ENTRY_BYTES = 128;
const SEARCH_BLOOM_WORDS = 128;
const SEARCH_BLOOM_MASK = SEARCH_BLOOM_WORDS * 32 - 1;
const SEARCH_CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin';

const TEXT_SEARCH_EXTS = new Set([
  '.md', '.markdown', '.txt', '.text', '.js', '.jsx', '.ts', '.tsx', '.json', '.html', '.css',
  '.scss', '.less', '.xml', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf', '.sh', '.bash',
  '.ps1', '.bat', '.cmd', '.py', '.rb', '.java', '.c', '.cpp', '.h', '.hpp', '.cs', '.go', '.rs',
  '.vue', '.svelte', '.astro', '.php', '.sql', '.env', '.gitignore', '.editorconfig',
]);

/** 判断文件扩展名是否可文本搜索 */
function isTextExtension(name) {
  const ext = name.substring(name.lastIndexOf('.')).toLowerCase();
  return TEXT_SEARCH_EXTS.has(ext);
}

function isSearchableFile(name) {
  return !name.startsWith('.') && isTextExtension(name);
}

/** 索引键：归一化分隔符；仅在大小写不敏感文件系统上转小写 */
function searchPathKey(filePath) {
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+$/, '');
  return SEARCH_CASE_INSENSITIVE_FS ? normalized.toLowerCase() : normalized;
}

/** rootKey -> { root, rootKey, files: Map<pathKey, entry>, lastScanAt, lastAccessAt, totalBytes } */
const searchIndexes = new Map();
let searchIndexTotalBytes = 0;

/** 每文件 4096-bit 二元组 Bloom 预筛：查询命中的文件才进入 includes 扫描，无假阴性 */
function buildBigramBloom(text) {
  const bits = new Uint32Array(SEARCH_BLOOM_WORDS);
  for (let i = 1; i < text.length; i++) {
    const hash =
      ((text.charCodeAt(i - 1) * 33) ^ text.charCodeAt(i)) & SEARCH_BLOOM_MASK;
    bits[hash >>> 5] |= 1 << (hash & 31);
  }
  return bits;
}

function queryBloomHashes(lowerQuery) {
  if (lowerQuery.length < 2) return null;
  const hashes = [];
  const seen = new Set();
  for (let i = 1; i < lowerQuery.length; i++) {
    const hash =
      ((lowerQuery.charCodeAt(i - 1) * 33) ^ lowerQuery.charCodeAt(i)) & SEARCH_BLOOM_MASK;
    if (seen.has(hash)) continue;
    seen.add(hash);
    hashes.push(hash);
  }
  return hashes;
}

/**
 * 索引条目按 元数据 + content + lowerContent + bloom 估算内存：
 * - 内容超出总预算时降级为仅元数据条目（元数据同样计入预算）；
 * - 连元数据都放不下时返回 null（调用方跳过该条目并标记 truncated，走按需磁盘扫描）。
 */
function buildSearchCacheFields(filePath, content, existingBytes) {
  const metaBytes = SEARCH_META_ENTRY_BYTES + filePath.length * 2;
  const lowerContent = content.toLowerCase();
  const bloom = buildBigramBloom(lowerContent);
  const bytes = metaBytes + (content.length + lowerContent.length) * 2 + bloom.byteLength;
  if (searchIndexTotalBytes - existingBytes + bytes > SEARCH_INDEX_MAX_BYTES) {
    if (searchIndexTotalBytes - existingBytes + metaBytes <= SEARCH_INDEX_MAX_BYTES) {
      return { content: null, lowerContent: null, bloom: null, bytes: metaBytes };
    }
    return null;
  }
  return { content, lowerContent, bloom, bytes };
}

function removeSearchIndexEntry(index, key) {
  const existing = index.files.get(key);
  if (!existing) return;
  index.totalBytes -= existing.bytes;
  searchIndexTotalBytes -= existing.bytes;
  index.files.delete(key);
}

function setSearchIndexEntry(index, key, entry) {
  removeSearchIndexEntry(index, key);
  index.files.set(key, entry);
  index.totalBytes += entry.bytes;
  searchIndexTotalBytes += entry.bytes;
}

function canonicalSearchRoot(root) {
  try {
    return realpathSync(root);
  } catch {
    return root;
  }
}

function getSearchIndex(root, create = false, maxEntries = SEARCH_INDEX_MAX_ENTRIES) {
  const canonical = canonicalSearchRoot(root);
  const key = searchPathKey(canonical);
  let index = searchIndexes.get(key);
  if (index) {
    index.lastAccessAt = Date.now();
    searchIndexes.delete(key);
    searchIndexes.set(key, index);
    return index;
  }
  if (!create) return null;
  index = {
    root: canonical,
    rootKey: key,
    files: new Map(),
    lastScanAt: 0,
    lastAccessAt: Date.now(),
    totalBytes: 0,
    maxEntries: Math.max(1, maxEntries),
    truncated: false,
  };
  searchIndexes.set(key, index);
  // 根目录索引数量也有界，按最近访问淘汰最旧索引
  while (searchIndexes.size > SEARCH_INDEX_MAX_ROOTS) {
    const oldestKey = searchIndexes.keys().next().value;
    if (oldestKey === undefined || oldestKey === key) break;
    const oldest = searchIndexes.get(oldestKey);
    if (oldest) searchIndexTotalBytes -= oldest.totalBytes;
    searchIndexes.delete(oldestKey);
  }
  return index;
}

function findSearchIndexesForPath(filePath) {
  const key = searchPathKey(filePath);
  const matched = [];
  for (const index of searchIndexes.values()) {
    if (key === index.rootKey || key.startsWith(`${index.rootKey}/`)) matched.push(index);
  }
  return matched;
}

/** 递归收集目录树内所有可搜索的文本文件路径（同一遍历同时服务首扫与增量校验） */
async function collectSearchFiles(dirPath, out, isCancelled) {
  if (isCancelled()) return false;
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch {
    return true; // 权限错误等静默跳过
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const fullPath = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (!(await collectSearchFiles(fullPath, out, isCancelled))) return false;
    } else if (entry.isFile() && isTextExtension(entry.name)) {
      out.push(fullPath);
    }
  }
  return true;
}

/**
 * 扫描/增量校验目录树并维护索引：
 * - 新文件或 mtime/size 变化的文件才重新读取；
 * - 超过 64MB 总预算的文件只保留元数据，搜索时按需读取，保证结果完整；
 * - 已删除文件从索引移除。
 */
async function refreshSearchIndex(index, isCancelled) {
  const filePaths = [];
  if (!(await collectSearchFiles(index.root, filePaths, isCancelled))) return false;
  const seen = new Set(filePaths.map((filePath) => searchPathKey(filePath)));
  for (const key of [...index.files.keys()]) {
    if (!seen.has(key)) removeSearchIndexEntry(index, key);
  }
  let truncated = false;
  let pendingNew = 0;
  for (let i = 0; i < filePaths.length; i += SEARCH_CONCURRENCY) {
    if (isCancelled()) return false;
    const batch = filePaths.slice(i, i + SEARCH_CONCURRENCY);
    await Promise.all(
      batch.map(async (filePath) => {
        const key = searchPathKey(filePath);
        const existing = index.files.get(key);
        if (!existing) {
          // 同步预占新条目名额，避免同批并发 stat/readFile 期间突破条目上限
          if (index.files.size + pendingNew >= index.maxEntries) {
            truncated = true;
            return;
          }
          pendingNew++;
        }
        try {
          const info = await stat(filePath);
          if (!info.isFile() || info.size > SEARCH_MAX_FILE_BYTES) {
            removeSearchIndexEntry(index, key);
            return;
          }
          if (existing && existing.mtimeMs === info.mtimeMs && existing.size === info.size) {
            return;
          }
          const content = await readFile(filePath, 'utf-8');
          const fields = buildSearchCacheFields(filePath, content, existing?.bytes ?? 0);
          if (!fields) {
            removeSearchIndexEntry(index, key);
            truncated = true;
            return;
          }
          setSearchIndexEntry(index, key, {
            path: filePath,
            mtimeMs: info.mtimeMs,
            size: info.size,
            ...fields,
          });
        } catch {
          removeSearchIndexEntry(index, key);
        } finally {
          if (!existing) pendingNew--;
        }
      }),
    );
  }
  if (isCancelled()) return false;
  index.truncated = truncated;
  index.lastScanAt = Date.now();
  return true;
}

/** 在单个文件的 lowercase 内容中定位查询命中的行（1-based 行号 + trim 后内容） */
function collectMatches(filePath, content, lowerContent, lowerQuery, max, isCancelled) {
  const results = [];
  if (max <= 0 || !lowerContent.includes(lowerQuery)) return results;
  if (lowerContent.length !== content.length) {
    // 极少数 Unicode 字符小写后长度变化（如 İ），退化为逐行匹配保证行号与行内容准确
    const lines = content.split('\n');
    const lowerLines = lines.map((line) => line.toLowerCase());
    for (let idx = 0; idx < lowerLines.length; idx++) {
      if (!lowerLines[idx].includes(lowerQuery)) continue;
      results.push({ path: filePath, line: idx + 1, content: lines[idx].trim() });
      if (results.length >= max || isCancelled()) break;
    }
    return results;
  }
  let line = 1;
  let scanned = 0;
  let searchFrom = 0;
  while (results.length < max && !isCancelled()) {
    const hit = lowerContent.indexOf(lowerQuery, searchFrom);
    if (hit === -1) break;
    const lineStart = lowerContent.lastIndexOf('\n', hit - 1) + 1;
    for (let idx = scanned; idx < lineStart; idx++) {
      if (lowerContent.charCodeAt(idx) === 10) line++;
    }
    scanned = lineStart;
    let lineEnd = lowerContent.indexOf('\n', hit);
    if (lineEnd === -1) lineEnd = content.length;
    results.push({
      path: filePath,
      line,
      content: content.slice(lineStart, lineEnd).trim(),
    });
    // 同一行只保留一条结果，跳到下一行继续
    searchFrom = lineEnd + 1;
  }
  return results;
}

async function searchIndexEntries(index, lowerQuery, max, isCancelled) {
  const results = [];
  const bloomHashes = queryBloomHashes(lowerQuery);
  for (const entry of index.files.values()) {
    if (results.length >= max || isCancelled()) break;
    let content = entry.content;
    let lowerContent = entry.lowerContent;
    if (content === null || lowerContent === null) {
      try {
        const info = await stat(entry.path);
        if (!info.isFile() || info.size > SEARCH_MAX_FILE_BYTES) continue;
        content = await readFile(entry.path, 'utf-8');
        lowerContent = content.toLowerCase();
      } catch {
        continue;
      }
    }
    if (bloomHashes && entry.bloom) {
      const bits = entry.bloom;
      let possible = true;
      for (let idx = 0; idx < bloomHashes.length; idx++) {
        const hash = bloomHashes[idx];
        if ((bits[hash >>> 5] & (1 << (hash & 31))) === 0) {
          possible = false;
          break;
        }
      }
      if (!possible) continue;
    }
    // 整文件 SIMD 预筛：未命中文件零行遍历
    if (!lowerContent.includes(lowerQuery)) continue;
    const matches = collectMatches(
      entry.path,
      content,
      lowerContent,
      lowerQuery,
      max - results.length,
      isCancelled,
    );
    for (const hit of matches) {
      results.push(hit);
      if (results.length >= max) break;
    }
  }
  return results;
}

/** 索引因条数/内存上限截断时，对未入索引文件按需磁盘扫描补齐结果 */
async function searchOverflowOnDisk(index, lowerQuery, results, max, isCancelled) {
  const filePaths = [];
  if (!(await collectSearchFiles(index.root, filePaths, isCancelled))) return results;
  const overflow = filePaths.filter((filePath) => !index.files.has(searchPathKey(filePath)));
  for (let i = 0; i < overflow.length; i += SEARCH_CONCURRENCY) {
    if (results.length >= max || isCancelled()) break;
    const batch = overflow.slice(i, i + SEARCH_CONCURRENCY);
    const perFile = await Promise.all(
      batch.map(async (filePath) => {
        try {
          const info = await stat(filePath);
          if (!info.isFile() || info.size > SEARCH_MAX_FILE_BYTES) return [];
          const content = await readFile(filePath, 'utf-8');
          return collectMatches(
            filePath,
            content,
            content.toLowerCase(),
            lowerQuery,
            max - results.length,
            isCancelled,
          );
        } catch {
          return [];
        }
      }),
    );
    for (const hits of perFile) {
      for (const hit of hits) {
        results.push(hit);
        if (results.length >= max || isCancelled()) break;
      }
      if (results.length >= max || isCancelled()) break;
    }
  }
  return results;
}

async function searchWorkspaceFiles(root, query, options = {}) {
  if (!root || !query || query.trim().length === 0) return [];
  const max = options.max ?? SEARCH_MAX_RESULTS;
  const ttlMs = options.ttlMs ?? SEARCH_INDEX_TTL_MS;
  const isCancelled = options.isCancelled ?? (() => false);
  const index = getSearchIndex(root, true, options.maxIndexEntries ?? SEARCH_INDEX_MAX_ENTRIES);
  if (!index.lastScanAt || ttlMs <= 0 || Date.now() - index.lastScanAt > ttlMs) {
    const ok = await refreshSearchIndex(index, isCancelled);
    if (!ok) return [];
  }
  const lowerQuery = query.toLowerCase();
  const results = await searchIndexEntries(index, lowerQuery, max, isCancelled);
  if (!index.truncated || results.length >= max || isCancelled()) return results;
  return searchOverflowOnDisk(index, lowerQuery, results, max, isCancelled);
}

/** 仅用于诊断与测试：查看某工作区搜索索引的条目数/内存/截断状态 */
function getSearchIndexStats(root) {
  const index = getSearchIndex(root, false);
  if (!index) return null;
  return { entries: index.files.size, totalBytes: index.totalBytes, truncated: index.truncated };
}

// 同一窗口发起新搜索时取消旧遍历
const searchSeqBySender = new Map();

ipcMain.handle('search:files', async (event, root, query) => {
  assertTrustedSender(event);
  if (!root || !query || query.trim().length === 0) return [];
  const senderId = event.sender?.id ?? 0;
  const seq = (searchSeqBySender.get(senderId) ?? 0) + 1;
  searchSeqBySender.set(senderId, seq);
  const isCancelled = () => searchSeqBySender.get(senderId) !== seq;
  try {
    return await searchWorkspaceFiles(root, query, {
      max: SEARCH_MAX_RESULTS,
      isCancelled,
    });
  } finally {
    if (searchSeqBySender.get(senderId) === seq) searchSeqBySender.delete(senderId);
  }
});

/** 写盘/创建后精确更新索引条目（已知内容，无需重新读盘） */
function updateSearchIndexForFile(filePath, content) {
  if (typeof content !== 'string') return;
  const indexes = findSearchIndexesForPath(filePath);
  if (indexes.length === 0) return;
  const key = searchPathKey(filePath);
  const searchable = isSearchableFile(basename(filePath));
  let info = null;
  try {
    info = statSync(filePath);
  } catch {
    /* 文件可能不可读 */
  }
  for (const index of indexes) {
    if (!searchable) {
      removeSearchIndexEntry(index, key);
      continue;
    }
    const size = info && info.isFile() ? info.size : Buffer.byteLength(content, 'utf-8');
    if (size > SEARCH_MAX_FILE_BYTES) {
      removeSearchIndexEntry(index, key);
      continue;
    }
    const existing = index.files.get(key);
    if (!existing && index.files.size >= index.maxEntries) {
      index.truncated = true;
      continue;
    }
    const fields = buildSearchCacheFields(filePath, content, existing?.bytes ?? 0);
    if (!fields) {
      removeSearchIndexEntry(index, key);
      index.truncated = true;
      continue;
    }
    setSearchIndexEntry(index, key, {
      path: filePath,
      mtimeMs: info && info.isFile() ? info.mtimeMs : -1,
      size,
      ...fields,
    });
  }
}

/** 删除单个文件后移除其索引条目 */
function removeSearchIndexFile(filePath) {
  const key = searchPathKey(filePath);
  for (const index of findSearchIndexesForPath(filePath)) {
    removeSearchIndexEntry(index, key);
  }
}

/** 删除目录后移除其下所有索引条目 */
function removeSearchIndexTree(dirPath) {
  const dirKey = searchPathKey(dirPath);
  const prefix = `${dirKey}/`;
  for (const index of findSearchIndexesForPath(dirPath)) {
    for (const key of [...index.files.keys()]) {
      if (key === dirKey || key.startsWith(prefix)) removeSearchIndexEntry(index, key);
    }
  }
}

/** 重命名文件/目录后迁移索引条目（保留已缓存内容） */
function renameSearchIndexPath(oldPath, newPath) {
  const oldKey = searchPathKey(oldPath);
  const newKey = searchPathKey(newPath);
  const oldPrefix = `${oldKey}/`;
  let moved = false;
  for (const index of findSearchIndexesForPath(oldPath)) {
    const affected = [];
    for (const [key, entry] of index.files) {
      if (key === oldKey || key.startsWith(oldPrefix)) affected.push([key, entry]);
    }
    for (const [key, entry] of affected) {
      const suffix = key === oldKey ? '' : key.slice(oldKey.length);
      const entryNewPath = suffix ? join(newPath, ...suffix.split('/').filter(Boolean)) : newPath;
      const entryNewKey = `${newKey}${suffix}`;
      removeSearchIndexEntry(index, key);
      moved = true;
      if (!isSearchableFile(basename(entryNewPath))) continue;
      let mtimeMs = entry.mtimeMs;
      let size = entry.size;
      try {
        const info = statSync(entryNewPath);
        if (info.isFile()) {
          mtimeMs = info.mtimeMs;
          size = info.size;
        }
      } catch {
        /* 保留原有元数据 */
      }
      setSearchIndexEntry(index, entryNewKey, { ...entry, path: entryNewPath, mtimeMs, size });
    }
  }
  return moved;
}

// 语言切换 → 重建菜单
ipcMain.on('language:changed', (_e, lang) => {
  // 可在后续需要时重建 Electron 菜单
});

// 插件系统
ipcMain.handle('plugins:openDir', async (event) => {
  assertTrustedSender(event);
  try {
    await mkdir(pluginsDir, { recursive: true });
    await shell.openPath(pluginsDir);
  } catch {
    // 静默失败
  }
});

ipcMain.handle('plugins:scan', async (event) => {
  assertTrustedSender(event);
  try {
    await mkdir(pluginsDir, { recursive: true });
    const entries = await readdir(pluginsDir, { withFileTypes: true });
    const plugins = [];
    for (const entry of entries) {
      if (entry.isDirectory()) {
        // 先尝试 manifest.json（新版），再尝试 plugin.json（旧版兼容）
        let manifest = null;
        for (const name of ['manifest.json', 'plugin.json']) {
          const fp = join(pluginsDir, entry.name, name);
          try {
            manifest = JSON.parse(await readFile(fp, 'utf-8'));
            break;
          } catch {
            /* try next */
          }
        }
        if (manifest) {
          plugins.push({
            id: entry.name,
            name: manifest.name || entry.name,
            version: manifest.version || '0.0.0',
            description: manifest.description || '',
            entry: manifest.entry || manifest.main || 'index.js',
          });
        } else {
          // 无任何 manifest 文件，尝试直接加载 index.js
          plugins.push({
            id: entry.name,
            name: entry.name,
            version: '0.0.0',
            description: '',
            entry: 'index.js',
          });
        }
      }
    }
    return plugins;
  } catch {
    return [];
  }
});

// ===== Title Bar 覆盖色更新 =====
// ===== 窗口控制（Windows frameless 使用） =====
ipcMain.handle('window:minimize', () => {
  const win = BrowserWindow.getFocusedWindow();
  if (win) win.minimize();
});

ipcMain.handle('window:maximize', () => {
  const win = BrowserWindow.getFocusedWindow();
  if (win) {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  }
});

ipcMain.handle('window:close', (event) => {
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  if (win) win.close();
});

// 渲染进程确认关闭结果：allow=false 时保持窗口（用户取消或保存失败）
ipcMain.handle('window:confirmClose', (event, allow) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !allow) return;
  win.__allowClose = true;
  win.close();
});

ipcMain.handle('window:isMaximized', () => {
  const win = BrowserWindow.getFocusedWindow();
  return win ? win.isMaximized() : false;
});

// ===== 下载更新 =====
const APP_REPO_RELEASE_PREFIX = '/jauxgit/editor-app/releases/download/';
const ALLOWED_RELEASE_CDN_HOSTS = new Set([
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);
const MAX_DOWNLOAD_REDIRECTS = 5;
const MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024;
const DOWNLOAD_IDLE_TIMEOUT_MS = 60 * 1000;
// 本次运行中由 download:start 成功写盘的安装包路径
const trustedInstallers = new Set();

function parseHttpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

// 初始下载地址只允许本应用的 GitHub Release 资产路径
function isAllowedDownloadUrl(rawUrl) {
  const parsed = parseHttpsUrl(rawUrl);
  if (!parsed) return false;
  return (
    parsed.hostname.toLowerCase() === 'github.com' &&
    parsed.pathname.startsWith(APP_REPO_RELEASE_PREFIX)
  );
}

// 重定向目标：github.com 仅限本仓库 Release 路径；或 GitHub Release 资产 CDN
function isAllowedReleaseRedirectUrl(rawUrl) {
  const parsed = parseHttpsUrl(rawUrl);
  if (!parsed) return false;
  const host = parsed.hostname.toLowerCase();
  if (host === 'github.com') {
    return parsed.pathname.startsWith(APP_REPO_RELEASE_PREFIX);
  }
  return ALLOWED_RELEASE_CDN_HOSTS.has(host);
}

function readHeaderValue(headers, name) {
  if (!headers) return undefined;
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function parseContentLength(headers) {
  const raw = readHeaderValue(headers, 'content-length');
  if (raw === undefined || raw === null || raw === '') return 0;
  const total = Number.parseInt(String(raw), 10);
  return Number.isFinite(total) && total > 0 ? total : 0;
}

function writeStreamChunk(stream, chunk) {
  return new Promise((resolvePromise, rejectPromise) => {
    stream.write(chunk, (err) => {
      if (err) rejectPromise(err);
      else resolvePromise();
    });
  });
}

function endWriteStream(stream) {
  return new Promise((resolvePromise, rejectPromise) => {
    if (!stream) {
      resolvePromise();
      return;
    }
    let finished = false;
    let closed = Boolean(stream.closed);
    const cleanup = () => {
      stream.off('error', onError);
      stream.off('finish', onFinish);
      stream.off('close', onClose);
    };
    const checkDone = () => {
      if (finished && closed) {
        cleanup();
        resolvePromise();
      }
    };
    const onError = (err) => {
      cleanup();
      rejectPromise(err);
    };
    const onFinish = () => {
      finished = true;
      checkDone();
    };
    const onClose = () => {
      closed = true;
      checkDone();
    };
    stream.once('error', onError);
    stream.once('finish', onFinish);
    if (!closed) stream.once('close', onClose);
    stream.end();
  });
}

function destroyWriteStream(stream) {
  return new Promise((resolvePromise) => {
    if (!stream || stream.destroyed) return resolvePromise();
    stream.once('close', () => resolvePromise());
    stream.destroy();
  });
}

const TRANSIENT_RENAME_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

async function renameWithRetry(fromPath, toPath, maxAttempts = 5) {
  let delayMs = 100;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await rename(fromPath, toPath);
      return;
    } catch (err) {
      if (!TRANSIENT_RENAME_CODES.has(err?.code) || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, delayMs));
      delayMs *= 2;
    }
  }
}

// 走 Chromium 原生网络栈（自动继承系统代理），redirect: 'manual' 下逐跳同步校验并跟随。
// Electron 要求 followRedirect() 必须在 redirect 事件内同步调用，否则重定向会被取消。
function downloadAllowedRelease(initialUrl, { partPath, filePath, sendProgress }) {
  return new Promise((resolvePromise) => {
    let settled = false;
    let request = null;
    let response = null;
    let stream = null;
    let writeChain = Promise.resolve();
    let downloaded = 0;
    let total = 0;
    let redirectCount = 0;
    let currentUrl = initialUrl;
    let responseEnded = false;
    let idleTimer = null;

    const clearIdleTimer = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const armIdleTimer = () => {
      clearIdleTimer();
      idleTimer = setTimeout(() => fail('download_timeout'), DOWNLOAD_IDLE_TIMEOUT_MS);
      idleTimer.unref?.();
    };

    const cleanupPart = async () => {
      clearIdleTimer();
      await destroyWriteStream(stream);
      stream = null;
      try {
        await unlink(partPath);
      } catch {
        /* 清理失败忽略 */
      }
    };

    const fail = (reason, err) => {
      if (settled) return;
      settled = true;
      if (err) {
        console.error('[main] download:start failed:', reason, err);
      } else {
        console.error('[main] download:start failed:', reason);
      }
      try {
        request?.abort?.();
      } catch {
        /* ignore */
      }
      try {
        response?.destroy?.();
      } catch {
        /* ignore */
      }
      cleanupPart().then(() => resolvePromise({ success: false, reason }));
    };

    const succeed = async () => {
      if (settled) return;
      await writeChain;
      if (settled) return;
      try {
        await endWriteStream(stream);
        stream = null;
        // 完整写入后原子替换目标文件（不预先删除旧文件）；Windows 下遇杀软短暂占用时退避重试
        await renameWithRetry(partPath, filePath);
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err), err);
        return;
      }
      if (settled) return;
      settled = true;
      clearIdleTimer();
      const realFilePath = resolveRealTargetPath(filePath);
      if (realFilePath) trustedInstallers.add(realFilePath);
      sendProgress({
        done: true,
        filePath,
        received: downloaded,
        total: downloaded,
        percent: 100,
      });
      resolvePromise({ success: true, filePath });
    };

    request = net.request({ url: initialUrl, redirect: 'manual' });

    request.on('redirect', (_statusCode, _method, redirectUrl) => {
      if (settled) return;
      armIdleTimer();
      if (typeof redirectUrl !== 'string' || redirectUrl.trim() === '') {
        fail('invalid_redirect');
        return;
      }
      if (redirectCount >= MAX_DOWNLOAD_REDIRECTS) {
        fail('too_many_redirects');
        return;
      }
      let nextUrl;
      try {
        nextUrl = new URL(redirectUrl, currentUrl).toString();
      } catch {
        fail('invalid_redirect');
        return;
      }
      if (!isAllowedReleaseRedirectUrl(nextUrl)) {
        fail('untrusted_redirect');
        return;
      }
      redirectCount += 1;
      currentUrl = nextUrl;
      request.followRedirect();
    });

    request.on('response', (incoming) => {
      if (settled) {
        try {
          incoming.destroy?.();
        } catch {
          /* ignore */
        }
        return;
      }
      response = incoming;

      const status = Number(incoming.statusCode) || 0;
      if (status < 200 || status >= 300) {
        fail(`HTTP ${status}`);
        return;
      }

      total = parseContentLength(incoming.headers);
      if (total > MAX_DOWNLOAD_BYTES) {
        fail('file_too_large');
        return;
      }

      try {
        stream = createWriteStream(partPath, { flags: 'wx' });
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err), err);
        return;
      }
      stream.on('error', (err) => {
        fail(err instanceof Error ? err.message : String(err), err);
      });

      armIdleTimer();

      // Electron IncomingMessage 契约要求 end 必须在 data 之前注册
      incoming.on('end', () => {
        responseEnded = true;
        clearIdleTimer();
        const hasContentEncoding = Boolean(readHeaderValue(incoming.headers, 'content-encoding'));
        if (!hasContentEncoding && total > 0 && downloaded !== total) {
          fail('download_incomplete');
          return;
        }
        void succeed();
      });

      incoming.on('aborted', () => {
        fail('download_aborted');
      });

      incoming.on('error', (err) => {
        fail(err instanceof Error ? err.message : String(err), err);
      });

      incoming.on('close', () => {
        if (!responseEnded) fail('download_incomplete');
      });

      incoming.on('data', (chunk) => {
        if (settled) return;
        armIdleTimer();
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        downloaded += buf.length;
        if (downloaded > MAX_DOWNLOAD_BYTES) {
          fail('file_too_large');
          return;
        }
        // 写盘期间暂停响应流，避免磁盘慢时把整包缓冲进内存
        if (typeof incoming.pause === 'function') incoming.pause();
        // 串行写入，保证分片顺序并避免并发 write 交错
        writeChain = writeChain
          .then(() => {
            if (settled || !stream) return;
            return writeStreamChunk(stream, buf);
          })
          .then(() => {
            if (!settled && typeof incoming.resume === 'function') incoming.resume();
          })
          .catch((err) => {
            fail(err instanceof Error ? err.message : String(err), err);
          });
        if (total > 0) {
          sendProgress({
            received: downloaded,
            total,
            percent: Math.min(100, Math.round((downloaded / total) * 100)),
          });
        }
      });
    });

    request.on('error', (err) => {
      fail(err instanceof Error ? err.message : String(err), err);
    });

    request.on('abort', () => {
      fail('download_aborted');
    });

    // 注意：Electron 的 ClientRequest 继承自 Writable({ autoDestroy: true })，
    // 无请求体的 GET 在 request.end() 结束后会立即触发可写流的 close 事件，
    // 远早于服务器返回 redirect/response，不能把 request 的 close 当作下载失败。
    // 网络故障由 request.on('error') 捕获，卡死由 idleTimer 兜底。

    armIdleTimer();
    request.end();
  });
}

// 只负责下载到 userData/updates，不再自动打开安装界面。
// 静默安装 + 重启由 installAndRestart 处理。
ipcMain.handle('download:start', async (event, payload) => {
  assertTrustedSender(event);
  const { url, filename } = payload || {};
  if (!isAllowedDownloadUrl(url)) {
    return { success: false, reason: 'untrusted_download_url' };
  }

  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  if (!win) return { success: false, reason: 'no_window' };

  const updatesDir = join(app.getPath('userData'), 'updates');
  await mkdir(updatesDir, { recursive: true });
  const safeName = (typeof filename === 'string' && filename ? filename : 'MarkEdit.Setup.exe')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '');
  const filePath = join(updatesDir, safeName || 'MarkEdit.Setup.exe');
  // 每次下载使用独立临时文件，避免同名并发下载互相删除/破坏
  const partPath = `${filePath}.${randomBytes(6).toString('hex')}.part`;
  const sendProgress = (data) => {
    if (!win.isDestroyed()) win.webContents.send('download:progress', data);
  };

  return downloadAllowedRelease(url, { partPath, filePath, sendProgress });
});

// 主进程发起的未保存确认：向发起窗口发 app:beforeUpdateInstall，等待 window:confirmUpdateInstall 回复。
const pendingUpdateConfirmations = new Map();

function requestUpdateInstallConfirmation(win) {
  return new Promise((resolvePromise) => {
    if (!win || win.isDestroyed?.() || win.webContents?.isDestroyed?.()) {
      resolvePromise(false);
      return;
    }
    const requestId = randomBytes(8).toString('hex');
    let settled = false;
    const finish = (allow) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pendingUpdateConfirmations.delete(requestId);
      resolvePromise(Boolean(allow));
    };
    const timer = setTimeout(() => finish(false), 10 * 60 * 1000);
    pendingUpdateConfirmations.set(requestId, finish);
    win.once?.('closed', () => finish(false));
    win.webContents.send('app:beforeUpdateInstall', requestId);
  });
}

ipcMain.handle('window:confirmUpdateInstall', (event, requestId, allow) => {
  assertTrustedSender(event);
  const finish = pendingUpdateConfirmations.get(requestId);
  if (!finish) return;
  finish(allow);
});

/**
 * 静默安装并重启：
 * - Windows NSIS: /S 静默 + 安装完成后自动启动（runAfterFinish）
 * - 先 spawn 安装程序，再退出当前进程，避免文件被占用
 */
ipcMain.handle('update:installAndRestart', async (event, installerPath) => {
  assertTrustedSender(event);
  if (!installerPath || typeof installerPath !== 'string') {
    return { success: false, reason: 'invalid_path' };
  }

  const updatesDir = join(app.getPath('userData'), 'updates');
  const realUpdatesDir = resolveRealTargetPath(updatesDir);
  const resolvedPath = resolveRealTargetPath(installerPath);
  if (
    !realUpdatesDir ||
    !resolvedPath ||
    !isPathInside(realUpdatesDir, resolvedPath) ||
    !trustedInstallers.has(resolvedPath)
  ) {
    return { success: false, reason: 'untrusted_installer' };
  }
  if (!existsSync(resolvedPath)) {
    return { success: false, reason: 'installer_not_found' };
  }

  // 先由主进程强制确认未保存文档，任何调用方都无法绕过
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  const confirmed = await requestUpdateInstallConfirmation(win);
  if (!confirmed) {
    return { success: false, reason: 'canceled' };
  }

  try {
    const platform = process.platform;
    let child;

    if (platform === 'win32') {
      // NSIS silent install. /S = silent; electron-builder keeps previous install dir.
      // Detached so installer continues after we quit.
      child = spawn(resolvedPath, ['/S'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
    } else if (platform === 'darwin') {
      // macOS: open the dmg/pkg — silent overwrite is limited without elevated tools
      child = spawn('open', [resolvedPath], {
        detached: true,
        stdio: 'ignore',
      });
    } else {
      // Linux AppImage or generic executable
      child = spawn(resolvedPath, [], {
        detached: true,
        stdio: 'ignore',
      });
    }

    // spawn 的错误通过异步 error 事件返回，必须等待成功启动后才退出应用
    const spawned = await new Promise((resolvePromise) => {
      let settled = false;
      const finish = (ok, reason) => {
        if (settled) return;
        settled = true;
        resolvePromise({ ok, reason });
      };
      child.once('spawn', () => finish(true));
      child.once('error', (err) => {
        finish(false, err instanceof Error ? err.message : String(err));
      });
    });

    if (!spawned.ok) {
      return { success: false, reason: spawned.reason || 'spawn_failed' };
    }

    child.unref();

    // 安装流程不再询问未保存文档（用户已确认更新），放行关闭拦截
    BrowserWindow.getAllWindows().forEach((win) => {
      win.__allowClose = true;
    });

    // Give the installer a moment to start, then quit so files can be replaced
    setTimeout(() => {
      app.quit();
    }, 400);

    return { success: true };
  } catch (err) {
    return { success: false, reason: err instanceof Error ? err.message : String(err) };
  }
});

// ===== 文档多格式导出（HTML / PDF / DOCX / PNG / TXT） =====
const MAX_EXPORT_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_EXPORT_OUTPUT_BYTES = 128 * 1024 * 1024;
const MAX_EXPORT_HTML_BYTES = 64 * 1024 * 1024;
// 2x DPR 下 8000 CSS px = 16000 物理像素，安全落在常见 GPU 16384 纹理上限内
const MAX_PNG_CAPTURE_HEIGHT = 8000;
const EXPORT_RENDER_TIMEOUT_MS = 30 * 1000;

const ALLOWED_PDF_PAGE_SIZES = new Set(['A3', 'A4', 'A5', 'Letter', 'Legal']);
const PDF_MARGIN_PRESETS = {
  default: { marginType: 'custom', top: 0.7, bottom: 0.7, left: 0.6, right: 0.6 },
  narrow: { marginType: 'custom', top: 0.45, bottom: 0.45, left: 0.4, right: 0.4 },
  wide: { marginType: 'custom', top: 1.0, bottom: 1.0, left: 0.9, right: 0.9 },
  none: { marginType: 'none' },
};

function escapeHtmlText(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isInsideAppPath(realTarget) {
  const realApp = resolveRealTargetPath(app.getAppPath());
  return Boolean(realApp && isPathWithin(realApp, realTarget));
}

// 导出目标路径校验：经 showSaveDialog 选定后仍须验证 canonical 路径且避开敏感/应用目录；
// 不写入 trustedRoots，仅授权本次导出落盘。
function resolveExportTargetPath(filePath) {
  const real = resolveRealTargetPath(filePath);
  if (!real) return null;
  if (
    isSensitivePath(real) ||
    isInsideUserData(real) ||
    isInsidePluginsDir(real) ||
    isInsideAppPath(real)
  ) {
    return null;
  }
  return real;
}

async function writeAtomicExportFile(realTargetPath, data) {
  const partPath = `${realTargetPath}.${randomBytes(6).toString('hex')}.part`;
  try {
    await writeFile(partPath, data, { flag: 'wx' });
    await renameWithRetry(partPath, realTargetPath);
  } catch (err) {
    try {
      await unlink(partPath);
    } catch {
      /* ignore */
    }
    throw err;
  }
}

function buildPdfPrintOptions(rawOptions = {}) {
  const pageSize = ALLOWED_PDF_PAGE_SIZES.has(rawOptions.pageSize)
    ? rawOptions.pageSize
    : 'A4';
  const landscape = Boolean(rawOptions.landscape);
  const marginsKey =
    typeof rawOptions.marginsType === 'string' && rawOptions.marginsType in PDF_MARGIN_PRESETS
      ? rawOptions.marginsType
      : 'default';
  const displayHeaderFooter =
    Boolean(rawOptions.displayHeaderFooter) && marginsKey !== 'none';
  const printBackground = rawOptions.printBackground !== false;
  const safeTitle = escapeHtmlText(rawOptions.headerTitle || '').slice(0, 120);

  const opts = {
    pageSize,
    landscape,
    printBackground,
    margins: { ...PDF_MARGIN_PRESETS[marginsKey] },
    displayHeaderFooter,
  };

  if (displayHeaderFooter) {
    opts.headerTemplate = `<div style="width:100%;font-size:8px;color:#64748b;padding:0 16mm;display:flex;justify-content:space-between;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;"><span>${safeTitle}</span><span class="date"></span></div>`;
    opts.footerTemplate = `<div style="width:100%;font-size:8px;color:#64748b;padding:0 16mm;display:flex;justify-content:flex-end;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>`;
  }

  return opts;
}

function withTimeout(promise, ms, timeoutMessage) {
  return new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => rejectPromise(new Error(timeoutMessage)), ms);
    timer.unref?.();
    Promise.resolve(promise).then(
      (val) => {
        clearTimeout(timer);
        resolvePromise(val);
      },
      (err) => {
        clearTimeout(timer);
        rejectPromise(err);
      },
    );
  });
}

async function withHiddenExportWindow(html, { width = 960, height = 1200 }, runner) {
  if (typeof html !== 'string' || html.length === 0) {
    throw new Error('empty_export_html');
  }
  if (Buffer.byteLength(html, 'utf8') > MAX_EXPORT_HTML_BYTES) {
    throw new Error('export_html_too_large');
  }

  const tempHtmlPath = join(
    tmpdir(),
    `markedit-export-${randomBytes(8).toString('hex')}.html`,
  );
  const tempFileUrl = pathToFileURL(tempHtmlPath).toString();
  const partitionName = `markedit-export-${randomBytes(6).toString('hex')}`;
  const exportSession = session?.fromPartition?.(partitionName) ?? null;
  let exportWin = null;

  try {
    await writeFile(tempHtmlPath, html, { encoding: 'utf8', flag: 'wx', mode: 0o600 });

    // 隔离导出会话：仅放行当前临时 HTML 文件自身、data: 与常规 http(s): 外链图片，
    // 严格拦截其余所有 file://（防绕过 trustedRoots 读本机图片及 Windows SMB NTLM 泄露）、
    // markedit://、blob: 及未知协议子资源请求。
    if (exportSession?.webRequest?.onBeforeRequest) {
      exportSession.webRequest.onBeforeRequest((details, callback) => {
        const reqUrl = typeof details?.url === 'string' ? details.url : '';
        const allowed =
          reqUrl === tempFileUrl ||
          reqUrl.startsWith('data:') ||
          reqUrl.startsWith('https://') ||
          reqUrl.startsWith('http://');
        callback({ cancel: !allowed });
      });
    }

    exportWin = new BrowserWindow({
      show: false,
      width,
      height,
      useContentSize: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        ...(exportSession ? { session: exportSession } : { partition: partitionName }),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false,
        webgl: false,
        plugins: false,
      },
    });

    exportWin.webContents.setWindowOpenHandler?.(() => ({ action: 'deny' }));
    exportWin.webContents.on?.('will-navigate', (navEvent, targetUrl) => {
      if (targetUrl !== tempFileUrl) {
        navEvent.preventDefault();
      }
    });

    await withTimeout(
      exportWin.loadFile(tempHtmlPath),
      EXPORT_RENDER_TIMEOUT_MS,
      'export_render_timeout',
    );

    return await runner(exportWin);
  } finally {
    if (exportSession?.webRequest?.onBeforeRequest) {
      try {
        exportSession.webRequest.onBeforeRequest(null);
      } catch {
        /* ignore */
      }
    }
    if (exportWin && !exportWin.isDestroyed?.()) {
      try {
        exportWin.destroy();
      } catch {
        /* ignore */
      }
    }
    try {
      await unlink(tempHtmlPath);
    } catch {
      /* ignore */
    }
  }
}

// 受控本地图片读取（供自包含 HTML / PDF / PNG / DOCX 导出内联图片）
ipcMain.handle('export:readLocalImage', async (event, rawPath) => {
  assertTrustedSender(event);
  const real = isAllowedLocalAssetPath(rawPath);
  if (!real) return { ok: false, reason: 'forbidden' };

  try {
    const info = await stat(real);
    if (!info.isFile()) return { ok: false, reason: 'not_a_file' };
    if (info.size > MAX_EXPORT_IMAGE_BYTES) {
      return { ok: false, reason: 'image_too_large' };
    }
    const buf = await readFile(real);
    const mime = MIME_BY_EXTENSION[extname(real).toLowerCase()] || 'application/octet-stream';
    return {
      ok: true,
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      mime,
      byteLength: buf.length,
    };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
});

// 通用文本 / 二进制导出保存（HTML / DOCX / TXT）
ipcMain.handle('export:saveFile', async (event, payload) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  if (!win) return { ok: false, reason: 'no_window' };

  const { defaultPath, title, filters, content, bytes } = payload || {};
  let data;
  if (typeof content === 'string') {
    data = Buffer.from(content, 'utf8');
  } else if (bytes instanceof Uint8Array || Buffer.isBuffer(bytes)) {
    data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  } else if (Array.isArray(bytes)) {
    data = Buffer.from(bytes);
  } else {
    return { ok: false, reason: 'invalid_payload' };
  }

  if (data.byteLength > MAX_EXPORT_OUTPUT_BYTES) {
    return { ok: false, reason: 'export_too_large' };
  }

  const safeFilters =
    Array.isArray(filters) && filters.length > 0
      ? filters.filter(
          (f) => f && typeof f.name === 'string' && Array.isArray(f.extensions),
        )
      : [{ name: 'All Files', extensions: ['*'] }];

  const result = await dialog.showSaveDialog(win, {
    title: typeof title === 'string' && title ? title : 'Export',
    defaultPath: typeof defaultPath === 'string' ? defaultPath : undefined,
    filters: safeFilters,
  });
  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true };
  }

  const realTarget = resolveExportTargetPath(result.filePath);
  if (!realTarget) {
    return { ok: false, reason: 'forbidden' };
  }

  try {
    await writeAtomicExportFile(realTarget, data);
    return { ok: true, filePath: realTarget };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
});

// 导出 PDF：无 JS 隐藏窗口渲染 HTML 并调用 Chromium 原生 printToPDF
ipcMain.handle('export:pdf', async (event, payload) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  if (!win) return { ok: false, reason: 'no_window' };

  const { html, defaultPath, title, options } = payload || {};
  if (typeof html !== 'string' || html.length === 0) {
    return { ok: false, reason: 'empty_export_html' };
  }
  if (Buffer.byteLength(html, 'utf8') > MAX_EXPORT_HTML_BYTES) {
    return { ok: false, reason: 'export_html_too_large' };
  }

  const result = await dialog.showSaveDialog(win, {
    title: typeof title === 'string' && title ? title : 'Export PDF',
    defaultPath: typeof defaultPath === 'string' ? defaultPath : 'document.pdf',
    filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true };
  }

  const realTarget = resolveExportTargetPath(result.filePath);
  if (!realTarget) {
    return { ok: false, reason: 'forbidden' };
  }

  try {
    const printOptions = buildPdfPrintOptions(options);
    const pdfBuffer = await withHiddenExportWindow(
      html,
      { width: printOptions.landscape ? 1200 : 900, height: 1200 },
      async (exportWin) =>
        withTimeout(
          exportWin.webContents.printToPDF(printOptions),
          EXPORT_RENDER_TIMEOUT_MS,
          'pdf_print_timeout',
        ),
    );
    if (!pdfBuffer || pdfBuffer.byteLength === 0) {
      return { ok: false, reason: 'empty_pdf' };
    }
    await writeAtomicExportFile(realTarget, pdfBuffer);
    return { ok: true, filePath: realTarget };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
});

// 导出高清长图 PNG：无 JS 隐藏窗口 + CDP Page.captureScreenshot (2x DPR)
ipcMain.handle('export:png', async (event, payload) => {
  assertTrustedSender(event);
  const win =
    BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow();
  if (!win) return { ok: false, reason: 'no_window' };

  const { html, defaultPath, title, width } = payload || {};
  if (typeof html !== 'string' || html.length === 0) {
    return { ok: false, reason: 'empty_export_html' };
  }
  if (Buffer.byteLength(html, 'utf8') > MAX_EXPORT_HTML_BYTES) {
    return { ok: false, reason: 'export_html_too_large' };
  }

  const captureWidth = Math.min(Math.max(Number(width) || 860, 480), 1600);
  const result = await dialog.showSaveDialog(win, {
    title: typeof title === 'string' && title ? title : 'Export Image',
    defaultPath: typeof defaultPath === 'string' ? defaultPath : 'document.png',
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
  });
  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true };
  }

  const realTarget = resolveExportTargetPath(result.filePath);
  if (!realTarget) {
    return { ok: false, reason: 'forbidden' };
  }

  try {
    const { pngBuffer, truncated } = await withHiddenExportWindow(
      html,
      { width: captureWidth, height: 900 },
      async (exportWin) => {
        const dbg = exportWin.webContents.debugger;
        dbg.attach('1.3');
        try {
          const metrics = await withTimeout(
            dbg.sendCommand('Page.getLayoutMetrics'),
            EXPORT_RENDER_TIMEOUT_MS,
            'png_metrics_timeout',
          );
          const rawHeight = Math.ceil(
            metrics?.cssContentSize?.height ?? metrics?.contentSize?.height ?? 1200,
          );
          const captureHeight = Math.min(
            Math.max(rawHeight, 200),
            MAX_PNG_CAPTURE_HEIGHT,
          );
          const wasTruncated = rawHeight > MAX_PNG_CAPTURE_HEIGHT;

          await withTimeout(
            dbg.sendCommand('Emulation.setDeviceMetricsOverride', {
              width: captureWidth,
              height: captureHeight,
              deviceScaleFactor: 2,
              mobile: false,
            }),
            EXPORT_RENDER_TIMEOUT_MS,
            'png_metrics_override_timeout',
          );

          const shot = await withTimeout(
            dbg.sendCommand('Page.captureScreenshot', {
              format: 'png',
              captureBeyondViewport: true,
              fromSurface: true,
              clip: {
                x: 0,
                y: 0,
                width: captureWidth,
                height: captureHeight,
                scale: 1,
              },
            }),
            EXPORT_RENDER_TIMEOUT_MS,
            'png_capture_timeout',
          );
          if (!shot || typeof shot.data !== 'string' || shot.data.length === 0) {
            throw new Error('empty_png');
          }
          return {
            pngBuffer: Buffer.from(shot.data, 'base64'),
            truncated: wasTruncated,
          };
        } finally {
          try {
            if (dbg.isAttached?.()) dbg.detach();
          } catch {
            /* ignore */
          }
        }
      },
    );
    await writeAtomicExportFile(realTarget, pngBuffer);
    return { ok: true, filePath: realTarget, truncated };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
});

// ===== App Lifecycle =====
app.whenReady().then(() => {
  registerCustomProtocol();
  createWindow();

  // 由渲染进程主动拉取启动参数，避免 IPC 时序竞争

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// 供聚焦单元测试引用的纯逻辑辅助函数
export {
  buildPdfPrintOptions,
  buildUniqueImageFilename,
  detectImageExtension,
  extractExternalArgs,
  getImageExtension,
  getSearchIndexStats,
  isAllowedDownloadUrl,
  isAllowedReleaseRedirectUrl,
  isPathInside,
  isPathWithin,
  isSensitivePath,
  isTrustedSenderUrl,
  registerCustomProtocol,
  resolveExportTargetPath,
  resolveRealTargetPath,
  searchWorkspaceFiles,
};
