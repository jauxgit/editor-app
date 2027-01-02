import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';

// ===== 隔离环境：临时目录 + Electron 模拟（含 protocol.handle 捕获） =====

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'markedit-batch2-'));
const userDataDir = path.join(tmpRoot, 'user-data');
const homeDir = path.join(tmpRoot, 'home');
const appPathDir = path.join(tmpRoot, 'app');
const distDir = path.join(appPathDir, 'dist');
const pluginsDir = path.join(userDataDir, 'plugins');
for (const dir of [userDataDir, homeDir, appPathDir, distDir, pluginsDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

const ipcHandlers = new Map();
const protocolHandlers = new Map();
const messageBoxCalls = [];
let messageBoxResponse = 0;
let openDialogResult = { canceled: true, filePaths: [] };

class FakeBrowserWindow {
  static getAllWindows() {
    return [];
  }
  static getFocusedWindow() {
    return { isDestroyed: () => false, webContents: { isDestroyed: () => false, send() {} }, once() {} };
  }
  static fromWebContents() {
    return null;
  }
}

globalThis.__electronTestMock = {
  app: {
    isPackaged: true,
    commandLine: { appendSwitch() {} },
    requestSingleInstanceLock: () => false,
    quit() {},
    on() {},
    whenReady: () => ({ then() {} }),
    getPath: (name) => {
      if (name === 'userData') return userDataDir;
      if (name === 'home') return homeDir;
      if (name === 'documents') return path.join(tmpRoot, 'documents');
      return tmpRoot;
    },
    getAppPath: () => appPathDir,
  },
  BrowserWindow: FakeBrowserWindow,
  dialog: {
    showMessageBox: async (_win, opts) => {
      messageBoxCalls.push(opts);
      return { response: messageBoxResponse };
    },
    showOpenDialog: async () => openDialogResult,
    showSaveDialog: async () => ({ canceled: true }),
  },
  ipcMain: {
    handle: (channel, handler) => ipcHandlers.set(channel, handler),
    on: () => {},
  },
  Menu: { setApplicationMenu() {} },
  nativeImage: {
    createFromPath: () =>
      globalThis.__nativeImageNonEmpty
        ? { isEmpty: () => false, resize: () => ({ toPNG: () => Buffer.from([1, 2, 3]) }) }
        : { isEmpty: () => true, resize: () => ({ toPNG: () => Buffer.alloc(0) }) },
  },
  net: {
    fetch: async () => {
      throw new Error('net.fetch not mocked');
    },
  },
  protocol: {
    registerSchemesAsPrivileged() {},
    handle: (scheme, handler) => protocolHandlers.set(scheme, handler),
  },
  shell: { openExternal() {}, openPath: async () => '', trashItem: async () => {} },
  webUtils: { getPathForFile: () => '' },
};

globalThis.__pluginImportLog = [];
globalThis.__pluginBehavior = {};
globalThis.__pluginModuleFactory = (url) => {
  globalThis.__pluginImportLog.push(['import', url]);
  return {
    name: 'mock-external',
    version: '1.0.0',
    activate() {
      globalThis.__pluginImportLog.push(['activate', url]);
    },
    deactivate() {
      globalThis.__pluginImportLog.push(['deactivate', url]);
      if (globalThis.__pluginBehavior.throwOnDeactivate?.(url)) {
        throw new Error('deactivate boom');
      }
    },
  };
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'electron') {
      return { url: 'mock:electron', shortCircuit: true };
    }
    if (specifier.startsWith('markedit://plugins/')) {
      return { url: specifier, shortCircuit: true };
    }
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-zA-Z0-9]+$/.test(specifier)
    ) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        // fall through
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock:electron') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `const m = globalThis.__electronTestMock;
export const app = m.app;
export const BrowserWindow = m.BrowserWindow;
export const dialog = m.dialog;
export const ipcMain = m.ipcMain;
export const Menu = m.Menu;
export const nativeImage = m.nativeImage;
export const net = m.net;
export const protocol = m.protocol;
export const session = m.session;
export const shell = m.shell;
export const webUtils = m.webUtils;`,
      };
    }
    if (url.startsWith('markedit://plugins/')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `const plugin = globalThis.__pluginModuleFactory(${JSON.stringify(url)});
export default plugin;`,
      };
    }
    return nextLoad(url, context);
  },
});

const main = await import('../electron/main.js');
const markdown = await import('../src/lib/markdown.ts');
const updateLib = await import('../src/lib/update.ts');
const { PluginRegistry } = await import('../src/lib/pluginRegistry.ts');
const { useUpdateStore } = await import('../src/stores/updateStore.ts');

// 测试环境下 whenReady 不会触发，直接注册自定义协议处理器
main.registerCustomProtocol();

// ===== 通用辅助 =====

const trustedEvent = (url = 'markedit://app/index.html') => ({
  senderFrame: { url },
  sender: { id: 1 },
});

function freshDir(name) {
  const dir = path.join(tmpRoot, `${name}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function trustFolder(folderPath) {
  openDialogResult = { canceled: false, filePaths: [folderPath] };
  return ipcHandlers.get('dialog:openFolder')(trustedEvent());
}

function resetDialog() {
  messageBoxResponse = 0;
  messageBoxCalls.length = 0;
  openDialogResult = { canceled: true, filePaths: [] };
}

const protocolHandler = () => protocolHandlers.get('markedit');

async function withWindow(api, fn) {
  const original = globalThis.window;
  globalThis.window = { electronAPI: api };
  try {
    return await fn(api);
  } finally {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  }
}

// ===== P2-3：markedit:// 解码与防穿越 =====

test('markedit protocol decodes spaces/CJK and blocks traversal/unknown hosts', async () => {
  resetDialog();
  fs.writeFileSync(path.join(distDir, 'index.html'), '<html>root</html>', 'utf8');
  fs.writeFileSync(path.join(distDir, '中文 页面.html'), '<html>cjk</html>', 'utf8');
  fs.writeFileSync(path.join(appPathDir, 'secret.txt'), 'top-secret', 'utf8');
  fs.writeFileSync(path.join(tmpRoot, 'secret.txt'), 'top-secret', 'utf8');
  const handler = protocolHandler();
  assert.ok(handler, 'markedit protocol handler must be registered');

  const root = await handler({ url: 'markedit://app/index.html' });
  assert.equal(root.status, 200);
  assert.match(await root.text(), /root/);

  const slash = await handler({ url: 'markedit://app/' });
  assert.equal(slash.status, 200);

  const cjk = await handler({ url: 'markedit://app/%E4%B8%AD%E6%96%87%20%E9%A1%B5%E9%9D%A2.html' });
  assert.equal(cjk.status, 200);
  assert.match(await cjk.text(), /cjk/);
  assert.equal(cjk.headers.get('content-type'), 'text/html');

  const badEncoding = await handler({ url: 'markedit://app/%E0%A4%A' });
  assert.equal(badEncoding.status, 400);

  // WHATWG URL 会先把 %2e%2e 规范化为 /secret.txt（仍受限于 distDir，不能越界），
  // 而编码的斜杠会保留 `..` 段并触发显式拒绝。
  const dotSegment = await handler({ url: 'markedit://app/%2e%2e/secret.txt' });
  assert.ok([403, 404].includes(dotSegment.status));
  assert.equal((await dotSegment.text()).includes('top-secret'), false);

  const encodedSlashTraversal = await handler({ url: 'markedit://app/a%2f..%2fsecret.txt' });
  assert.equal(encodedSlashTraversal.status, 403);

  const unknownHost = await handler({ url: 'markedit://evil.example/index.html' });
  assert.equal(unknownHost.status, 403);

  const bareHost = await handler({ url: 'markedit:///index.html' });
  assert.equal(bareHost.status, 403);

  const missing = await handler({ url: 'markedit://app/missing.html' });
  assert.equal(missing.status, 404);
});

// ===== P2-2：受控本地图片路由 =====

test('markedit local-asset only serves whitelisted images inside trusted boundaries', async (t) => {
  resetDialog();
  const workspace = freshDir('asset-workspace');
  await trustFolder(workspace);
  const assetsDir = path.join(workspace, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const pngPath = path.join(assetsDir, 'pic.png');
  fs.writeFileSync(pngPath, pngBytes);
  fs.writeFileSync(path.join(assetsDir, 'pic.svg'), '<svg/>', 'utf8');
  fs.writeFileSync(path.join(assetsDir, 'note.txt'), 'secret text', 'utf8');
  const handler = protocolHandler();
  const assetUrl = (p) => `markedit://local-asset/?path=${encodeURIComponent(p)}`;

  const ok = await handler({ url: assetUrl(pngPath) });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), pngBytes);

  const svg = await handler({ url: assetUrl(path.join(assetsDir, 'pic.svg')) });
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');

  const text = await handler({ url: assetUrl(path.join(assetsDir, 'note.txt')) });
  assert.equal(text.status, 403);

  const outside = freshDir('asset-outside');
  const outsidePng = path.join(outside, 'outside.png');
  fs.writeFileSync(outsidePng, pngBytes);
  assert.equal((await handler({ url: assetUrl(outsidePng) })).status, 403);

  // 含 .. 的原始路径被拒绝
  const withDotDot = `${assetsDir}${path.sep}..${path.sep}assets${path.sep}pic.png`;
  assert.equal((await handler({ url: assetUrl(withDotDot) })).status, 403);

  // 敏感目录（home）里的图片也不允许
  const homePng = path.join(homeDir, 'secret.png');
  fs.writeFileSync(homePng, pngBytes);
  assert.equal((await handler({ url: assetUrl(homePng) })).status, 403);

  // 文件对话框打开的单个文件 → 同目录图片允许，非图片仍拒绝
  const singleDir = freshDir('asset-single');
  const docPath = path.join(singleDir, 'note.md');
  fs.writeFileSync(docPath, '# doc', 'utf8');
  const siblingPng = path.join(singleDir, 'img.png');
  fs.writeFileSync(siblingPng, pngBytes);
  fs.writeFileSync(path.join(singleDir, 'secret.txt'), 'secret', 'utf8');
  resetDialog();
  openDialogResult = { canceled: false, filePaths: [docPath] };
  await ipcHandlers.get('dialog:openFile')(trustedEvent());
  assert.equal((await handler({ url: assetUrl(siblingPng) })).status, 200);
  assert.equal((await handler({ url: assetUrl(path.join(singleDir, 'secret.txt')) })).status, 403);

  // 工作区内指向外部的符号链接图片被拒绝
  let symlinkOk = true;
  try {
    fs.symlinkSync(outsidePng, path.join(assetsDir, 'link.png'), 'file');
  } catch {
    symlinkOk = false;
  }
  if (symlinkOk) {
    assert.equal((await handler({ url: assetUrl(path.join(assetsDir, 'link.png')) })).status, 403);
  } else {
    t.diagnostic('symlinks not supported; skipped symlink assertion');
  }
});

test('markedit plugins route serves decoded plugin files and blocks traversal', async () => {
  resetDialog();
  const pluginDir = path.join(pluginsDir, 'demo-plugin');
  fs.mkdirSync(pluginDir, { recursive: true });
  const pluginFile = path.join(pluginDir, 'index.js');
  const originalPluginSource = 'export default { name: "demo" }';
  fs.writeFileSync(pluginFile, originalPluginSource, 'utf8');
  const handler = protocolHandler();

  const ok = await handler({
    url: 'markedit://plugins/demo-plugin/index.js?v=7',
  });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /demo/);
  assert.equal(ok.headers.get('content-type'), 'text/javascript');

  const traversal = await handler({
    url: 'markedit://plugins/demo-plugin%2f..%2f..%2fsecret.txt',
  });
  assert.equal(traversal.status, 403);

  const badEncoding = await handler({ url: 'markedit://plugins/%E0%A4%A' });
  assert.equal(badEncoding.status, 400);

  // 打包后 pluginsDir 位于 userData/plugins：IPC 写入/删除仍被拒绝
  await assert.rejects(
    () => ipcHandlers.get('file:write')(trustedEvent(), pluginFile, 'hacked'),
    /not trusted/,
  );
  assert.equal(await ipcHandlers.get('file:delete')(trustedEvent(), pluginFile), false);
  assert.equal(fs.readFileSync(pluginFile, 'utf8'), originalPluginSource);
});

// ===== P2-1：图片 IPC 统一返回结构 =====

test('image IPC returns unified success and failure structures', async () => {
  resetDialog();
  const workspace = freshDir('image-result-ws');
  await trustFolder(workspace);
  const writeBase64 = ipcHandlers.get('image:writeBase64');
  const dataUrl = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]).toString('base64')}`;

  globalThis.__nativeImageNonEmpty = false;
  const ok = await writeBase64(trustedEvent(), workspace, dataUrl, 'image.png');
  assert.equal(ok.success, true);
  assert.equal(ok.relativePath, `assets/images/${ok.filename}`);
  assert.equal(ok.thumbnailPath, null);
  assert.match(ok.filename, /\.png$/);
  assert.equal(fs.existsSync(ok.path), true);
  assert.equal(ok.path, path.join(workspace, 'assets', 'images', ok.filename));

  globalThis.__nativeImageNonEmpty = true;
  const withThumb = await writeBase64(trustedEvent(), workspace, dataUrl, 'image.png');
  assert.equal(withThumb.success, true);
  assert.equal(
    withThumb.thumbnailPath,
    `assets/images/thumb/${withThumb.filename.replace(/\.[^.]+$/, '')}_thumb.png`,
  );
  globalThis.__nativeImageNonEmpty = false;

  const untrusted = path.join(freshDir('image-result-untrusted'), 'ws');
  fs.mkdirSync(untrusted, { recursive: true });
  messageBoxResponse = 0;
  const denied = await writeBase64(trustedEvent(), untrusted, dataUrl, 'a.png');
  assert.deepEqual(denied, {
    success: false,
    relativePath: '',
    thumbnailPath: null,
    filename: '',
    reason: 'forbidden',
  });

  const copyImage = ipcHandlers.get('image:copy');
  const source = path.join(workspace, 'source.png');
  fs.writeFileSync(source, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const copied = await copyImage(trustedEvent(), source, workspace);
  assert.equal(copied.success, true);
  assert.equal(copied.relativePath, `assets/images/${copied.filename}`);
  assert.equal(fs.existsSync(copied.path), true);

  const badSource = await copyImage(trustedEvent(), path.join(workspace, 'note.txt'), workspace);
  assert.equal(badSource.success, false);
  assert.equal(badSource.reason, 'invalid_source');
  assert.equal(badSource.relativePath, '');
});

// ===== P2-7：软换行 AST 转换保留代码块 =====

test('soft breaks render paragraphs as <br> without touching code blocks', () => {
  const paragraph = markdown.renderMarkdown('line one\nline two\n\nsecond paragraph');
  assert.ok(paragraph.includes('line one<br>'));
  assert.ok(paragraph.includes('line two'));
  assert.ok(paragraph.includes('<p>second paragraph</p>'));

  const stripTags = (html) => html.replace(/<[^>]+>/g, '');
  const fenced = markdown.renderMarkdown('```js\nconst a = 1;\nconst b = 2;\n```');
  assert.ok(stripTags(fenced).includes('const a = 1;\nconst b = 2;'));
  assert.equal(fenced.includes('  \n'), false);
  assert.equal(fenced.includes('<br>'), false);

  const tildeFenced = markdown.renderMarkdown('~~~\nline one\nline two\n~~~');
  assert.equal(tildeFenced.includes('<br>'), false);
  assert.ok(stripTags(tildeFenced).includes('line one\nline two'));

  const indented = markdown.renderMarkdown('    code line 1\n    code line 2');
  assert.equal(indented.includes('<br>'), false);
  assert.ok(stripTags(indented).includes('code line 1\ncode line 2'));

  const withPlugins = markdown.renderMarkdownWithPlugins('a\nb', { remarkPlugins: [], rehypePlugins: [] });
  assert.ok(withPlugins.includes('<br>'));
  const withPluginsCode = markdown.renderMarkdownWithPlugins('```\nx\ny\n```', {
    remarkPlugins: [],
    rehypePlugins: [],
  });
  assert.equal(withPluginsCode.includes('<br>'), false);
  assert.ok(withPluginsCode.includes('x\ny'));
});

// ===== P2-2：相对图片 URL 解析与重写 =====

test('resolveLocalImagePath handles relative paths, protocols and Windows separators', () => {
  const resolve = markdown.resolveLocalImagePath;
  assert.equal(resolve('img/a.png', '/docs/note.md', '/ws'), '/docs/img/a.png');
  assert.equal(resolve('img/a.png', null, '/ws'), '/ws/img/a.png');
  assert.equal(resolve('../img/a.png', '/ws/docs/note.md', '/ws'), '/ws/img/a.png');
  assert.equal(resolve('%E5%9B%BE%201.png', '/ws/note.md', null), '/ws/图 1.png');
  assert.equal(resolve('img\\a.png', 'C:\\docs\\note.md', null), 'C:\\docs\\img\\a.png');
  assert.equal(resolve('https://example.com/a.png', '/docs/note.md', '/ws'), null);
  assert.equal(resolve('data:image/png;base64,AAAA', '/docs/note.md', '/ws'), null);
  assert.equal(resolve('markedit://local-asset/?path=x', '/docs/note.md', '/ws'), null);
  assert.equal(resolve('#anchor', '/docs/note.md', '/ws'), null);
  assert.equal(resolve('img/a.png#frag', '/docs/note.md', '/ws'), '/docs/img/a.png');
  assert.equal(resolve('img/a.png', null, null), null);
});

test('rehypeLocalImages rewrites relative image src to markedit local-asset URL', () => {
  const content = '![ok](img/pic.png)\n\n![remote](https://example.com/a.png)';
  const html = markdown.renderMarkdownWithPlugins(content, {
    remarkPlugins: [],
    rehypePlugins: [
      [markdown.rehypeLocalImages, { docPath: '/ws/docs/note.md', workspaceRoot: '/ws', enabled: true }],
    ],
  });
  const expected = `markedit://local-asset/?path=${encodeURIComponent('/ws/docs/img/pic.png')}`;
  assert.ok(html.includes(`src="${expected}"`));
  assert.ok(html.includes('src="https://example.com/a.png"'));

  const disabled = markdown.renderMarkdownWithPlugins(content, {
    remarkPlugins: [],
    rehypePlugins: [
      [markdown.rehypeLocalImages, { docPath: '/ws/docs/note.md', workspaceRoot: '/ws', enabled: false }],
    ],
  });
  assert.ok(disabled.includes('src="img/pic.png"'));
});

// ===== P2-1：子目录文档插入图片的相对路径 =====

test('toDocRelativeImagePath computes POSIX path relative to document directory', () => {
  const toRel = markdown.toDocRelativeImagePath;
  const rel = 'assets/images/x.png';

  assert.equal(toRel(rel, '/ws/docs/note.md', '/ws'), '../assets/images/x.png');
  assert.equal(toRel(rel, '/ws/docs/sub/note.md', '/ws'), '../../assets/images/x.png');
  assert.equal(toRel(rel, '/ws/note.md', '/ws'), 'assets/images/x.png');
  assert.equal(toRel(rel, 'untitled-1', '/ws'), 'assets/images/x.png');
  assert.equal(toRel(rel, '/ws/docs/note.md', '/ws/'), '../assets/images/x.png');

  // Windows 分隔符与大小写不敏感的平台根路径匹配
  assert.equal(toRel('assets\\images\\x.png', 'C:\\ws\\docs\\note.md', 'C:\\ws'), '../assets/images/x.png');
  assert.equal(toRel(rel, 'C:\\WS\\Docs\\Note.md', 'c:\\ws'), '../assets/images/x.png');
  assert.equal(toRel(rel, 'C:\\ws\\note.md', 'C:\\ws'), 'assets/images/x.png');

  // 文档不在工作区内时保持原样
  assert.equal(toRel(rel, '/other/note.md', '/ws'), rel);
  assert.equal(toRel(rel, '/ws/docs/note.md', null), rel);
});

// ===== P2-5：按平台/架构选择更新产物 =====

test('pickInstallerAsset picks per platform/arch and never falls back to unrelated assets', () => {
  const assets = [
    'latest.yml',
    'MarkEdit.Setup.exe.blockmap',
    'MarkEdit-1.8.0-arm64.dmg',
    'MarkEdit-1.8.0-x64.dmg',
    'MarkEdit-1.8.0.AppImage',
    'MarkEdit-1.8.0.pkg',
    'MarkEdit.Setup.exe',
  ].map((name) => ({ version: '1.8.0', url: `https://example.com/${name}`, name }));
  const pick = updateLib.pickInstallerAsset;

  assert.equal(pick(assets, 'win32')?.name, 'MarkEdit.Setup.exe');
  assert.equal(pick(assets, 'darwin', 'arm64')?.name, 'MarkEdit-1.8.0-arm64.dmg');
  assert.equal(pick(assets, 'darwin', 'x64')?.name, 'MarkEdit-1.8.0-x64.dmg');
  assert.equal(pick(assets, 'linux')?.name, 'MarkEdit-1.8.0.AppImage');
  assert.equal(pick(assets, 'freebsd')?.name, undefined);
  assert.equal(pick(assets, 'freebsd'), null);
  assert.equal(pick([], 'win32'), null);

  // 无 .dmg 时回退 .pkg；无 .AppImage 时返回 null（绝不回退到 exe/yml）
  const pkgOnly = [{ version: '1', url: 'u', name: 'MarkEdit-1.8.0.pkg' }];
  assert.equal(pick(pkgOnly, 'darwin', 'x64')?.name, 'MarkEdit-1.8.0.pkg');
  const ymlOnly = [{ version: '1', url: 'u', name: 'latest.yml' }];
  assert.equal(pick(ymlOnly, 'win32'), null);
  assert.equal(pick(ymlOnly, 'darwin'), null);
  assert.equal(pick(ymlOnly, 'linux'), null);

  const universal = [
    { version: '1', url: 'u', name: 'MarkEdit-1.8.0-arm64.dmg' },
    { version: '1', url: 'u', name: 'MarkEdit-1.8.0-universal.dmg' },
  ];
  assert.equal(pick(universal, 'darwin', undefined)?.name, 'MarkEdit-1.8.0-universal.dmg');

  // 架构已知且所有候选都标注了其他架构时，绝不回退到异构安装包
  const x64Only = [
    { version: '1', url: 'u', name: 'MarkEdit-1.8.0-x64.dmg' },
    { version: '1', url: 'u', name: 'MarkEdit-1.8.0-x64.pkg' },
  ];
  assert.equal(pick(x64Only, 'darwin', 'arm64'), null);
  const x64AppImageOnly = [{ version: '1', url: 'u', name: 'MarkEdit-1.8.0-x64.AppImage' }];
  assert.equal(pick(x64AppImageOnly, 'linux', 'arm64'), null);

  // 无同架构 dmg 时继续尝试 .pkg；universal 优先于未标注架构的文件名
  const x64DmgPlusUnmarkedPkg = [
    { version: '1', url: 'u', name: 'MarkEdit-1.8.0-x64.dmg' },
    { version: '1', url: 'u', name: 'MarkEdit-1.8.0.pkg' },
  ];
  assert.equal(pick(x64DmgPlusUnmarkedPkg, 'darwin', 'arm64')?.name, 'MarkEdit-1.8.0.pkg');
  assert.equal(
    pick(
      [
        { version: '1', url: 'u', name: 'MarkEdit-1.8.0-x64.dmg' },
        { version: '1', url: 'u', name: 'MarkEdit-1.8.0-universal.dmg' },
      ],
      'darwin',
      'arm64',
    )?.name,
    'MarkEdit-1.8.0-universal.dmg',
  );

  // 架构别名（aarch64/x86_64）与未标注架构的通用包
  assert.equal(
    pick(
      [
        { version: '1', url: 'u', name: 'MarkEdit-1.8.0-arm64.dmg' },
        { version: '1', url: 'u', name: 'MarkEdit-1.8.0-x86_64.dmg' },
      ],
      'darwin',
      'aarch64',
    )?.name,
    'MarkEdit-1.8.0-arm64.dmg',
  );
  assert.equal(
    pick([{ version: '1', url: 'u', name: 'MarkEdit-1.8.0-x86_64.dmg' }], 'darwin', 'x64')?.name,
    'MarkEdit-1.8.0-x86_64.dmg',
  );
  assert.equal(
    pick([{ version: '1', url: 'u', name: 'MarkEdit-1.8.0.dmg' }], 'darwin', 'arm64')?.name,
    'MarkEdit-1.8.0.dmg',
  );
  // 文件名中的 install 不应被误判为 universal 的 all
  assert.equal(
    pick(
      [
        { version: '1', url: 'u', name: 'MarkEdit-1.8.0-install-x64.dmg' },
        { version: '1', url: 'u', name: 'MarkEdit-1.8.0-arm64.dmg' },
      ],
      'darwin',
      'arm64',
    )?.name,
    'MarkEdit-1.8.0-arm64.dmg',
  );
});

// ===== P2-9 / P2-10：插件加载令牌与生命周期 =====

test('PluginRegistry uses ?v= cache-busting tokens and wires activate/deactivate', async () => {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  const manifests = [
    { id: 'alpha-plugin', name: 'Alpha', version: '1.0.0', entry: 'index.js' },
    { id: 'disabled-plugin', name: 'Disabled', version: '1.0.0', entry: 'index.js' },
  ];
  globalThis.__pluginImportLog.length = 0;
  globalThis.__pluginBehavior = {};
  try {
    globalThis.localStorage = {
      getItem: (key) =>
        key === 'markedit-settings'
          ? JSON.stringify({ state: { disabledPlugins: ['disabled-plugin'] } })
          : null,
    };
    globalThis.window = {
      electronAPI: { scanPlugins: async () => manifests },
    };

    const registry = new PluginRegistry();
    registry.register({ id: 'builtin-plugin', name: 'Builtin', version: '1.0.0' }, true);

    await registry.scanExternal();
    const firstImports = globalThis.__pluginImportLog
      .filter(([type]) => type === 'import')
      .map(([, url]) => url);
    assert.ok(firstImports.some((u) => u.includes('alpha-plugin') && u.includes('?v=0')));
    assert.ok(firstImports.some((u) => u.includes('disabled-plugin') && u.includes('?v=0')));

    assert.equal(registry.isActive('alpha-plugin'), true);
    assert.equal(registry.isActive('disabled-plugin'), false);
    assert.equal(
      globalThis.__pluginImportLog.some(
        ([type, url]) => type === 'activate' && url.includes('disabled-plugin'),
      ),
      false,
    );
    assert.equal(
      globalThis.__pluginImportLog.some(
        ([type, url]) => type === 'activate' && url.includes('alpha-plugin'),
      ),
      true,
    );

    // 重载：先 deactivate 旧外置插件，再以 ?v=1 重新 import
    await registry.reloadExternal();
    assert.ok(
      globalThis.__pluginImportLog.some(
        ([type, url]) => type === 'deactivate' && url.includes('alpha-plugin') && url.includes('?v=0'),
      ),
    );
    const secondImports = globalThis.__pluginImportLog
      .filter(([type]) => type === 'import')
      .map(([, url]) => url);
    assert.ok(secondImports.some((u) => u.includes('alpha-plugin') && u.includes('?v=1')));
    assert.equal(registry.isActive('alpha-plugin'), true);
    assert.equal(registry.isActive('disabled-plugin'), false);
    assert.equal(registry.has('builtin-plugin'), true);
    assert.equal(registry.isActive('builtin-plugin'), true);

    // 单个插件 deactivate 抛错不应阻断其他插件卸载/重载
    globalThis.__pluginBehavior = {
      throwOnDeactivate: (url) => url.includes('alpha-plugin'),
    };
    await registry.reloadExternal();
    assert.ok(
      globalThis.__pluginImportLog.some(
        ([type, url]) => type === 'import' && url.includes('alpha-plugin') && url.includes('?v=2'),
      ),
    );
    assert.equal(registry.isActive('alpha-plugin'), true);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalLocalStorage;
  }
});

// ===== P2-15：异步搜索 =====

test('search:files searches text files asynchronously and caps results', async () => {
  resetDialog();
  const root = freshDir('search-root');
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(root, 'a.md'), 'first needle\nsecond needle\n', 'utf8');
  fs.writeFileSync(path.join(root, 'sub', 'b.txt'), 'nested needle\n', 'utf8');
  fs.writeFileSync(path.join(root, 'ignored.bin'), 'needle', 'utf8');

  const search = ipcHandlers.get('search:files');
  const results = await search(trustedEvent(), root, 'needle');
  assert.equal(results.length, 3);
  assert.ok(results.some((r) => r.path.endsWith('a.md') && r.line === 1));
  assert.ok(results.some((r) => r.path.endsWith('a.md') && r.line === 2));
  assert.ok(results.some((r) => r.path.endsWith(path.join('sub', 'b.txt'))));
  assert.equal(results.some((r) => r.path.endsWith('ignored.bin')), false);

  const capRoot = freshDir('search-cap');
  fs.writeFileSync(path.join(capRoot, 'many.md'), 'needle\n'.repeat(250), 'utf8');
  const capped = await search(trustedEvent(), capRoot, 'needle');
  assert.equal(capped.length, 200);

  assert.deepEqual(await search(trustedEvent(), root, '   '), []);
  assert.deepEqual(await search(trustedEvent(), root, 'no-such-token'), []);
});

// ===== P2-4 / P2-5：updateStore 产物选择与监听清理 =====

test('updateStore reports no_matching_asset and cleans up progress listener on reset', async () => {
  let startCalls = 0;
  let unsubscribeCalls = 0;
  await withWindow(
    {
      platform: 'win32',
      startDownload: async () => {
        startCalls += 1;
        return { success: true, filePath: '/tmp/a.exe' };
      },
      onDownloadProgress: () => () => {
        unsubscribeCalls += 1;
      },
    },
    async () => {
      useUpdateStore.setState({
        status: 'available',
        assets: [{ version: '1.8.0', url: 'u', name: 'latest.yml' }],
        error: null,
        filePath: null,
        _listening: false,
        showPrompt: true,
      });
      await useUpdateStore.getState().startDownload();
      assert.equal(startCalls, 0);
      assert.equal(useUpdateStore.getState().status, 'error');
      assert.equal(useUpdateStore.getState().error, 'no_matching_asset');

      useUpdateStore.setState({
        status: 'available',
        assets: [{ version: '1.8.0', url: 'u', name: 'MarkEdit.Setup.exe' }],
        error: null,
        _listening: false,
      });
      await useUpdateStore.getState().startDownload();
      assert.equal(startCalls, 1);
      assert.equal(useUpdateStore.getState()._listening, true);

      useUpdateStore.getState().reset();
      assert.equal(unsubscribeCalls, 1);
      assert.equal(useUpdateStore.getState()._listening, false);
    },
  );
});
