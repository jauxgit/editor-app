import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

// ===== 隔离环境：临时目录 + Electron 模拟 =====

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'markedit-perf-'));
const userDataDir = path.join(tmpRoot, 'user-data');
const homeDir = path.join(tmpRoot, 'home');
const appPathDir = path.join(tmpRoot, 'app');
const trashDir = path.join(tmpRoot, 'trash');
for (const dir of [userDataDir, homeDir, appPathDir, trashDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

const ipcHandlers = new Map();
let messageBoxResponse = 0;
let openDialogResult = { canceled: true, filePaths: [] };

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
  BrowserWindow: class {
    static getAllWindows() {
      return [];
    }
    static getFocusedWindow() {
      return {
        isDestroyed: () => false,
        webContents: { isDestroyed: () => false, send() {} },
        once() {},
      };
    }
    static fromWebContents() {
      return null;
    }
  },
  dialog: {
    showMessageBox: async (_win, opts) => {
      void opts;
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
    createFromPath: () => ({
      isEmpty: () => true,
      resize: () => ({ toPNG: () => Buffer.alloc(0) }),
    }),
  },
  net: {
    fetch: async () => {
      throw new Error('net.fetch not mocked');
    },
  },
  protocol: { registerSchemesAsPrivileged() {}, handle() {} },
  shell: {
    openExternal() {},
    openPath: async () => '',
    trashItem: async (target) => {
      const dest = path.join(
        trashDir,
        `${path.basename(target)}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      );
      fs.renameSync(target, dest);
    },
  },
  webUtils: { getPathForFile: () => '' },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'electron') {
      return { url: 'mock:electron', shortCircuit: true };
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
    return nextLoad(url, context);
  },
});

const main = await import('../electron/main.js');
const markdown = await import('../src/lib/markdown.ts');
const markdownEngine = await import('../src/lib/markdownEngine.ts');
const pathUtils = await import('../src/lib/pathUtils.ts');
const workspaceStoreModule = await import('../src/stores/workspaceStore.ts');
const { useWorkspaceStore } = workspaceStoreModule;
const { useEditorStore } = await import('../src/stores/editorStore.ts');
const { PluginRegistry } = await import('../src/lib/pluginRegistry.ts');
const { codeLanguagesPlugin } = await import('../src/plugins/builtin/codeLanguages.ts');
const highlightThemesModule = await import('../src/lib/highlightThemes.ts');
const rehypeHighlight = (await import('rehype-highlight')).default;
const rehypeSlug = (await import('rehype-slug')).default;
const { rehypeCodeLabels, rehypeMarkExplicitLanguage } = await import(
  '../src/lib/rehype-code-labels.ts'
);
const { rehypeToc } = await import('../src/lib/rehype-toc.ts');

const trustedEvent = (url = 'markedit://app/index.html', senderId = 1) => ({
  senderFrame: { url },
  sender: { id: senderId },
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

// ===== 路径工具去重 =====

test('pathUtils consolidates normalizePath, parentDir and isPathUnderRoot', () => {
  const { normalizePath, parentDir, isPathUnderRoot } = pathUtils;

  assert.equal(normalizePath('C:\\a\\b\\'), 'C:/a/b');
  assert.equal(normalizePath('\\\\?\\C:\\a\\b'), 'C:/a/b');
  assert.equal(normalizePath('\\\\?\\UNC\\server\\share\\x'), '//server/share/x');
  assert.equal(normalizePath('C:\\'), 'C:/');
  assert.equal(normalizePath('/a//b/'), '/a/b');

  assert.equal(parentDir('/a/b/c.md'), '/a/b');
  assert.equal(parentDir('C:\\docs\\note.md'), 'C:\\docs');
  assert.equal(parentDir('note.md'), '');

  assert.equal(isPathUnderRoot('C:/WS/docs/a.md', 'c:\\ws'), true);
  assert.equal(isPathUnderRoot('/ws', '/ws'), true);
  assert.equal(isPathUnderRoot('/ws2/a.md', '/ws'), false);
  // workspaceStore 保持同名 re-export，旧调用方与测试无需改动
  assert.equal(workspaceStoreModule.normalizePath, normalizePath);
  assert.equal(workspaceStoreModule.isPathUnderRoot, isPathUnderRoot);
});

// ===== 单遍字数统计 =====

function referenceWordCount(text) {
  const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) || []).length;
  const nonCjk = text
    .replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return { words: cjk + nonCjk, chars: text.replace(/\s/g, '').length };
}

test('countWordsFast matches the legacy CJK/latin/whitespace semantics', () => {
  const samples = [
    '',
    '   \n\t\r\n',
    'hello world',
    '你好世界',
    'hello 世界 foo-bar 123',
    '中abc文',
    'emoji 😀 test 𠀀𠀁',
    'nbsp\u00a0full\u3000width\ufeffbom\u2028line\u2029sep\u2003em',
    '\u3400\u4dbf\uf900\ufaff',
    'a'.repeat(200) + ' 中文 ' + 'b'.repeat(200),
  ];
  for (const sample of samples) {
    assert.deepEqual(markdown.countWordsFast(sample), referenceWordCount(sample), sample);
  }

  // 140KB 样本一致性 + 宽松性能上限（避免慢机抖动）
  const big = '中文测试 hello world 12345\n'.repeat(6000);
  assert.equal(markdown.countWordsFast(big).words, referenceWordCount(big).words);
  assert.equal(markdown.countWordsFast(big).chars, referenceWordCount(big).chars);
  const start = performance.now();
  for (let i = 0; i < 10; i++) markdown.countWordsFast(big);
  assert.ok(performance.now() - start < 500, 'countWordsFast 10x140KB should stay well under 500ms');
});

// ===== Markdown 处理器缓存 + 代码块高亮 LRU =====

function makeCodeDoc(blocks) {
  const parts = ['# 标题\n\n段落内容。\n'];
  for (let i = 0; i < blocks; i++) {
    parts.push(
      '```js\n' +
        `const v${i} = compute(${i}, "markdown"); // block ${i}\n`.repeat(2) +
        '```\n',
    );
  }
  return parts.join('\n');
}

test('rehypeCachedHighlight matches rehype-highlight and caches unchanged blocks', () => {
  const doc = [
    '# Block Test',
    '',
    '```js',
    'const alpha = 1;',
    '```',
    '',
    '```python',
    'def demo(x):',
    '    return x + 1',
    '```',
    '',
    '```not-a-real-language',
    'foo bar baz',
    '```',
    '',
    '```',
    'plain code line',
    '```',
  ].join('\n');

  const rawHtml = markdownEngine.renderMarkdownWithPlugins(doc, {
    remarkPlugins: [],
    rehypePlugins: [[rehypeHighlight]],
  });
  const cached1 = markdownEngine.renderMarkdownWithPlugins(doc, {
    remarkPlugins: [],
    rehypePlugins: [[markdownEngine.rehypeCachedHighlight]],
  });
  assert.equal(cached1, rawHtml);

  // 重复渲染：全部命中缓存，未命中数不增加
  const before = markdownEngine.getHighlightCacheStats();
  const cached2 = markdownEngine.renderMarkdownWithPlugins(doc, {
    remarkPlugins: [],
    rehypePlugins: [[markdownEngine.rehypeCachedHighlight]],
  });
  const after = markdownEngine.getHighlightCacheStats();
  assert.equal(cached2, rawHtml);
  assert.equal(after.misses, before.misses);
  assert.ok(after.hits >= before.hits + 3);
});

test('editing one code block only misses that block and stays identical to reference output', () => {
  const doc = makeCodeDoc(20);
  const cachedPlugins = () => [[markdownEngine.rehypeCachedHighlight]];
  const rawPlugins = () => [[rehypeHighlight]];

  const first = markdownEngine.renderMarkdownWithPlugins(doc, {
    remarkPlugins: [],
    rehypePlugins: cachedPlugins(),
  });
  assert.equal(
    first,
    markdownEngine.renderMarkdownWithPlugins(doc, { remarkPlugins: [], rehypePlugins: rawPlugins() }),
  );

  const edited = doc.replace('const v10 = compute(10', 'const v10 = compute(99');
  const before = markdownEngine.getHighlightCacheStats();
  const cachedEdited = markdownEngine.renderMarkdownWithPlugins(edited, {
    remarkPlugins: [],
    rehypePlugins: cachedPlugins(),
  });
  const after = markdownEngine.getHighlightCacheStats();
  const referenceEdited = markdownEngine.renderMarkdownWithPlugins(edited, {
    remarkPlugins: [],
    rehypePlugins: rawPlugins(),
  });
  assert.equal(cachedEdited, referenceEdited);
  assert.equal(after.misses, before.misses + 1);
  assert.ok(after.hits >= before.hits + 19);
});

test('renderMarkdownWithPlugins caches processors per plugin options', () => {
  const doc = '```js\nconst x = 1\n```';
  const render = (lang) =>
    markdownEngine.renderMarkdownWithPlugins(doc, {
      remarkPlugins: [],
      rehypePlugins: [
        [markdownEngine.rehypeLocalImages, { enabled: false }],
        [rehypeMarkExplicitLanguage],
        [markdownEngine.rehypeCachedHighlight],
        [rehypeCodeLabels, { lang }],
      ],
    });
  const zh = render('zh');
  const en = render('en');
  assert.ok(zh.includes('复制代码'));
  assert.ok(en.includes('Copy code'));
  assert.equal(render('zh'), zh, 'same options should hit processor cache and stay identical');
  assert.notEqual(zh, en);
});

test('extractFenceLanguages finds fence languages for lazy CM6 loading', () => {
  const md = [
    '```js',
    'const a = 1',
    '```',
    '',
    '~~~Python',
    'print(1)',
    '~~~',
    '',
    '    ```rust',
    '    indented code is not a fence',
    '',
    '```',
    'plain block',
    '```',
  ].join('\n');
  assert.deepEqual(markdown.extractFenceLanguages(md).sort(), ['js', 'python']);
  assert.deepEqual(markdown.extractFenceLanguages('no fences here'), []);
});

// ===== 首屏懒加载与结构约束 =====

test('first-screen modules keep heavy markdown/CM6/highlight dependencies lazy', () => {
  const codeLangSrc = fs.readFileSync(
    path.join(repoRoot, 'src/plugins/builtin/codeLanguages.ts'),
    'utf8',
  );
  assert.equal(/^\s*import\s+[^;]*@codemirror\/lang-/m.test(codeLangSrc), false);
  assert.ok(codeLangSrc.includes("import('@codemirror/lang-python')"));
  assert.ok(codeLangSrc.includes("import('@codemirror/lang-rust')"));

  const hlSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/highlightThemes.ts'), 'utf8');
  assert.equal(/^\s*import\s+[^;]*highlight\.js\/styles/m.test(hlSrc), false);
  assert.equal(hlSrc.includes('.css?inline'), false);
  assert.ok(hlSrc.includes("import('highlight.js/styles/github-dark.css?raw')"));

  const mdSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/markdown.ts'), 'utf8');
  assert.equal(/\bfrom\s+['"]unified['"]/.test(mdSrc), false);
  assert.equal(/\bfrom\s+['"]rehype-highlight['"]/.test(mdSrc), false);

  // 高亮主题元数据不再携带内联 CSS
  assert.equal(highlightThemesModule.highlightThemes.length, 8);
  for (const theme of highlightThemesModule.highlightThemes) {
    assert.equal('css' in theme, false);
    assert.ok(theme.id && theme.label && theme.variant);
  }
  // Node（无 document）下调用安全且返回 Promise
  assert.equal(typeof highlightThemesModule.applyHighlightTheme('github').then, 'function');
});

// ===== PluginRegistry 语言按需加载 =====

test('PluginRegistry lazily loads CM6 language packages and shares singletons', async () => {
  const registry = new PluginRegistry();
  registry.register(codeLanguagesPlugin(), true);

  // 注册后未加载任何语言包（不进入首屏）
  assert.deepEqual(Object.keys(registry.getCodeLanguages()), []);
  assert.deepEqual(Object.keys(registry.getFileExtensions()), []);
  assert.equal(registry.getFileLanguage('/ws/app.py'), null);
  assert.equal(registry.hasFileLanguageLoader('/ws/app.py'), true);
  assert.equal(registry.hasFileLanguageLoader('/ws/readme.txt'), false);

  let notifyCount = 0;
  const unsubscribe = registry.subscribe(() => {
    notifyCount += 1;
  });

  await registry.ensureCodeLanguages(['python', 'js', 'not-registered']);
  const codeLangs = registry.getCodeLanguages();
  assert.ok(codeLangs.python);
  assert.equal(codeLangs.python, codeLangs.py);
  assert.equal(codeLangs.js, codeLangs.javascript);
  assert.equal(codeLangs.js, codeLangs.bash);
  assert.equal(codeLangs.sh, codeLangs.js);
  assert.equal(codeLangs.go, undefined);
  assert.ok(notifyCount >= 2, 'each newly loaded language notifies Compartment reconfigure');

  const pyFromFile = await registry.ensureFileLanguage('/ws/main.py');
  assert.equal(pyFromFile, codeLangs.python);
  const rs = await registry.ensureFileLanguage('/ws/lib.rs');
  assert.ok(rs);
  assert.equal(registry.getFileLanguage('/ws/lib.rs'), rs);
  assert.equal(registry.getCodeLanguages().rust, rs);
  assert.equal(registry.getCodeLanguages().go, undefined);
  unsubscribe();
});

// ===== workspaceStore.markDirty 轻量置脏 =====

test('workspaceStore.markDirty marks dirty without copying content and stays idempotent', () => {
  useWorkspaceStore.setState({
    root: '/ws',
    openTabs: [
      {
        path: '/ws/a.md',
        name: 'a.md',
        content: 'saved text',
        savedContent: 'saved text',
        isDirty: false,
      },
    ],
    activeTabPath: '/ws/a.md',
    refreshSignal: 0,
  });
  useEditorStore.setState({ saveStatus: 'saved' });

  const before = useWorkspaceStore.getState().openTabs[0];
  useWorkspaceStore.getState().markDirty('/ws/a.md');
  const after = useWorkspaceStore.getState().openTabs[0];
  assert.notEqual(after, before);
  assert.equal(after.isDirty, true);
  assert.equal(after.content, 'saved text');
  assert.equal(after.savedContent, 'saved text');
  assert.equal(useEditorStore.getState().saveStatus, 'unsaved');

  // 已脏时幂等，不产生新的 tab 对象
  useWorkspaceStore.getState().markDirty('/ws/a.md');
  assert.equal(useWorkspaceStore.getState().openTabs[0], after);

  // 不存在的路径 no-op
  useWorkspaceStore.getState().markDirty('/ws/missing.md');
  assert.equal(useWorkspaceStore.getState().openTabs.length, 1);

  // 防抖 flush 后按 savedContent 重新计算脏状态
  useWorkspaceStore.getState().updateContent('/ws/a.md', 'saved text');
  assert.equal(useWorkspaceStore.getState().openTabs[0].isDirty, false);
  useWorkspaceStore.getState().updateContent('/ws/a.md', 'saved text + edit');
  assert.equal(useWorkspaceStore.getState().openTabs[0].isDirty, true);
});

// ===== 主进程搜索索引 =====

test('search index serves short-window cache and revalidates mtime after TTL', async () => {
  openDialogResult = { canceled: true, filePaths: [] };
  const root = freshDir('search-index');
  const aPath = path.join(root, 'a.md');
  const bPath = path.join(root, 'b.md');
  fs.writeFileSync(aPath, 'alpha needle\n', 'utf8');
  fs.writeFileSync(bPath, 'beta content\n', 'utf8');

  const cold = await main.searchWorkspaceFiles(root, 'needle', { ttlMs: 60000 });
  assert.equal(cold.length, 1);
  assert.equal(cold[0].path, aPath);

  // 绕过 IPC 直接改盘：短窗内命中内存索引（零磁盘 I/O），看不到新内容
  const cPath = path.join(root, 'c.md');
  fs.writeFileSync(aPath, 'alpha needle\ngamma 新词\n', 'utf8');
  fs.writeFileSync(cPath, 'new 新词\n', 'utf8');
  const cached = await main.searchWorkspaceFiles(root, '新词', { ttlMs: 60000 });
  assert.equal(cached.length, 0);

  // 过期后按 mtime/size 增量校验：变化与新增文件被重读，结果立即可见
  const refreshed = await main.searchWorkspaceFiles(root, '新词', { ttlMs: 0 });
  assert.equal(refreshed.length, 2);
  assert.ok(refreshed.some((r) => r.path === aPath && r.line === 2));
  assert.ok(refreshed.some((r) => r.path === cPath && r.line === 1));

  // 删除文件后刷新会从索引移除
  const movedDir = freshDir('search-moved');
  fs.renameSync(cPath, path.join(movedDir, 'c.md'));
  const afterRemove = await main.searchWorkspaceFiles(root, '新词', { ttlMs: 0 });
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].path, aPath);
});

test('search index invalidates precisely on write/create/rename/delete IPC', async () => {
  openDialogResult = { canceled: true, filePaths: [] };
  const root = freshDir('search-invalidate');
  await trustFolder(root);

  const aPath = path.join(root, 'a.md');
  fs.writeFileSync(aPath, 'original content\n', 'utf8');
  assert.equal((await main.searchWorkspaceFiles(root, 'original', { ttlMs: 60000 })).length, 1);

  // file:write → 精确更新该文件条目（短窗内立即可见）
  await ipcHandlers.get('file:write')(trustedEvent(), aPath, 'updated keyword\n');
  const afterWrite = await main.searchWorkspaceFiles(root, 'keyword', { ttlMs: 60000 });
  assert.equal(afterWrite.length, 1);
  assert.equal(afterWrite[0].path, aPath);
  assert.equal(
    (await main.searchWorkspaceFiles(root, 'original', { ttlMs: 60000 })).length,
    0,
  );

  // file:create → 新文件进入索引
  const createdPath = path.join(root, 'created.md');
  const created = await ipcHandlers.get('file:create')(
    trustedEvent(),
    createdPath,
    'created keyword\n',
  );
  assert.equal(created.ok, true);
  const afterCreate = await main.searchWorkspaceFiles(root, 'keyword', { ttlMs: 60000 });
  assert.equal(afterCreate.length, 2);

  // file:rename → 迁移索引条目，旧路径不再出现
  const renamedPath = path.join(root, 'renamed.md');
  assert.equal(await ipcHandlers.get('file:rename')(trustedEvent(), createdPath, renamedPath), true);
  const afterRename = await main.searchWorkspaceFiles(root, 'keyword', { ttlMs: 60000 });
  assert.equal(afterRename.length, 2);
  assert.ok(afterRename.some((r) => r.path === renamedPath));
  assert.equal(afterRename.some((r) => r.path === createdPath), false);

  // file:delete → 移除索引条目
  assert.equal(await ipcHandlers.get('file:delete')(trustedEvent(), renamedPath), true);
  const afterDelete = await main.searchWorkspaceFiles(root, 'keyword', { ttlMs: 60000 });
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete.some((r) => r.path === renamedPath), false);

  // dir:delete → 移除整棵子树
  const subDir = path.join(root, 'sub');
  fs.mkdirSync(subDir);
  fs.writeFileSync(path.join(subDir, 'nested.md'), 'subtree keyword\n', 'utf8');
  assert.equal((await main.searchWorkspaceFiles(root, 'subtree', { ttlMs: 0 })).length, 1);
  assert.equal(await ipcHandlers.get('dir:delete')(trustedEvent(), subDir), true);
  assert.equal((await main.searchWorkspaceFiles(root, 'subtree', { ttlMs: 60000 })).length, 0);
});

test('search cancels a stale traversal when the same window starts a newer search', async () => {
  openDialogResult = { canceled: true, filePaths: [] };
  const root = freshDir('search-cancel');
  for (let i = 0; i < 80; i++) {
    fs.writeFileSync(path.join(root, `f${i}.md`), 'needle line\n'.repeat(10), 'utf8');
  }
  const search = ipcHandlers.get('search:files');
  const event = trustedEvent('markedit://app/index.html', 4242);
  const first = search(event, root, 'needle');
  const second = search(event, root, 'needle');
  const [firstResult, secondResult] = await Promise.all([first, second]);
  assert.deepEqual(firstResult, []);
  assert.equal(secondResult.length, 200);
  assert.ok(secondResult.every((r) => r.path.includes('f')));
});

// ===== 分节增量渲染缓存 =====

const sectionOptions = {
  remarkPlugins: [],
  rehypePlugins: [
    [rehypeSlug],
    [rehypeToc],
    [rehypeMarkExplicitLanguage],
    [markdownEngine.rehypeCachedHighlight],
    [rehypeCodeLabels, { lang: 'zh' }],
  ],
};

function makeSectionsDoc(count) {
  const blocks = [];
  for (let i = 0; i < count; i++) {
    blocks.push(
      [
        '## Overview & 中文',
        '',
        `section ${i} 正文 with **bold** and \`inline\` text, lorem ipsum dolor sit amet consectetur adipiscing.`,
        '',
        '## Overview & 中文',
        '',
        `more paragraph ${i} with a [link](https://example.com/${i}) and ~~strike~~.`,
        '',
        '## Overview-1',
        '',
        `- item ${i}`,
        `- [x] task ${i}`,
        '',
        '```js',
        `const value${i} = compute(${i}, "section");`,
        '```',
        '',
      ].join('\n'),
    );
  }
  return blocks.join('\n');
}

test('section cache matches full render and only reprocesses edited sections', () => {
  const doc = makeSectionsDoc(24);
  assert.ok(doc.length >= 4096, `test doc should exceed section threshold (got ${doc.length})`);

  const full = markdownEngine.renderMarkdownWithPlugins(doc, sectionOptions, true);
  const before = markdownEngine.getSectionCacheStats();
  const cached = markdownEngine.renderMarkdownWithPlugins(doc, sectionOptions);
  const afterCold = markdownEngine.getSectionCacheStats();
  assert.equal(cached, full, 'sectioned output must be byte-identical to full render');
  assert.ok(afterCold.misses > before.misses, 'cold render should populate section cache');
  assert.equal(afterCold.fallbacks, before.fallbacks);
  assert.equal(afterCold.size, afterCold.misses, 'one cache entry per distinct section');

  // 跨节重名标题（含自然以 -1 结尾的标题）全局去重后仍与全量渲染一致
  const ids = [...cached.matchAll(/<h[1-6][^>]*\sid="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.slice(0, 6), [
    'overview--中文',
    'overview--中文-1',
    'overview-1',
    'overview--中文-2',
    'overview--中文-3',
    'overview-1-1',
  ]);
  assert.equal(new Set(ids).size, ids.length, 'heading ids must be globally unique');

  // 重复渲染：全部命中，不再调用 processor
  const warm = markdownEngine.renderMarkdownWithPlugins(doc, sectionOptions);
  const afterWarm = markdownEngine.getSectionCacheStats();
  assert.equal(warm, full);
  assert.equal(afterWarm.misses, afterCold.misses);
  assert.ok(afterWarm.hits >= afterCold.hits + 3 * 24);

  // 仅编辑一个 section：只重算该节，其余全部命中
  const edited = doc.replace('section 5 正文', 'section 5 正文（已修改）');
  const editedOut = markdownEngine.renderMarkdownWithPlugins(edited, sectionOptions);
  const afterEdit = markdownEngine.getSectionCacheStats();
  assert.equal(
    editedOut,
    markdownEngine.renderMarkdownWithPlugins(edited, sectionOptions, true),
  );
  assert.equal(afterEdit.misses, afterWarm.misses + 1, 'only the edited section should miss');
  assert.equal(
    afterEdit.hits - afterWarm.hits,
    3 * 24 - 1,
    'all other sections should be served from cache',
  );
});

test('section cache falls back to full render for TOC, footnotes and reference definitions', () => {
  const doc = makeSectionsDoc(12);
  const markers = [
    '[TOC]',
    'inline footnote[^1]\n\n[^1]: footnote body',
    'reference [docs]\n\n[docs]: https://example.com/docs',
  ];
  for (const marker of markers) {
    const fullDoc = `${doc}\n${marker}\n`;
    const before = markdownEngine.getSectionCacheStats();
    const cached = markdownEngine.renderMarkdownWithPlugins(fullDoc, sectionOptions);
    const after = markdownEngine.getSectionCacheStats();
    assert.equal(
      cached,
      markdownEngine.renderMarkdownWithPlugins(fullDoc, sectionOptions, true),
      `fallback output must match full render for ${marker.split('\n')[0]}`,
    );
    assert.equal(after.fallbacks, before.fallbacks + 1);
    assert.equal(after.misses, before.misses, 'fallback should not populate section cache');
    if (marker === '[TOC]') assert.ok(cached.includes('class="toc-inline"'));
  }
});

// ===== 搜索索引整文件预筛 + 多行行号定位 =====

test('search index prefilters whole files and reports precise multi-line hits', async () => {
  openDialogResult = { canceled: true, filePaths: [] };
  const root = freshDir('search-simd');
  await trustFolder(root);

  const multiPath = path.join(root, 'multi.md');
  const upperPath = path.join(root, 'upper.md');
  const zhPath = path.join(root, 'zh.md');
  fs.writeFileSync(
    multiPath,
    [
      'first line without match',
      '  needle appears twice: needle and NEEDLE  ',
      'third line',
      'Needle again on line four',
      'last line needle',
    ].join('\n'),
    'utf8',
  );
  fs.writeFileSync(upperPath, 'ALPHA beta\ngamma ALPHA alpha\n', 'utf8');
  fs.writeFileSync(zhPath, '第一行\n这里有多行 命中 关键字\n最后 命中 一次\n', 'utf8');

  const needle = await main.searchWorkspaceFiles(root, 'needle', { ttlMs: 60000 });
  needle.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  assert.deepEqual(needle, [
    { path: multiPath, line: 2, content: 'needle appears twice: needle and NEEDLE' },
    { path: multiPath, line: 4, content: 'Needle again on line four' },
    { path: multiPath, line: 5, content: 'last line needle' },
  ]);

  const alpha = await main.searchWorkspaceFiles(root, 'alpha', { ttlMs: 60000 });
  alpha.sort((a, b) => a.line - b.line);
  assert.deepEqual(alpha, [
    { path: upperPath, line: 1, content: 'ALPHA beta' },
    { path: upperPath, line: 2, content: 'gamma ALPHA alpha' },
  ]);

  const zhPhrase = await main.searchWorkspaceFiles(root, '多行 命中', { ttlMs: 60000 });
  assert.deepEqual(zhPhrase, [{ path: zhPath, line: 2, content: '这里有多行 命中 关键字' }]);
  const zh = await main.searchWorkspaceFiles(root, '命中', { ttlMs: 60000 });
  zh.sort((a, b) => a.line - b.line);
  assert.deepEqual(zh, [
    { path: zhPath, line: 2, content: '这里有多行 命中 关键字' },
    { path: zhPath, line: 3, content: '最后 命中 一次' },
  ]);
  // 单字符查询（不走 Bloom 预筛）仍保持准确
  const singleChar = await main.searchWorkspaceFiles(root, '第', { ttlMs: 60000 });
  assert.deepEqual(singleChar, [{ path: zhPath, line: 1, content: '第一行' }]);

  // 写盘后索引精确更新：旧行号/旧内容立即消失
  await ipcHandlers.get('file:write')(trustedEvent(), multiPath, 'new line\nneedle on line two\n');
  const afterWrite = await main.searchWorkspaceFiles(root, 'needle', { ttlMs: 60000 });
  assert.deepEqual(afterWrite, [
    { path: multiPath, line: 2, content: 'needle on line two' },
  ]);

  // 删除后索引精确移除
  assert.equal(await ipcHandlers.get('file:delete')(trustedEvent(), multiPath), true);
  const afterDelete = await main.searchWorkspaceFiles(root, 'needle', { ttlMs: 60000 });
  assert.deepEqual(afterDelete, []);
});

// ===== 复核修复回归 =====

test('custom markdown plugins keep whole-document semantics (section cache bypassed)', () => {
  const doc = makeSectionsDoc(24);
  assert.ok(doc.length >= 4096);
  function rehypeNodeCount() {
    return (tree) => {
      let count = 0;
      const walk = (node) => {
        count += 1;
        for (const child of node.children ?? []) walk(child);
      };
      walk(tree);
      tree.children.push({
        type: 'element',
        tagName: 'div',
        properties: { dataNodeCount: String(count) },
        children: [{ type: 'text', value: String(count) }],
      });
    };
  }
  const options = { remarkPlugins: [], rehypePlugins: [[rehypeSlug], [rehypeNodeCount]] };
  const before = markdownEngine.getSectionCacheStats();
  const cached = markdownEngine.renderMarkdownWithPlugins(doc, options);
  const after = markdownEngine.getSectionCacheStats();
  assert.equal(cached, markdownEngine.renderMarkdownWithPlugins(doc, options, true));
  assert.equal(
    cached.match(/data-node-count="/g)?.length,
    1,
    'custom plugin must run once over the whole tree',
  );
  assert.equal(after.misses, before.misses, 'custom plugin must bypass section cache');
  assert.equal(after.fallbacks, before.fallbacks + 1);
});

test('blockquote and nested container reference definitions trigger full-document fallback', () => {
  const cases = [
    `${makeSectionsDoc(24)}\n> [docs]: https://example.com/docs\n\nSee [docs] here.\n`,
    `${makeSectionsDoc(24)}\n1. > [docs]: https://example.com/docs\n\n## Tail\n\nSee [docs] here.\n`,
    `${makeSectionsDoc(24)}\n- > 2) > [docs]: https://example.com/docs\n\n## Tail\n\nSee [docs] here.\n`,
  ];
  for (const doc of cases) {
    const before = markdownEngine.getSectionCacheStats();
    const cached = markdownEngine.renderMarkdownWithPlugins(doc, sectionOptions);
    const after = markdownEngine.getSectionCacheStats();
    assert.equal(cached, markdownEngine.renderMarkdownWithPlugins(doc, sectionOptions, true));
    assert.ok(cached.includes('<a href="https://example.com/docs">docs</a>'));
    assert.equal(after.fallbacks, before.fallbacks + 1);
    assert.equal(after.misses, before.misses);
  }
});

test('processor cache distinguishes deeply nested and cyclic plugin options', () => {
  function rehypeMarkOption(options) {
    const mark = options.a ? options.a.b.c.d.e.mark : options.mark;
    return (tree) => {
      tree.children.push({
        type: 'element',
        tagName: 'div',
        properties: { dataMark: String(mark) },
        children: [{ type: 'text', value: String(mark) }],
      });
    };
  }
  const doc = '```js\nconst x = 1\n```';
  const renderDeep = (mark) =>
    markdownEngine.renderMarkdownWithPlugins(doc, {
      remarkPlugins: [],
      rehypePlugins: [
        [markdownEngine.rehypeCachedHighlight],
        [rehypeCodeLabels, { lang: 'zh' }],
        [rehypeMarkOption, { a: { b: { c: { d: { e: { mark } } } } } }],
      ],
    });
  const first = renderDeep('A');
  const second = renderDeep('B');
  assert.ok(first.includes('data-mark="A"'));
  assert.ok(second.includes('data-mark="B"'));
  assert.notEqual(first, second);

  const renderCyclic = (mark) => {
    const options = { mark };
    options.self = options;
    return markdownEngine.renderMarkdownWithPlugins(doc, {
      remarkPlugins: [],
      rehypePlugins: [[rehypeMarkOption, options]],
    });
  };
  assert.ok(renderCyclic('C').includes('data-mark="C"'));
  assert.ok(renderCyclic('D').includes('data-mark="D"'));
});

test('PluginRegistry clears cached languages on unregister, reload and in-flight stale loads', async () => {
  const originalWindow = globalThis.window;
  globalThis.window = { electronAPI: { scanPlugins: async () => [] } };
  try {
    const registry = new PluginRegistry();
    const makePlugin = (label, calls, delayMs = 0) => ({
      id: 'ext-lang',
      name: 'Ext Lang',
      version: '1.0.0',
      codeLanguageLoaders: {
        python: {
          key: 'py',
          load: async () => {
            calls.push(label);
            if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
            return { language: { name: label } };
          },
        },
      },
    });

    const calls1 = [];
    await registry.registerExternal(makePlugin('old', calls1));
    await registry.ensureCodeLanguages(['python']);
    assert.deepEqual(calls1, ['old']);
    assert.equal(registry.getCodeLanguages().python.language.name, 'old');

    await registry.reloadExternal();
    assert.deepEqual(registry.getCodeLanguages(), {});

    const calls2 = [];
    await registry.registerExternal(makePlugin('new', calls2));
    await registry.ensureCodeLanguages(['python']);
    assert.deepEqual(calls2, ['new']);
    assert.equal(registry.getCodeLanguages().python.language.name, 'new');
    registry.unregister('ext-lang');

    // 在途旧加载被注销清缓存后不得回写过期语言包
    const slowPlugin = {
      id: 'ext-slow',
      name: 'Slow',
      version: '1.0.0',
      codeLanguageLoaders: {
        python: {
          key: 'py',
          load: async () => {
            await new Promise((resolve) => setTimeout(resolve, 20));
            return { language: { name: 'stale' } };
          },
        },
      },
    };
    registry.register(slowPlugin);
    const pending = registry.ensureCodeLanguages(['python']);
    await new Promise((resolve) => setTimeout(resolve, 5));
    registry.unregister('ext-slow');
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(registry.getCodeLanguages(), {});

    const calls3 = [];
    await registry.registerExternal({ ...makePlugin('fresh', calls3), id: 'ext-slow' });
    await registry.ensureCodeLanguages(['python']);
    assert.deepEqual(calls3, ['fresh']);
    assert.equal(registry.getCodeLanguages().python.language.name, 'fresh');
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test('extractFenceLanguages recognizes fences inside blockquotes and lists', () => {
  const md = [
    '> ```python',
    '> > ~~~ts',
    '- ```go',
    '1. ```rust',
    '  - ```js',
    '    ```ruby',
  ].join('\n');
  assert.deepEqual(markdown.extractFenceLanguages(md).sort(), ['go', 'js', 'python', 'rust', 'ts']);
});

test('codemirror-markdown chunk excludes HTML/CSS/JavaScript language packs', () => {
  const configSrc = fs.readFileSync(path.join(repoRoot, 'vite.config.ts'), 'utf8');
  const mdGroup = /name: 'codemirror-markdown'[\s\S]*?test:\s*(\/.*\/),/.exec(configSrc);
  assert.ok(mdGroup, 'codemirror-markdown group should exist');
  assert.equal(/(html|css|javascript)/.test(mdGroup[1]), false);
  assert.ok(mdGroup[1].includes('lang-markdown'));
  const embeddedGroup = /name: 'codemirror-embedded-langs'[\s\S]*?test:\s*(\/.*\/),/.exec(configSrc);
  assert.ok(embeddedGroup, 'separate embedded langs group should exist');
  assert.ok(/lang-\(html\|css\|javascript\)/.test(embeddedGroup[1]));

  const assetsDir = path.join(repoRoot, 'dist/assets');
  if (!fs.existsSync(assetsDir)) return;
  const assetNames = fs.readdirSync(assetsDir);
  const mdChunk = assetNames.find((name) => /^codemirror-markdown-.*\.js$/.test(name));
  if (!mdChunk) return;
  const mdSource = fs.readFileSync(path.join(assetsDir, mdChunk), 'utf8');
  const embeddedChunk = assetNames.find((name) => /^codemirror-embedded-langs-.*\.js$/.test(name));
  assert.ok(embeddedChunk, 'build should emit a separate embedded langs chunk');
  assert.ok(mdSource.includes(`./${embeddedChunk}`));
  assert.equal(mdSource.includes('matchClosingTags===!1'), false);
});

test('search index caps metadata entries and scans overflow on demand', async () => {
  openDialogResult = { canceled: true, filePaths: [] };
  const root = freshDir('search-cap');
  await trustFolder(root);
  for (let i = 0; i < 8; i++) {
    fs.writeFileSync(path.join(root, `f${i}.md`), `needle in file ${i}\n`, 'utf8');
  }

  const first = await main.searchWorkspaceFiles(root, 'needle', { ttlMs: 0, maxIndexEntries: 3 });
  assert.equal(first.length, 8, 'overflow files must be found via on-demand disk scan');
  const stats = main.getSearchIndexStats(root);
  assert.equal(stats.entries, 3, 'index entries must respect the cap');
  assert.equal(stats.truncated, true);
  assert.ok(stats.totalBytes > 0, 'metadata entries must count toward the index budget');

  // 短窗内再次搜索：已索引文件走缓存，溢出文件按需扫描磁盘
  const second = await main.searchWorkspaceFiles(root, 'needle', { ttlMs: 60000 });
  assert.equal(second.length, 8);
  assert.equal(new Set(second.map((r) => r.path)).size, 8);

  // 索引已满时新增文件仍能通过溢出扫描命中
  const extra = path.join(root, 'extra.md');
  const created = await ipcHandlers.get('file:create')(
    trustedEvent(),
    extra,
    'overflow needle\n',
  );
  assert.equal(created.ok, true);
  const third = await main.searchWorkspaceFiles(root, 'needle', { ttlMs: 60000 });
  assert.equal(third.length, 9);
  assert.ok(third.some((r) => r.path === extra));
});
