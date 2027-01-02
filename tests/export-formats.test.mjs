import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { unzipSync } from 'fflate';

// ===== 隔离环境：临时目录 + Electron 模拟（覆盖导出安全边界与隐藏窗口） =====

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'markedit-export-'));
const userDataDir = path.join(tmpRoot, 'user-data');
const homeDir = path.join(tmpRoot, 'home');
const appPathDir = path.join(tmpRoot, 'app');
for (const dir of [userDataDir, homeDir, appPathDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

const ipcHandlers = new Map();
const createdWindows = [];
const createdSessions = [];
const windowsState = { focused: null, fromWebContents: null };
let openDialogResult = { canceled: true, filePaths: [] };
let saveDialogResult = { canceled: true };
let pdfBufferImpl = async () => Buffer.from('%PDF-1.4\nfake-pdf');
let cdpHandlerImpl = async (method) => {
  if (method === 'Page.getLayoutMetrics') {
    return { cssContentSize: { width: 860, height: 1400 } };
  }
  if (method === 'Emulation.setDeviceMetricsOverride') return {};
  if (method === 'Page.captureScreenshot') {
    return { data: Buffer.from('fake-png-bytes').toString('base64') };
  }
  return {};
};

class FakeBrowserWindow {
  static getAllWindows() {
    return [];
  }
  static getFocusedWindow() {
    return windowsState.focused;
  }
  static fromWebContents() {
    return windowsState.fromWebContents;
  }

  constructor(options) {
    this.options = options;
    this.destroyed = false;
    this.loadedFiles = [];
    this.pdfCalls = [];
    this.cdpCalls = [];
    this.debuggerAttached = false;
    this.debuggerDetached = false;
    this.windowOpenHandler = null;
    this.willNavigateListeners = [];

    const self = this;
    this.webContents = {
      setWindowOpenHandler(fn) {
        self.windowOpenHandler = fn;
      },
      on(event, fn) {
        if (event === 'will-navigate') self.willNavigateListeners.push(fn);
      },
      async printToPDF(opts) {
        self.pdfCalls.push(opts);
        return pdfBufferImpl(opts, self);
      },
      debugger: {
        attach(version) {
          self.debuggerAttached = true;
          self.debuggerVersion = version;
        },
        isAttached() {
          return self.debuggerAttached && !self.debuggerDetached;
        },
        detach() {
          self.debuggerDetached = true;
        },
        async sendCommand(method, params) {
          self.cdpCalls.push({ method, params });
          return cdpHandlerImpl(method, params, self);
        },
      },
    };
    createdWindows.push(this);
  }

  async loadFile(filePath) {
    this.loadedFiles.push(filePath);
    assert.equal(fs.existsSync(filePath), true, 'temp export HTML must exist during loadFile');
  }

  isDestroyed() {
    return this.destroyed;
  }

  destroy() {
    this.destroyed = true;
  }
}

globalThis.__electronExportTestMock = {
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
    showMessageBox: async () => ({ response: 0 }),
    showOpenDialog: async () => openDialogResult,
    showSaveDialog: async () => saveDialogResult,
  },
  ipcMain: {
    handle: (channel, handler) => {
      ipcHandlers.set(channel, handler);
    },
    on() {},
  },
  Menu: { setApplicationMenu() {} },
  nativeImage: {
    createFromPath: () => ({
      isEmpty: () => true,
      resize: () => ({ toPNG: () => Buffer.alloc(0) }),
    }),
  },
  net: { request: () => { throw new Error('unexpected net.request'); } },
  protocol: { registerSchemesAsPrivileged() {}, handle() {} },
  session: {
    fromPartition(partition) {
      const record = {
        partition,
        beforeRequestHandler: null,
        beforeRequestCleared: false,
        webRequest: {
          onBeforeRequest(handler) {
            if (handler === null) {
              record.beforeRequestCleared = true;
              record.beforeRequestHandler = null;
            } else {
              record.beforeRequestHandler = handler;
            }
          },
        },
      };
      createdSessions.push(record);
      return record;
    },
  },
  shell: {
    openExternal() {},
    openPath: async () => '',
    trashItem: async () => {},
  },
  webUtils: { getPathForFile: () => '' },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'electron') {
      return { url: 'mock:electron-export', shortCircuit: true };
    }
    if (specifier.endsWith('.css?raw')) {
      return { url: `mock:css:${specifier}`, shortCircuit: true };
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
    if (url === 'mock:electron-export') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `const m = globalThis.__electronExportTestMock;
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
    if (url.startsWith('mock:css:')) {
      const name = url.slice('mock:css:'.length);
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default "/* mock-hljs:${name} */ .hljs-keyword { color: #2563eb; }";`,
      };
    }
    return nextLoad(url, context);
  },
});

const main = await import('../electron/main.js');
const exportTypes = await import('../src/lib/export/types.ts');
const { markdownToPlainText } = await import('../src/lib/export/textBuilder.ts');
const { buildStandaloneHtml, inlineLocalImagesInHtml } = await import(
  '../src/lib/export/htmlBuilder.ts'
);
const { markdownToDocxBytes } = await import('../src/lib/export/docxBuilder.ts');
const { markdownPipelinePlugin } = await import('../src/plugins/builtin/markdownPipeline.ts');

// 最小合法 1×1 PNG 像素字节
const ONE_BY_ONE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
  'base64',
);
const ONE_BY_ONE_PNG_DATA_URL = `data:image/png;base64,${ONE_BY_ONE_PNG.toString('base64')}`;

const trustedEvent = (url = 'markedit://app/index.html') => ({
  senderFrame: { url },
  sender: { id: 1 },
});
const untrustedEvent = () => trustedEvent('https://evil.example/');

function makeHostWindow() {
  return {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false },
  };
}

function resetMocks() {
  createdWindows.length = 0;
  createdSessions.length = 0;
  windowsState.focused = makeHostWindow();
  windowsState.fromWebContents = null;
  openDialogResult = { canceled: true, filePaths: [] };
  saveDialogResult = { canceled: true };
  pdfBufferImpl = async () => Buffer.from('%PDF-1.4\nfake-pdf');
  cdpHandlerImpl = async (method) => {
    if (method === 'Page.getLayoutMetrics') {
      return { cssContentSize: { width: 860, height: 1400 } };
    }
    if (method === 'Emulation.setDeviceMetricsOverride') return {};
    if (method === 'Page.captureScreenshot') {
      return { data: Buffer.from('fake-png-bytes').toString('base64') };
    }
    return {};
  };
}

function freshDir(prefix) {
  const dir = path.join(tmpRoot, `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function trustFolder(folderPath) {
  windowsState.focused = makeHostWindow();
  openDialogResult = { canceled: false, filePaths: [folderPath] };
  const opened = await ipcHandlers.get('dialog:openFolder')(trustedEvent());
  assert.equal(opened?.path, folderPath);
}

test.after(() => {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
});

// ===== 1. 导出路径与 PDF 偏好辅助 =====

test('export naming and default path helpers handle extensions and illegal chars', () => {
  assert.equal(exportTypes.deriveExportBaseName('notes.md'), 'notes');
  assert.equal(exportTypes.deriveExportBaseName('report.MARKDOWN'), 'report');
  assert.equal(exportTypes.deriveExportBaseName('a:b*c?.md'), 'a_b_c_');
  assert.equal(exportTypes.deriveExportBaseName('...md'), 'document');
  assert.equal(exportTypes.deriveExportBaseName('CON.md'), 'CON_');
  assert.equal(exportTypes.deriveExportBaseName('nul.txt'), 'nul_');
  assert.equal(exportTypes.deriveExportBaseName('note. .md'), 'note');
  assert.equal(exportTypes.deriveExportBaseName('bad\x01name.md'), 'bad_name');

  assert.equal(
    exportTypes.deriveExportDefaultPath('/ws/docs/guide.md', 'guide.md', '/ws', false, 'pdf'),
    '/ws/docs/guide.pdf',
  );
  assert.equal(
    exportTypes.deriveExportDefaultPath('untitled-1', 'untitled-1.md', '/ws', true, 'docx'),
    '/ws/untitled-1.docx',
  );
  assert.equal(
    exportTypes.deriveExportDefaultPath('untitled-1', 'untitled-1.md', null, true, 'html'),
    'untitled-1.html',
  );
});

// ===== 2. 纯文本导出（mdast 剥离） =====

test('markdownToPlainText strips Markdown syntax while preserving structure and code', () => {
  const md = [
    '# Title',
    '',
    'Hello **bold**, *italic*, ~~del~~, `code`, and [MarkEdit](https://example.com).',
    '',
    '- [x] Done task',
    '- [ ] Open task',
    '  - Nested bullet',
    '',
    '> Quoted line',
    '',
    '| Name | Role |',
    '| --- | --- |',
    '| Alice | Lead |',
    '',
    '```ts',
    'const x = 1 + 2;',
    '```',
  ].join('\n');

  const txt = markdownToPlainText(md);
  assert.match(txt, /^Title\n\n/);
  assert.ok(txt.includes('Hello bold, italic, del, code, and MarkEdit (https://example.com).'));
  assert.ok(txt.includes('[x] Done task'));
  assert.ok(txt.includes('[ ] Open task'));
  assert.ok(txt.includes('    - Nested bullet'));
  assert.ok(txt.includes('> Quoted line'));
  assert.ok(txt.includes('Name'));
  assert.ok(txt.includes('Alice'));
  assert.ok(txt.includes('const x = 1 + 2;'));
  assert.equal(txt.includes('```'), false);
  assert.equal(txt.includes('**'), false);
});

// ===== 3. 自包含 HTML 导出（高亮、图片内联、防 XSS、防插件重复） =====

test('buildStandaloneHtml embeds styles, strips copy buttons, blocks dangerous URLs and supports forceLightTheme', async () => {
  const md = [
    '[TOC]',
    '',
    '# Heading <script>alert(1)</script>',
    '',
    '[Safe](https://example.com) and [Evil](javascript:alert(1))',
    '',
    "![Local](assets/R&D's_pic.png)",
    "![Same](assets/R&D's_pic.png)",
    '![FileLeak](file:///C:/Users/victim/secret.png)',
    '![MarkeditLeak](markedit://local-asset/?path=/etc/passwd)',
    '![Remote](https://cdn.example.com/banner.png)',
    '',
    '```js',
    'const answer = 42;',
    '```',
  ].join('\n');

  const readCalls = [];
  const pipeline = markdownPipelinePlugin();
  const html = await buildStandaloneHtml(md, {
    title: 'Doc <A&B>',
    themeId: 'studio-dark',
    highlightThemeId: 'github-dark',
    fontId: 'system',
    language: 'zh',
    docPath: '/ws/docs/note.md',
    workspaceRoot: '/ws',
    target: 'pdf',
    forceLightTheme: true,
    extraRehypePlugins: pipeline.rehypePlugins,
    readLocalImage: async (absPath) => {
      readCalls.push(absPath);
      return { ok: true, dataUrl: ONE_BY_ONE_PNG_DATA_URL, mime: 'image/png', byteLength: ONE_BY_ONE_PNG.length };
    },
  });

  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('<title>Doc &lt;A&amp;B&gt;</title>'));
  assert.ok(html.includes('http-equiv="Content-Security-Policy"'));
  // 强制浅色打印风格：暗色主题切到 studio-light + github 高亮 CSS
  assert.ok(html.includes('--bg-elevated: #ffffff;'));
  assert.ok(html.includes('mock-hljs:highlight.js/styles/github.css?raw'));
  // 样式选择器与 rehype 真实 DOM 类名一致
  assert.ok(html.includes('.markedit-export .code-header'));
  assert.ok(html.includes('.markedit-export .toc-inline'));
  assert.ok(html.includes('class="code-header"'));
  assert.ok(html.includes('class="toc-inline"'));
  // 安全：不保留 javascript: / file: / markedit: 协议，不执行原始 <script>
  assert.equal(html.includes('javascript:alert'), false);
  assert.equal(html.includes('file:///C:/Users/victim/secret.png'), false);
  assert.equal(html.includes('markedit://local-asset/'), false);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  // 静态纯净：移除复制按钮，且代码块 wrapper 不被重复包裹
  assert.equal(html.includes('code-copy-btn'), false);
  assert.equal((html.match(/class="code-block-wrapper"/g) ?? []).length, 1);
  // 本地含 & 与 ' 的相对图片正确解码、去重并转为 data URI；外链图片保持原样
  assert.deepEqual(readCalls, ["/ws/docs/assets/R&D's_pic.png"]);
  assert.equal((html.match(/data:image\/png;base64,/g) ?? []).length, 2);
  assert.ok(html.includes('src="https://cdn.example.com/banner.png"'));

  // 暗色主题取消「强制浅色打印风格」时，背景与 @media print 均保留暗底而非白底配浅白字
  const darkPdfHtml = await buildStandaloneHtml('# Dark', {
    title: 'Dark',
    themeId: 'studio-dark',
    highlightThemeId: 'github-dark',
    fontId: 'system',
    target: 'pdf',
    forceLightTheme: false,
  });
  assert.ok(darkPdfHtml.includes('--bg-elevated: #20252e;'));
  assert.ok(darkPdfHtml.includes('background: var(--bg-elevated) !important;'));
});

test('inlineLocalImagesInHtml gracefully skips forbidden or missing images', async () => {
  const input = '<p><img src="../secret.png" alt="x"><img src="https://example.com/a.png"></p>';
  const out = await inlineLocalImagesInHtml(input, {
    docPath: '/ws/docs/note.md',
    workspaceRoot: '/ws',
    readLocalImage: async () => ({ ok: false, reason: 'forbidden' }),
  });
  assert.equal(out, input);
});

// ===== 4. Word (.docx) OOXML 导出 =====

test('markdownToDocxBytes produces valid OOXML archive with headings, table, code, safe links and embedded PNG', async () => {
  const md = [
    '# Quarterly Report',
    '',
    'Visit [MarkEdit](https://example.com) and [Bad](javascript:alert(1)).',
    '',
    '- [x] Completed',
    '- [ ] Pending',
    '',
    '1. First step',
    '2. Second step',
    '',
    'Separator paragraph',
    '',
    '1. Fresh list item',
    '',
    '> Key insight',
    '',
    '| Metric | Value |',
    '| :--- | ---: |',
    '| Tests | 103 |',
    '| ShortRow |',
    '',
    '```ts',
    'export const ok = true;',
    '```',
    '',
    '[![LinkedPixel](assets/pixel.png)](https://example.com/img)',
  ].join('\n');

  const bytes = await markdownToDocxBytes(md, {
    title: 'Quarterly Report',
    docPath: '/ws/note.md',
    workspaceRoot: '/ws',
    readLocalImage: async () => ({
      ok: true,
      dataUrl: ONE_BY_ONE_PNG_DATA_URL,
      mime: 'image/png',
      byteLength: ONE_BY_ONE_PNG.length,
    }),
  });

  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.byteLength > 500);
  // ZIP magic bytes PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const entries = unzipSync(bytes);
  assert.ok(entries['[Content_Types].xml']);
  assert.ok(entries['word/document.xml']);
  const docXml = Buffer.from(entries['word/document.xml']).toString('utf8');
  const relsXml = Buffer.from(entries['word/_rels/document.xml.rels'] ?? new Uint8Array()).toString('utf8');

  assert.ok(docXml.includes('Quarterly Report'));
  assert.ok(docXml.includes('Completed'));
  assert.ok(docXml.includes('Key insight'));
  assert.ok(docXml.includes('Metric'));
  assert.ok(docXml.includes('export const ok = true;'));
  // 两个独立有序列表拥有不同的 numId（编号重新从 1 开始）
  const numIds = new Set([...docXml.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1]));
  assert.ok(numIds.size >= 2, `expected distinct numId per ordered list, got ${[...numIds]}`);
  // 短表格行已补齐至最大列数（3 行 × 2 列 = 6 个单元格）
  assert.equal((docXml.match(/<w:tc\b/g) ?? []).length, 6);
  // 安全链接写入关系表，危险 javascript: 链接被拦截
  assert.ok(relsXml.includes('https://example.com'));
  assert.ok(relsXml.includes('https://example.com/img'));
  assert.equal(relsXml.includes('javascript:'), false);
  // 带超链接的本地 PNG 也已真实嵌入 word/media/
  const mediaFiles = Object.keys(entries).filter((k) => k.startsWith('word/media/'));
  assert.ok(mediaFiles.length >= 1, `expected embedded image in word/media/, got ${mediaFiles}`);
});

// ===== 5. 主进程导出 IPC 安全边界与资源清理 =====

test('export:readLocalImage enforces sender, trust boundary, extension whitelist and symlink guards', async (t) => {
  resetMocks();
  const ws = freshDir('export-img-ws');
  const outside = freshDir('export-img-out');
  await trustFolder(ws);

  const imgPath = path.join(ws, 'logo.png');
  const txtPath = path.join(ws, 'secret.txt');
  const outsideImg = path.join(outside, 'leak.png');
  fs.writeFileSync(imgPath, ONE_BY_ONE_PNG);
  fs.writeFileSync(txtPath, 'nope');
  fs.writeFileSync(outsideImg, ONE_BY_ONE_PNG);

  const readImg = ipcHandlers.get('export:readLocalImage');
  await assert.rejects(() => readImg(untrustedEvent(), imgPath), /Untrusted IPC sender/);

  const ok = await readImg(trustedEvent(), imgPath);
  assert.equal(ok.ok, true);
  assert.equal(ok.mime, 'image/png');
  assert.equal(ok.dataUrl, ONE_BY_ONE_PNG_DATA_URL);

  assert.deepEqual(await readImg(trustedEvent(), txtPath), { ok: false, reason: 'forbidden' });
  assert.deepEqual(await readImg(trustedEvent(), outsideImg), { ok: false, reason: 'forbidden' });
  assert.deepEqual(await readImg(trustedEvent(), path.join(ws, '..', 'leak.png')), {
    ok: false,
    reason: 'forbidden',
  });

  const link = path.join(ws, 'escape.png');
  try {
    fs.symlinkSync(outsideImg, link, 'file');
  } catch {
    t.skip('symlink not supported');
    return;
  }
  assert.deepEqual(await readImg(trustedEvent(), link), { ok: false, reason: 'forbidden' });
});

test('export:saveFile writes atomically without widening trustedRoots and rejects sensitive paths', async () => {
  resetMocks();
  const outDir = freshDir('export-save');
  const target = path.join(outDir, 'doc.html');
  const save = ipcHandlers.get('export:saveFile');

  await assert.rejects(
    () => save(untrustedEvent(), { content: '<h1>hi</h1>', defaultPath: target }),
    /Untrusted IPC sender/,
  );

  // 取消对话框
  saveDialogResult = { canceled: true };
  assert.deepEqual(await save(trustedEvent(), { content: '<h1>hi</h1>' }), {
    ok: false,
    canceled: true,
  });

  // 拒绝写入敏感路径（userData 与 appPath 内部子路径）
  saveDialogResult = { canceled: false, filePath: path.join(userDataDir, 'evil.html') };
  assert.deepEqual(await save(trustedEvent(), { content: '<h1>hi</h1>' }), {
    ok: false,
    reason: 'forbidden',
  });
  saveDialogResult = { canceled: false, filePath: path.join(appPathDir, 'sub', 'evil.html') };
  assert.deepEqual(await save(trustedEvent(), { content: '<h1>hi</h1>' }), {
    ok: false,
    reason: 'forbidden',
  });

  // 正常写入二进制 bytes 且不把 outDir 写入 trusted-roots.json
  const binTarget = path.join(outDir, 'doc.docx');
  saveDialogResult = { canceled: false, filePath: binTarget };
  const ok = await save(trustedEvent(), {
    bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
    defaultPath: binTarget,
    filters: [{ name: 'Word', extensions: ['docx'] }],
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(fs.readFileSync(binTarget), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  assert.deepEqual(
    fs.readdirSync(outDir).filter((f) => f.endsWith('.part')),
    [],
  );

  const trustFile = path.join(userDataDir, 'trusted-roots.json');
  const roots = fs.existsSync(trustFile) ? JSON.parse(fs.readFileSync(trustFile, 'utf8')) : [];
  assert.equal(roots.includes(fs.realpathSync(outDir)), false);
});

test('export:pdf uses JS-disabled hidden BrowserWindow, escapes header title and cleans up on success and failure', async () => {
  resetMocks();
  const outDir = freshDir('export-pdf');
  const pdfTarget = path.join(outDir, 'out.pdf');
  const exportPdf = ipcHandlers.get('export:pdf');

  // buildPdfPrintOptions: none 边距禁用页眉页脚，标题转义
  const optsNone = main.buildPdfPrintOptions({
    pageSize: 'Letter',
    landscape: true,
    marginsType: 'none',
    displayHeaderFooter: true,
    headerTitle: '<img src=x>',
  });
  assert.equal(optsNone.pageSize, 'Letter');
  assert.equal(optsNone.landscape, true);
  assert.equal(optsNone.displayHeaderFooter, false);
  assert.equal(optsNone.margins.marginType, 'none');

  const optsHeader = main.buildPdfPrintOptions({
    pageSize: 'A4',
    marginsType: 'default',
    displayHeaderFooter: true,
    headerTitle: '<script>x</script>',
  });
  assert.equal(optsHeader.displayHeaderFooter, true);
  assert.ok(optsHeader.headerTemplate.includes('&lt;script&gt;x&lt;/script&gt;'));
  assert.equal(optsHeader.headerTemplate.includes('<script>'), false);

  // 成功路径：同时校验隔离 session 拦截任意 file:// 与 markedit:// 子资源
  let observedRequests = null;
  pdfBufferImpl = async (_opts, winRef) => {
    const sess = winRef.options.webPreferences.session;
    assert.ok(sess && typeof sess.beforeRequestHandler === 'function');
    const check = (url) => {
      let decision = null;
      sess.beforeRequestHandler({ url }, (res) => {
        decision = res;
      });
      return decision;
    };
    observedRequests = {
      selfTemp: check(`file://${winRef.loadedFiles[0]}`),
      arbitraryFile: check('file:///etc/passwd'),
      smbFile: check('file://attacker/share/a.png'),
      markeditAsset: check('markedit://local-asset/?path=/secret.png'),
      dataImg: check('data:image/png;base64,AA=='),
      httpsImg: check('https://cdn.example.com/a.png'),
    };
    return Buffer.from('%PDF-1.4\nfake-pdf');
  };
  saveDialogResult = { canceled: false, filePath: pdfTarget };
  const ok = await exportPdf(trustedEvent(), {
    html: '<!DOCTYPE html><html><body><h1>Hi</h1></body></html>',
    defaultPath: pdfTarget,
    options: { pageSize: 'A4', marginsType: 'narrow', displayHeaderFooter: true, headerTitle: 'Hi' },
  });
  assert.equal(ok.ok, true);
  assert.equal(fs.readFileSync(pdfTarget, 'utf8'), '%PDF-1.4\nfake-pdf');
  assert.equal(createdWindows.length, 1);
  assert.deepEqual(observedRequests, {
    selfTemp: { cancel: false },
    arbitraryFile: { cancel: true },
    smbFile: { cancel: true },
    markeditAsset: { cancel: true },
    dataImg: { cancel: false },
    httpsImg: { cancel: false },
  });
  assert.equal(createdSessions[0].beforeRequestCleared, true);

  const win = createdWindows[0];
  assert.equal(win.options.show, false);
  assert.equal(win.options.webPreferences.javascript, false);
  assert.equal(win.options.webPreferences.sandbox, true);
  assert.equal(win.options.webPreferences.nodeIntegration, false);
  assert.equal(win.options.webPreferences.contextIsolation, true);
  assert.equal(win.destroyed, true);
  assert.equal(win.loadedFiles.length, 1);
  assert.equal(fs.existsSync(win.loadedFiles[0]), false, 'temp HTML must be deleted after export');

  // 失败路径同样必须销毁窗口与删除临时文件
  pdfBufferImpl = async () => {
    throw new Error('print boom');
  };
  const failTarget = path.join(outDir, 'fail.pdf');
  saveDialogResult = { canceled: false, filePath: failTarget };
  const failed = await exportPdf(trustedEvent(), {
    html: '<!DOCTYPE html><html><body>fail</body></html>',
    defaultPath: failTarget,
  });
  assert.deepEqual(failed, { ok: false, reason: 'print boom' });
  const win2 = createdWindows[1];
  assert.equal(win2.destroyed, true);
  assert.equal(fs.existsSync(win2.loadedFiles[0]), false);
  assert.equal(fs.existsSync(failTarget), false);
});

test('export:png uses CDP 2x capture, caps tall pages at 16000px and detaches debugger cleanly', async () => {
  resetMocks();
  const outDir = freshDir('export-png');
  const pngTarget = path.join(outDir, 'tall.png');
  const exportPng = ipcHandlers.get('export:png');

  cdpHandlerImpl = async (method) => {
    if (method === 'Page.getLayoutMetrics') {
      return { cssContentSize: { width: 860, height: 22000 } };
    }
    if (method === 'Emulation.setDeviceMetricsOverride') return {};
    if (method === 'Page.captureScreenshot') {
      return { data: ONE_BY_ONE_PNG.toString('base64') };
    }
    return {};
  };

  saveDialogResult = { canceled: false, filePath: pngTarget };
  const res = await exportPng(trustedEvent(), {
    html: '<!DOCTYPE html><html><body><p>Tall</p></body></html>',
    defaultPath: pngTarget,
    width: 860,
  });
  assert.equal(res.ok, true);
  assert.equal(res.truncated, true);
  assert.deepEqual(fs.readFileSync(pngTarget), ONE_BY_ONE_PNG);

  const win = createdWindows[0];
  assert.equal(win.options.webPreferences.javascript, false);
  assert.equal(win.debuggerAttached, true);
  assert.equal(win.debuggerDetached, true);
  assert.equal(win.destroyed, true);
  assert.equal(fs.existsSync(win.loadedFiles[0]), false);

  const metricsOverride = win.cdpCalls.find((c) => c.method === 'Emulation.setDeviceMetricsOverride');
  assert.equal(metricsOverride?.params?.width, 860);
  assert.equal(metricsOverride?.params?.height, 8000);
  assert.equal(metricsOverride?.params?.deviceScaleFactor, 2);
});
