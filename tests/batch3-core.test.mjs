import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

// ===== 隔离环境：临时目录 + Electron 模拟 =====

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'markedit-batch3-'));
const userDataDir = path.join(tmpRoot, 'user-data');
const homeDir = path.join(tmpRoot, 'home');
const appPathDir = path.join(tmpRoot, 'app');
for (const dir of [userDataDir, homeDir, appPathDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

globalThis.__electronTestMock = {
  app: {
    isPackaged: false,
    commandLine: { appendSwitch() {} },
    requestSingleInstanceLock: () => false,
    quit() {},
    on() {},
    whenReady: () => ({ then() {} }),
    getPath: (name) => {
      if (name === 'userData') return userDataDir;
      if (name === 'home') return homeDir;
      return tmpRoot;
    },
    getAppPath: () => appPathDir,
  },
  BrowserWindow: class {
    static getAllWindows() {
      return [];
    }
    static getFocusedWindow() {
      return null;
    }
    static fromWebContents() {
      return null;
    }
  },
  dialog: {
    showMessageBox: async () => ({ response: 0 }),
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    showSaveDialog: async () => ({ canceled: true }),
  },
  ipcMain: { handle() {}, on() {} },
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
  shell: { openExternal() {}, openPath: async () => '', trashItem: async () => {} },
  webUtils: { getPathForFile: () => '' },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'electron') {
      return { url: 'mock:electron', shortCircuit: true };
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

// ===== P3-4：启动/第二实例参数解析 =====

test('extractExternalArgs filters dev entries and CLI flags', () => {
  const extract = main.extractExternalArgs;

  assert.deepEqual(
    extract(['/usr/bin/electron', '.', '--no-sandbox', '/path/to/note.md'], false, '/usr/bin/electron'),
    ['/path/to/note.md'],
  );
  assert.deepEqual(
    extract(['/usr/bin/electron', 'electron/main.js'], false, '/usr/bin/electron'),
    [],
  );
  assert.deepEqual(
    extract(
      ['/usr/bin/electron', './electron/main.js', '--inspect', '/path/to/note.md'],
      false,
      '/usr/bin/electron',
    ),
    ['/path/to/note.md'],
  );
  // app.getAppPath() 作为开发入口时同样跳过（其下的用户文件保留）
  assert.deepEqual(
    extract(
      ['/usr/bin/electron', '/home/me/editor-app', '/home/me/editor-app/note.md'],
      false,
      '/usr/bin/electron',
      '/home/me/editor-app',
    ),
    ['/home/me/editor-app/note.md'],
  );
  // Windows 分隔符与 `.\` 入口
  assert.deepEqual(
    extract(
      ['C:\\electron.exe', '.\\', '--inspect', 'C:\\notes\\a.md'],
      false,
      'C:\\electron.exe',
    ),
    ['C:\\notes\\a.md'],
  );
  // `--` 后的 `-` 开头文件名和其他项目的 electron/main.js 不得被误过滤
  assert.deepEqual(
    extract(
      ['/usr/bin/electron', '.', '--no-sandbox', '--', '-note.md', '/other/notes/electron/main.js'],
      false,
      '/usr/bin/electron',
      '/home/me/editor-app',
    ),
    ['-note.md', '/other/notes/electron/main.js'],
  );
});

test('extractExternalArgs keeps user paths in packaged mode and strips flags/execPath', () => {
  const extract = main.extractExternalArgs;
  const exe = 'C:\\Program Files\\MarkEdit\\MarkEdit.exe';

  assert.deepEqual(
    extract([exe, '--flag', 'C:\\dir', 'C:\\file.md'], true, exe),
    ['C:\\dir', 'C:\\file.md'],
  );
  assert.deepEqual(
    extract(['/app/exe', '', '   ', '/app/exe', '--x', '/a.md'], true, '/app/exe'),
    ['/a.md'],
  );
  assert.deepEqual(extract([], true, '/app/exe'), []);
  assert.deepEqual(extract(['/app/exe'], true, '/app/exe'), []);
});

// ===== P3-2 / P3-3：依赖声明、示例对齐与废弃目录清理 =====

test('package.json declares direct source dependencies already in the lockfile', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8'));

  assert.equal(pkg.devDependencies['highlight.js'], '^11.11.1');
  assert.equal(pkg.devDependencies['@types/node'], '^24.12.4');
  assert.equal(lock.packages['node_modules/highlight.js'].version, '11.11.1');
  assert.equal(lock.packages['node_modules/@types/node'].version, '24.12.4');
});

test('md-syntax plugin example is aligned and .staging is gone', () => {
  const pluginSrc = fs.readFileSync(path.join(repoRoot, 'plugins/md-syntax/index.js'), 'utf8');
  const exampleSrc = fs.readFileSync(
    path.join(repoRoot, 'examples/plugins/md-syntax/index.js'),
    'utf8',
  );
  assert.equal(exampleSrc, pluginSrc);

  assert.equal(fs.existsSync(path.join(repoRoot, '.staging')), false);
  const tracked = execFileSync('git', ['ls-files', '.staging'], { cwd: repoRoot, encoding: 'utf8' });
  assert.equal(tracked.trim(), '');

  const readme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
  assert.match(readme, /MarkEdit\.Setup\.<version>\.exe/);
  assert.equal(readme.includes('Setup 1.7.0.exe'), false);
  assert.equal(readme.includes('Setup 1.6.0.exe'), false);
});
