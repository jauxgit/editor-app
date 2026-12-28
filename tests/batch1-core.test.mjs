import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { registerHooks } from 'node:module';

// ===== 隔离环境：临时目录 + Electron / child_process 模拟 =====

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'markedit-batch1-'));
const userDataDir = path.join(tmpRoot, 'user-data');
const homeDir = path.join(tmpRoot, 'home');
const appPathDir = path.join(tmpRoot, 'app');
const updatesDir = path.join(userDataDir, 'updates');
for (const dir of [userDataDir, homeDir, appPathDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

const ipcHandlers = new Map();
const messageBoxCalls = [];
const trashed = [];
const quitState = { calls: 0 };
const windowsState = { list: [], focused: null, fromWebContents: null };

let messageBoxResponse = 0;
let openDialogResult = { canceled: true, filePaths: [] };
let saveDialogResult = { canceled: true };
let netFetchImpl = async () => {
  throw new Error('net.fetch not mocked');
};
let spawnImpl = () => {
  throw new Error('spawn not mocked');
};

class FakeBrowserWindow {
  static getAllWindows() {
    return windowsState.list;
  }
  static getFocusedWindow() {
    return windowsState.focused;
  }
  static fromWebContents() {
    return windowsState.fromWebContents;
  }
}

globalThis.__electronTestMock = {
  app: {
    isPackaged: true,
    commandLine: { appendSwitch() {} },
    requestSingleInstanceLock: () => false,
    quit: () => {
      quitState.calls += 1;
    },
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
    showSaveDialog: async () => saveDialogResult,
  },
  ipcMain: {
    handle: (channel, handler) => {
      ipcHandlers.set(channel, handler);
    },
    on: () => {},
  },
  Menu: { setApplicationMenu() {} },
  nativeImage: {
    createFromPath: () => ({
      isEmpty: () => true,
      resize: () => ({ toPNG: () => Buffer.alloc(0) }),
    }),
  },
  net: { fetch: (...args) => netFetchImpl(...args) },
  protocol: { registerSchemesAsPrivileged() {}, handle() {} },
  shell: {
    openExternal() {},
    openPath: async () => '',
    trashItem: async (target) => {
      trashed.push(target);
    },
  },
  webUtils: { getPathForFile: () => '' },
};

globalThis.__testNetFetch = (...args) => netFetchImpl(...args);
globalThis.__testSpawn = (...args) => spawnImpl(...args);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'electron') {
      return { url: 'mock:electron', shortCircuit: true };
    }
    if (specifier === 'node:child_process') {
      return { url: 'mock:child_process', shortCircuit: true };
    }
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-zA-Z0-9]+$/.test(specifier)
    ) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        // fall through to default resolution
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
export const shell = m.shell;
export const webUtils = m.webUtils;`,
      };
    }
    if (url === 'mock:child_process') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `export function spawn(...args) { return globalThis.__testSpawn(...args); }`,
      };
    }
    return nextLoad(url, context);
  },
});

const main = await import('../electron/main.js');
const commands = await import('../src/lib/commands.ts');
const { useWorkspaceStore } = await import('../src/stores/workspaceStore.ts');
const { useEditorStore } = await import('../src/stores/editorStore.ts');
const { useUpdateStore } = await import('../src/stores/updateStore.ts');

// ===== 通用辅助（每个用例自建输入，避免顺序依赖） =====

const trustedEvent = (url = 'markedit://app/index.html') => ({
  senderFrame: { url },
  sender: { id: 1 },
});
const untrustedEvent = () => trustedEvent('https://evil.example/');

function makeFakeWindow() {
  return {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false, send() {} },
    once() {},
  };
}

function makeConfirmWindow(allow) {
  return {
    isDestroyed: () => false,
    webContents: {
      isDestroyed: () => false,
      send: (channel, requestId) => {
        if (channel !== 'app:beforeUpdateInstall') return;
        queueMicrotask(() => {
          ipcHandlers.get('window:confirmUpdateInstall')(trustedEvent(), requestId, allow);
        });
      },
    },
    once() {},
  };
}

function resetState() {
  messageBoxResponse = 0;
  messageBoxCalls.length = 0;
  trashed.length = 0;
  quitState.calls = 0;
  windowsState.list = [];
  windowsState.focused = null;
  windowsState.fromWebContents = null;
  openDialogResult = { canceled: true, filePaths: [] };
  saveDialogResult = { canceled: true };
  netFetchImpl = async () => {
    throw new Error('net.fetch not mocked');
  };
  spawnImpl = () => {
    throw new Error('spawn not mocked');
  };
  if ('window' in globalThis) delete globalThis.window;
}

function freshDir(name) {
  const dir = path.join(tmpRoot, `${name}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function trustFolder(folderPath) {
  windowsState.focused = makeFakeWindow();
  openDialogResult = { canceled: false, filePaths: [folderPath] };
  const result = await ipcHandlers.get('dialog:openFolder')(trustedEvent());
  windowsState.focused = null;
  assert.equal(result?.path, folderPath);
}

function makeBody(chunks, delayMs = 0) {
  let index = 0;
  return {
    getReader: () => ({
      read: async () => {
        if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (index >= chunks.length) return { done: true };
        return { done: false, value: chunks[index++] };
      },
      cancel: async () => {},
    }),
  };
}

function makeOkResponse(payload, { url = '', delayMs = 0 } = {}) {
  const bytes = typeof payload === 'string' ? new TextEncoder().encode(payload) : payload;
  return {
    ok: true,
    status: 200,
    url,
    headers: {
      get: (name) =>
        name.toLowerCase() === 'content-length' ? String(bytes.length) : null,
    },
    body: makeBody([bytes], delayMs),
  };
}

function makeRedirectResponse(location, status = 302) {
  return {
    ok: false,
    status,
    url: '',
    headers: {
      get: (name) => (name.toLowerCase() === 'location' ? location : null),
    },
    body: { cancel: async () => {} },
  };
}

const RELEASE_URL = (name) =>
  `https://github.com/jauxgit/editor-app/releases/download/v1.8.0/${name}`;

async function downloadTrustedInstaller(name, payload = 'installer-bytes') {
  netFetchImpl = async () => makeOkResponse(payload);
  windowsState.focused = makeFakeWindow();
  const result = await ipcHandlers.get('download:start')(trustedEvent(), {
    url: RELEASE_URL(name),
    filename: name,
  });
  windowsState.focused = null;
  assert.equal(result.success, true, `download failed: ${result.reason}`);
  return result.filePath;
}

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

// ===== 1. 更新下载来源与重定向校验 =====

test('download URL whitelist only accepts this repo release assets', () => {
  resetState();
  assert.equal(
    main.isAllowedDownloadUrl(
      'https://github.com/jauxgit/editor-app/releases/download/v1.8.0/MarkEdit.Setup.exe',
    ),
    true,
  );
  assert.equal(
    main.isAllowedDownloadUrl('https://github.com/other/repo/releases/download/v1/a.exe'),
    false,
  );
  assert.equal(
    main.isAllowedDownloadUrl(
      'https://github.com/jauxgit/other-repo/releases/download/v1/a.exe',
    ),
    false,
  );
  assert.equal(main.isAllowedDownloadUrl('https://objects.githubusercontent.com/a/b'), false);
  assert.equal(
    main.isAllowedDownloadUrl(
      'http://github.com/jauxgit/editor-app/releases/download/v1/a.exe',
    ),
    false,
  );
  assert.equal(
    main.isAllowedDownloadUrl(
      'https://github.com.evil.com/jauxgit/editor-app/releases/download/v1/a.exe',
    ),
    false,
  );
  assert.equal(main.isAllowedDownloadUrl('https://github.com/jauxgit/editor-app/releases'), false);
  assert.equal(main.isAllowedDownloadUrl(''), false);
  assert.equal(main.isAllowedDownloadUrl(undefined), false);
});

test('redirect targets must stay in repo release path or GitHub release CDN', () => {
  resetState();
  assert.equal(
    main.isAllowedReleaseRedirectUrl(
      'https://github.com/jauxgit/editor-app/releases/download/v1.8.0/MarkEdit.Setup.exe',
    ),
    true,
  );
  assert.equal(main.isAllowedReleaseRedirectUrl('https://objects.githubusercontent.com/abc'), true);
  assert.equal(
    main.isAllowedReleaseRedirectUrl('https://release-assets.githubusercontent.com/abc'),
    true,
  );
  assert.equal(
    main.isAllowedReleaseRedirectUrl('https://github-releases.githubusercontent.com/abc'),
    true,
  );
  assert.equal(
    main.isAllowedReleaseRedirectUrl('https://github.com/other/repo/releases/download/v1/a.exe'),
    false,
  );
  assert.equal(
    main.isAllowedReleaseRedirectUrl('https://github.com/jauxgit/editor-app/releases/latest'),
    false,
  );
  assert.equal(main.isAllowedReleaseRedirectUrl('https://evil.example/a.exe'), false);
  assert.equal(main.isAllowedReleaseRedirectUrl('http://objects.githubusercontent.com/a'), false);
});

// ===== 2. 路径、图片格式与文件头识别辅助 =====

test('path traversal guards, image extensions and magic-byte detection', () => {
  resetState();
  const imagesDir = path.join(tmpRoot, 'ws', 'assets', 'images');
  assert.equal(main.isPathInside(imagesDir, path.join(imagesDir, 'img.png')), true);
  assert.equal(main.isPathInside(imagesDir, path.join(imagesDir, 'sub', 'img.png')), true);
  assert.equal(main.isPathInside(imagesDir, path.join(imagesDir, '..', 'evil.png')), false);
  assert.equal(main.isPathInside(imagesDir, imagesDir), false);
  assert.equal(main.isPathWithin(imagesDir, imagesDir), true);
  assert.equal(main.isPathInside(imagesDir, `${imagesDir}-evil/img.png`), false);

  assert.equal(main.getImageExtension('png'), '.png');
  assert.equal(main.getImageExtension('JPEG'), '.jpg');
  assert.equal(main.getImageExtension('jpg'), '.jpg');
  assert.equal(main.getImageExtension('gif'), '.gif');
  assert.equal(main.getImageExtension('webp'), '.webp');
  assert.equal(main.getImageExtension('bmp'), '.bmp');
  assert.equal(main.getImageExtension('svg'), '.png');
  assert.equal(main.getImageExtension(''), '.png');

  assert.equal(main.detectImageExtension(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d])), '.png');
  assert.equal(main.detectImageExtension(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), '.jpg');
  assert.equal(main.detectImageExtension(Buffer.from('GIF89a')), '.gif');
  assert.equal(
    main.detectImageExtension(
      Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]),
    ),
    '.webp',
  );
  assert.equal(main.detectImageExtension(Buffer.from([0x42, 0x4d, 0x00])), '.bmp');
  assert.equal(main.detectImageExtension(Buffer.from('plain text')), null);
  assert.equal(main.detectImageExtension(null), null);

  const a = main.buildUniqueImageFilename(Buffer.from('same'), '.png');
  const b = main.buildUniqueImageFilename(Buffer.from('same'), '.png');
  assert.match(a, /^img-[a-f0-9]{12}-\d+-[a-f0-9]{8}\.png$/);
  assert.notEqual(a, b);
});

test('resolveRealTargetPath resolves symlinks and rejects dangling links', (t) => {
  resetState();
  const dir = freshDir('realpath');
  const file = path.join(dir, 'note.md');
  fs.writeFileSync(file, 'x', 'utf8');
  assert.equal(main.resolveRealTargetPath(file), fs.realpathSync(file));

  const outside = freshDir('realpath-outside');
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret', 'utf8');
  const link = path.join(dir, 'link');
  try {
    fs.symlinkSync(outside, link, 'dir');
  } catch {
    t.skip('symlink not supported on this platform');
    return;
  }
  assert.equal(
    main.resolveRealTargetPath(path.join(link, 'new.md')),
    path.join(fs.realpathSync(outside), 'new.md'),
  );

  const dangling = path.join(dir, 'dangling');
  fs.symlinkSync(path.join(outside, 'missing.md'), dangling, 'file');
  assert.equal(main.resolveRealTargetPath(dangling), null);
});

// ===== 3. 图片写入 IPC =====

test('image:writeBase64 detects bare base64 formats and ignores caller filename', async () => {
  resetState();
  const workspaceRoot = freshDir('image-workspace');
  await trustFolder(workspaceRoot);
  const handler = ipcHandlers.get('image:writeBase64');
  const imagesDir = path.join(workspaceRoot, 'assets', 'images');

  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const jpeg = await handler(
    trustedEvent(),
    workspaceRoot,
    jpegBytes.toString('base64'),
    'image.png',
  );
  assert.match(jpeg.filename, /\.jpg$/);
  assert.equal(path.dirname(jpeg.path), imagesDir);
  assert.equal(fs.existsSync(jpeg.path), true);

  const webpBytes = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP'),
    Buffer.from([0x56, 0x50]),
  ]);
  const webp = await handler(
    trustedEvent(),
    workspaceRoot,
    webpBytes.toString('base64'),
    'image.png',
  );
  assert.match(webp.filename, /\.webp$/);

  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d]);
  const pngDataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`;
  const first = await handler(trustedEvent(), workspaceRoot, pngDataUrl, '../../escape.png');
  const second = await handler(trustedEvent(), workspaceRoot, pngDataUrl, 'image.png');
  assert.match(first.filename, /\.png$/);
  assert.notEqual(first.filename, 'escape.png');
  assert.notEqual(first.filename, second.filename);
  assert.equal(fs.existsSync(path.join(workspaceRoot, 'escape.png')), false);
  assert.equal(fs.existsSync(path.join(tmpRoot, 'escape.png')), false);

  await assert.rejects(
    () => handler(untrustedEvent(), workspaceRoot, pngDataUrl, 'a.png'),
    /Untrusted IPC sender/,
  );
});

test('image:writeBase64 rejects untrusted workspace and userData targets', async () => {
  resetState();
  // 再嵌一层，确保父目录不是敏感目录的上级，从而走「询问信任父目录」分支
  const workspaceRoot = path.join(freshDir('image-forbidden-base'), 'workspace');
  fs.mkdirSync(workspaceRoot, { recursive: true });
  windowsState.focused = makeFakeWindow();
  messageBoxResponse = 0;
  const handler = ipcHandlers.get('image:writeBase64');
  const dataUrl = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64')}`;

  const denied = await handler(trustedEvent(), workspaceRoot, dataUrl, 'a.png');
  assert.equal(denied.success, false);
  assert.equal(denied.reason, 'forbidden');
  assert.equal(messageBoxCalls.length, 1);
  assert.equal(fs.existsSync(path.join(workspaceRoot, 'assets')), false);

  const before = messageBoxCalls.length;
  const userDataDenied = await handler(trustedEvent(), userDataDir, dataUrl, 'a.png');
  assert.equal(userDataDenied.success, false);
  assert.equal(messageBoxCalls.length, before);
  assert.equal(fs.existsSync(path.join(userDataDir, 'assets')), false);
});

test('image:copy requires trusted source and trusted workspace', async () => {
  resetState();
  const workspaceRoot = freshDir('image-copy-ws');
  await trustFolder(workspaceRoot);
  const handler = ipcHandlers.get('image:copy');

  const sourceInside = path.join(workspaceRoot, 'src.png');
  fs.writeFileSync(sourceInside, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const ok = await handler(trustedEvent(), sourceInside, workspaceRoot);
  assert.equal(ok.filename.endsWith('.png'), true);
  assert.equal(fs.existsSync(ok.path), true);

  const otherDir = freshDir('image-copy-other');
  const sourceOutside = path.join(otherDir, 'secret.png');
  fs.writeFileSync(sourceOutside, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const badSource = await handler(trustedEvent(), sourceOutside, workspaceRoot);
  assert.equal(badSource.success, false);
  assert.equal(badSource.reason, 'invalid_source');

  const untrustedWs = freshDir('image-copy-untrusted');
  windowsState.focused = makeFakeWindow();
  messageBoxResponse = 0;
  const badWs = await handler(trustedEvent(), sourceInside, untrustedWs);
  assert.equal(badWs.success, false);
  assert.equal(badWs.reason, 'forbidden');
});

// ===== 4. 写入型 IPC 的信任边界 =====

test('trusted sender URL validation and sensitive path helpers', () => {
  resetState();
  assert.equal(main.isTrustedSenderUrl('markedit://app/index.html', false), true);
  assert.equal(main.isTrustedSenderUrl('markedit://evil.com/index.html', false), false);
  assert.equal(main.isTrustedSenderUrl('markedit://plugins/demo/index.js', false), false);
  assert.equal(main.isTrustedSenderUrl('markedit:///index.html', false), false);
  assert.equal(main.isTrustedSenderUrl('http://localhost:5173/', true), true);
  assert.equal(main.isTrustedSenderUrl('http://localhost:5173.evil.com/', true), false);
  assert.equal(main.isTrustedSenderUrl('http://localhost:5173/', false), false);
  assert.equal(main.isTrustedSenderUrl('', false), false);

  assert.equal(main.isSensitivePath(homeDir), true);
  assert.equal(main.isSensitivePath(userDataDir), true);
  assert.equal(main.isSensitivePath(appPathDir), true);
  assert.equal(main.isSensitivePath(path.join(homeDir, 'notes', 'a.md')), false);
  assert.equal(main.isSensitivePath(path.parse(process.cwd()).root), true);
});

test('file:create is exclusive and only writes inside trusted boundaries', async () => {
  resetState();
  const create = ipcHandlers.get('file:create');
  const dir = freshDir('create-dir');
  windowsState.focused = makeFakeWindow();
  const denied = await create(trustedEvent(), path.join(dir, 'new.md'), 'x');
  assert.deepEqual(denied, { ok: false, reason: 'forbidden' });
  assert.equal(fs.existsSync(path.join(dir, 'new.md')), false);

  messageBoxResponse = 1;
  assert.deepEqual(await create(trustedEvent(), path.join(dir, 'new.md'), 'hello'), { ok: true });
  assert.equal(fs.readFileSync(path.join(dir, 'new.md'), 'utf8'), 'hello');

  const filePath = path.join(dir, 'new.md');
  assert.deepEqual(await create(trustedEvent(), filePath, 'overwrite'), {
    ok: false,
    reason: 'exists',
  });
  assert.equal(fs.readFileSync(filePath, 'utf8'), 'hello');

  await assert.rejects(
    () => create(untrustedEvent(), path.join(dir, 'other.md'), ''),
    /Untrusted IPC sender/,
  );
  await assert.rejects(
    () => ipcHandlers.get('file:read')(untrustedEvent(), filePath),
    /Untrusted IPC sender/,
  );
});

test('file:write allows trusted root or dialog-opened file and blocks userData', async () => {
  resetState();
  const write = ipcHandlers.get('file:write');

  const untrustedDir = freshDir('write-untrusted');
  const untrustedFile = path.join(untrustedDir, 'a.md');
  windowsState.focused = makeFakeWindow();
  messageBoxResponse = 0;
  await assert.rejects(() => write(trustedEvent(), untrustedFile, 'x'), /not trusted/);
  assert.equal(fs.existsSync(untrustedFile), false);
  assert.equal(messageBoxCalls.length, 1);

  const rootDir = freshDir('write-root');
  await trustFolder(rootDir);
  const rootFile = path.join(rootDir, 'note.md');
  messageBoxCalls.length = 0;
  assert.equal(await write(trustedEvent(), rootFile, 'root-content'), true);
  assert.equal(fs.readFileSync(rootFile, 'utf8'), 'root-content');
  assert.equal(messageBoxCalls.length, 0);

  const singleDir = freshDir('write-single');
  const singleFile = path.join(singleDir, 'single.md');
  fs.writeFileSync(singleFile, 'old', 'utf8');
  windowsState.focused = makeFakeWindow();
  openDialogResult = { canceled: false, filePaths: [singleFile] };
  const opened = await ipcHandlers.get('dialog:openFile')(trustedEvent());
  assert.equal(opened.path, singleFile);
  windowsState.focused = null;
  messageBoxCalls.length = 0;
  assert.equal(await write(trustedEvent(), singleFile, 'updated'), true);
  assert.equal(fs.readFileSync(singleFile, 'utf8'), 'updated');
  assert.equal(messageBoxCalls.length, 0);

  const sibling = path.join(singleDir, 'sibling.md');
  windowsState.focused = makeFakeWindow();
  messageBoxResponse = 0;
  await assert.rejects(() => write(trustedEvent(), sibling, 'x'), /not trusted/);
  assert.equal(fs.existsSync(sibling), false);

  const trustFile = path.join(userDataDir, 'trusted-roots.json');
  const before = messageBoxCalls.length;
  await assert.rejects(() => write(trustedEvent(), trustFile, '{}'), /not trusted/);
  assert.equal(messageBoxCalls.length, before);
});

test('dir:ensure requires a trusted target', async () => {
  resetState();
  const ensureDir = ipcHandlers.get('dir:ensure');
  const dir = freshDir('ensure-untrusted');
  windowsState.focused = makeFakeWindow();
  messageBoxResponse = 0;
  await assert.rejects(() => ensureDir(trustedEvent(), path.join(dir, 'sub')), /not trusted/);
  assert.equal(fs.existsSync(path.join(dir, 'sub')), false);

  await trustFolder(dir);
  assert.equal(await ensureDir(trustedEvent(), path.join(dir, 'sub')), true);
  assert.equal(fs.statSync(path.join(dir, 'sub')).isDirectory(), true);
});

test('file/dir delete and rename honour trust prompts, use trashItem and protect sensitive paths', async () => {
  resetState();
  const deleteFile = ipcHandlers.get('file:delete');
  const deleteDir = ipcHandlers.get('dir:delete');
  const rename = ipcHandlers.get('file:rename');
  windowsState.focused = makeFakeWindow();

  const legacyDir = freshDir('legacy-workspace');
  const victim = path.join(legacyDir, 'note.md');
  fs.writeFileSync(victim, 'content', 'utf8');

  messageBoxResponse = 0;
  assert.equal(await deleteFile(trustedEvent(), victim), false);
  assert.equal(trashed.length, 0);
  assert.equal(messageBoxCalls.length, 1);
  assert.equal(messageBoxCalls[0].title, 'Trust Folder');

  messageBoxResponse = 1;
  assert.equal(await deleteFile(trustedEvent(), victim), true);
  assert.deepEqual(trashed, [fs.realpathSync(victim)]);
  assert.equal(messageBoxCalls.length, 2);

  const trustFile = path.join(userDataDir, 'trusted-roots.json');
  const roots = JSON.parse(fs.readFileSync(trustFile, 'utf8'));
  assert.ok(roots.includes(fs.realpathSync(legacyDir)));

  const nestedDir = path.join(legacyDir, 'nested');
  fs.mkdirSync(nestedDir, { recursive: true });
  assert.equal(await deleteDir(trustedEvent(), nestedDir), true);
  assert.ok(trashed.includes(fs.realpathSync(nestedDir)));

  const from = path.join(legacyDir, 'from.md');
  fs.writeFileSync(from, 'x', 'utf8');
  const to = path.join(legacyDir, 'to.md');
  assert.equal(await rename(trustedEvent(), from, to), true);
  assert.equal(fs.existsSync(from), false);
  assert.equal(fs.existsSync(to), true);

  const before = messageBoxCalls.length;
  assert.equal(await deleteFile(trustedEvent(), homeDir), false);
  assert.equal(messageBoxCalls.length, before);
  assert.equal(trashed.includes(fs.realpathSync(homeDir)), false);
});

test('symlink inside trusted workspace cannot escape trust boundary', async (t) => {
  resetState();
  const workspace = freshDir('symlink-workspace');
  await trustFolder(workspace);
  const outside = freshDir('symlink-outside');
  const secret = path.join(outside, 'secret.md');
  fs.writeFileSync(secret, 'top-secret', 'utf8');
  const link = path.join(workspace, 'link');
  try {
    fs.symlinkSync(outside, link, 'dir');
  } catch {
    t.skip('symlink not supported on this platform');
    return;
  }
  windowsState.focused = makeFakeWindow();
  messageBoxResponse = 0;

  assert.equal(
    await ipcHandlers.get('file:delete')(trustedEvent(), path.join(link, 'secret.md')),
    false,
  );
  assert.equal(trashed.length, 0);
  assert.equal(fs.existsSync(secret), true);

  await assert.rejects(
    () => ipcHandlers.get('file:write')(trustedEvent(), path.join(link, 'secret.md'), 'hacked'),
    /not trusted/,
  );
  assert.equal(fs.readFileSync(secret, 'utf8'), 'top-secret');

  const created = await ipcHandlers
    .get('file:create')(trustedEvent(), path.join(link, 'new.md'), 'x');
  assert.deepEqual(created, { ok: false, reason: 'forbidden' });
  assert.equal(fs.existsSync(path.join(outside, 'new.md')), false);

  const dangling = path.join(workspace, 'dangling');
  fs.symlinkSync(path.join(outside, 'dangling-target.md'), dangling, 'file');
  await assert.rejects(
    () => ipcHandlers.get('file:write')(trustedEvent(), dangling, 'x'),
    /not trusted/,
  );
  assert.equal(fs.existsSync(path.join(outside, 'dangling-target.md')), false);
});

test('link/../ lexical collapse cannot escape trust boundary', async (t) => {
  resetState();
  const workspace = freshDir('dotdot-workspace');
  await trustFolder(workspace);
  const outside = freshDir('dotdot-outside');
  const secret = path.join(outside, 'secret.md');
  fs.writeFileSync(secret, 'top-secret', 'utf8');
  const link = path.join(workspace, 'link');
  try {
    fs.symlinkSync(outside, link, 'dir');
  } catch {
    t.skip('symlink not supported on this platform');
    return;
  }
  windowsState.focused = makeFakeWindow();
  messageBoxResponse = 0;

  const traversal = `${workspace}${path.sep}link${path.sep}..${path.sep}secret.md`;
  assert.equal(main.resolveRealTargetPath(traversal), null);

  await assert.rejects(
    () => ipcHandlers.get('file:write')(trustedEvent(), traversal, 'hacked'),
    /not trusted/,
  );
  assert.equal(fs.readFileSync(secret, 'utf8'), 'top-secret');

  const createTraversal = `${workspace}${path.sep}link${path.sep}..${path.sep}created.md`;
  assert.deepEqual(
    await ipcHandlers.get('file:create')(trustedEvent(), createTraversal, 'x'),
    { ok: false, reason: 'forbidden' },
  );
  assert.equal(fs.existsSync(path.join(path.dirname(outside), 'created.md')), false);

  const mkdirTraversal = `${workspace}${path.sep}link${path.sep}..${path.sep}evil-dir`;
  await assert.rejects(
    () => ipcHandlers.get('dir:ensure')(trustedEvent(), mkdirTraversal),
    /not trusted/,
  );
  assert.equal(fs.existsSync(path.join(path.dirname(outside), 'evil-dir')), false);

  assert.equal(await ipcHandlers.get('file:delete')(trustedEvent(), traversal), false);
  assert.equal(trashed.length, 0);
  assert.equal(fs.existsSync(secret), true);
});

test('file:saveDialog grants single-file capability and sensitive roots are never trusted', async () => {
  resetState();
  const saveDir = freshDir('save-dialog');
  const savedPath = path.join(saveDir, 'saved.md');
  windowsState.focused = makeFakeWindow();
  saveDialogResult = { canceled: false, filePath: savedPath };
  const chosen = await ipcHandlers.get('file:saveDialog')(trustedEvent(), savedPath);
  assert.equal(chosen, savedPath);
  windowsState.focused = null;

  // 另存后的单文件可写
  assert.equal(await ipcHandlers.get('file:write')(trustedEvent(), savedPath, 'saved!'), true);
  assert.equal(fs.readFileSync(savedPath, 'utf8'), 'saved!');

  // 同目录兄弟文件不应因另存单文件而被放行
  const sibling = path.join(saveDir, 'sibling.md');
  fs.writeFileSync(sibling, 'sibling', 'utf8');
  windowsState.focused = makeFakeWindow();
  messageBoxResponse = 0;
  await assert.rejects(
    () => ipcHandlers.get('file:write')(trustedEvent(), sibling, 'overwrite'),
    /not trusted/,
  );
  assert.equal(fs.readFileSync(sibling, 'utf8'), 'sibling');
  assert.equal(await ipcHandlers.get('file:delete')(trustedEvent(), sibling), false);
  assert.equal(trashed.length, 0);
  assert.equal(fs.existsSync(sibling), true);

  // 敏感根目录即使经 openFolder 选中也不会进入 trustedRoots
  for (const sensitive of [homeDir, userDataDir, appPathDir, path.parse(process.cwd()).root]) {
    windowsState.focused = makeFakeWindow();
    openDialogResult = { canceled: false, filePaths: [sensitive] };
    await ipcHandlers.get('dialog:openFolder')(trustedEvent());
  }
  const trustFile = path.join(userDataDir, 'trusted-roots.json');
  const roots = fs.existsSync(trustFile) ? JSON.parse(fs.readFileSync(trustFile, 'utf8')) : [];
  for (const sensitive of [homeDir, userDataDir, appPathDir, path.parse(process.cwd()).root]) {
    assert.equal(roots.includes(fs.realpathSync(sensitive)), false);
  }

  // home 下的文件不会因 openFolder 被信任，也不弹信任框
  const before = messageBoxCalls.length;
  await assert.rejects(
    () => ipcHandlers.get('file:write')(trustedEvent(), path.join(homeDir, 'x.md'), 'x'),
    /not trusted/,
  );
  assert.equal(messageBoxCalls.length, before);
});

test('image IPC rejects symlinked assets directory before creating any directory', async (t) => {
  resetState();
  const outside = freshDir('image-symlink-outside');
  const dataUrl = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64')}`;

  // 情况 1：workspace/assets 是指向外部目录的符号链接
  const workspaceA = freshDir('image-symlink-ws-a');
  await trustFolder(workspaceA);
  try {
    fs.symlinkSync(outside, path.join(workspaceA, 'assets'), 'dir');
  } catch {
    t.skip('symlink not supported on this platform');
    return;
  }
  const sourceA = path.join(workspaceA, 'src.png');
  fs.writeFileSync(sourceA, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  const writeA = await ipcHandlers
    .get('image:writeBase64')(trustedEvent(), workspaceA, dataUrl, 'a.png');
  assert.equal(writeA.success, false);
  assert.equal(writeA.reason, 'forbidden');
  assert.equal(writeA.relativePath, '');
  const copyA = await ipcHandlers.get('image:copy')(trustedEvent(), sourceA, workspaceA);
  assert.equal(copyA.success, false);
  assert.equal(copyA.reason, 'forbidden');
  assert.equal(fs.existsSync(path.join(outside, 'images')), false);
  assert.equal(fs.existsSync(path.join(outside, 'images', 'thumb')), false);

  // 情况 2：workspace/assets/images 是指向外部目录的符号链接
  const workspaceB = freshDir('image-symlink-ws-b');
  await trustFolder(workspaceB);
  fs.mkdirSync(path.join(workspaceB, 'assets'), { recursive: true });
  fs.symlinkSync(outside, path.join(workspaceB, 'assets', 'images'), 'dir');
  const writeB = await ipcHandlers
    .get('image:writeBase64')(trustedEvent(), workspaceB, dataUrl, 'b.png');
  assert.equal(writeB.success, false);
  assert.equal(writeB.reason, 'forbidden');
  assert.equal(fs.existsSync(path.join(outside, 'images')), false);
  assert.equal(fs.existsSync(path.join(outside, 'images', 'thumb')), false);
});

// ===== 5. 大小写冲突与原子创建 =====

test('case-insensitive platform name collision helpers', () => {
  resetState();
  assert.equal(commands.isCaseInsensitivePlatform('win32'), true);
  assert.equal(commands.isCaseInsensitivePlatform('darwin'), true);
  assert.equal(commands.isCaseInsensitivePlatform('linux'), false);
  assert.equal(commands.isCaseInsensitivePlatform(undefined), true);
  assert.equal(commands.namesCollide('note.md', 'Note.md', 'win32'), true);
  assert.equal(commands.namesCollide('note.md', 'Note.md', 'darwin'), true);
  assert.equal(commands.namesCollide('note.md', 'Note.md', 'linux'), false);
  assert.equal(commands.namesCollide('note.md', 'Note.md', undefined), true);
  assert.equal(commands.namesCollide('note.md', 'note.md', 'linux'), true);
});

test('writeNamedFile rejects case-insensitive conflicts and uses atomic createFile', async () => {
  resetState();
  let createCalls = 0;
  await withWindow(
    {
      platform: 'win32',
      listDir: async () => [{ name: 'note.md', path: '/dir/note.md', isDirectory: false }],
      createFile: async () => {
        createCalls += 1;
        return { ok: true };
      },
    },
    async (api) => {
      assert.equal(await commands.writeNamedFile('/dir', 'Note.md'), null);
      assert.equal(createCalls, 0);

      api.platform = 'linux';
      assert.equal(await commands.writeNamedFile('/dir', 'Note.md'), '/dir/Note.md');
      assert.equal(createCalls, 1);

      api.createFile = async () => ({ ok: false, reason: 'exists' });
      assert.equal(await commands.writeNamedFile('/dir', 'fresh.md'), null);
    },
  );
});

// ===== 6. 保存竞态与全局 saveStatus =====

test('markClean keeps newer edits dirty and computes global saveStatus from all tabs', () => {
  resetState();
  useWorkspaceStore.setState({
    openTabs: [
      {
        path: '/a.md',
        name: 'a.md',
        content: 'new text',
        savedContent: 'old text',
        isDirty: true,
      },
      {
        path: '/b.md',
        name: 'b.md',
        content: 'b changed',
        savedContent: 'b saved',
        isDirty: true,
      },
    ],
    activeTabPath: '/a.md',
  });

  useWorkspaceStore.getState().markClean('/a.md', 'old text');
  assert.equal(useWorkspaceStore.getState().openTabs[0].isDirty, true);
  assert.equal(useEditorStore.getState().saveStatus, 'unsaved');

  useWorkspaceStore.getState().markClean('/a.md', 'new text');
  assert.equal(useWorkspaceStore.getState().openTabs[0].isDirty, false);
  assert.equal(useEditorStore.getState().saveStatus, 'unsaved');

  useWorkspaceStore.getState().markClean('/gone.md', 'x');
  assert.equal(useEditorStore.getState().saveStatus, 'unsaved');

  useWorkspaceStore.getState().markClean('/b.md');
  assert.equal(useWorkspaceStore.getState().openTabs[1].savedContent, 'b changed');
  assert.equal(useEditorStore.getState().saveStatus, 'saved');

  useWorkspaceStore.setState({
    openTabs: [
      {
        path: '/legacy.md',
        name: 'legacy.md',
        content: 'legacy',
        savedContent: '',
        isDirty: true,
      },
    ],
    activeTabPath: '/legacy.md',
  });
  useWorkspaceStore.getState().markClean('/legacy.md');
  const legacyTab = useWorkspaceStore.getState().openTabs[0];
  assert.equal(legacyTab.savedContent, 'legacy');
  assert.equal(legacyTab.isDirty, false);
  assert.equal(useEditorStore.getState().saveStatus, 'saved');
});

test('updateTabPath preserves live edits and computes global saveStatus', () => {
  resetState();
  useWorkspaceStore.setState({
    openTabs: [
      {
        path: '/old.md',
        name: 'old.md',
        content: 'typed during save',
        savedContent: 'before',
        isDirty: true,
      },
      {
        path: '/other.md',
        name: 'other.md',
        content: 'other dirty',
        savedContent: 'other saved',
        isDirty: true,
      },
    ],
    activeTabPath: '/old.md',
  });

  useWorkspaceStore.getState().updateTabPath('/old.md', '/new.md', {
    contentWritten: true,
    content: 'written snapshot',
  });
  let tab = useWorkspaceStore.getState().openTabs[0];
  assert.equal(tab.path, '/new.md');
  assert.equal(tab.name, 'new.md');
  assert.equal(tab.content, 'typed during save');
  assert.equal(tab.savedContent, 'written snapshot');
  assert.equal(tab.isDirty, true);
  assert.equal(useEditorStore.getState().saveStatus, 'unsaved');

  useWorkspaceStore.setState({
    openTabs: [
      {
        path: '/old2.md',
        name: 'old2.md',
        content: 'same',
        savedContent: '',
        isDirty: true,
      },
      {
        path: '/other2.md',
        name: 'other2.md',
        content: 'dirty',
        savedContent: 'saved',
        isDirty: true,
      },
    ],
    activeTabPath: '/old2.md',
  });
  useWorkspaceStore.getState().updateTabPath('/old2.md', '/new2.md', {
    contentWritten: true,
    content: 'same',
  });
  tab = useWorkspaceStore.getState().openTabs[0];
  assert.equal(tab.isDirty, false);
  assert.equal(useEditorStore.getState().saveStatus, 'unsaved');

  useWorkspaceStore.setState({
    openTabs: [
      {
        path: '/only.md',
        name: 'only.md',
        content: 'same',
        savedContent: '',
        isDirty: true,
      },
    ],
    activeTabPath: '/only.md',
  });
  useWorkspaceStore.getState().updateTabPath('/only.md', '/only2.md', {
    contentWritten: true,
    content: 'same',
  });
  assert.equal(useEditorStore.getState().saveStatus, 'saved');
});

// ===== 7. 更新 store 与主进程未保存确认 =====

test('updateStore.installAndRestart keeps ready on canceled and reports real errors', async () => {
  resetState();
  let installCalls = 0;
  let nextResult = { success: false, reason: 'canceled' };
  await withWindow(
    {
      platform: 'linux',
      installAndRestart: async () => {
        installCalls += 1;
        return nextResult;
      },
    },
    async () => {
      useUpdateStore.setState({
        status: 'ready',
        filePath: '/tmp/fake-installer.exe',
        error: null,
        showPrompt: true,
      });

      await useUpdateStore.getState().installAndRestart();
      assert.equal(installCalls, 1);
      assert.equal(useUpdateStore.getState().status, 'ready');
      assert.equal(useUpdateStore.getState().error, null);

      nextResult = { success: false, reason: 'spawn boom' };
      await useUpdateStore.getState().installAndRestart();
      assert.equal(installCalls, 2);
      assert.equal(useUpdateStore.getState().status, 'error');
      assert.equal(useUpdateStore.getState().error, 'spawn boom');
    },
  );
});

test('download:start blocks non-repo and redirect escapes, streams allowed release to disk', async () => {
  resetState();
  windowsState.focused = makeFakeWindow();
  const download = ipcHandlers.get('download:start');

  const bad = await download(trustedEvent(), {
    url: 'https://github.com/other/repo/releases/download/v1/a.exe',
    filename: 'a.exe',
  });
  assert.deepEqual(bad, { success: false, reason: 'untrusted_download_url' });

  const httpBad = await download(trustedEvent(), {
    url: 'http://github.com/jauxgit/editor-app/releases/download/v1/a.exe',
    filename: 'a.exe',
  });
  assert.deepEqual(httpBad, { success: false, reason: 'untrusted_download_url' });

  netFetchImpl = async () => makeRedirectResponse('https://evil.example/payload.exe', 302);
  const redirectBad = await download(trustedEvent(), {
    url: RELEASE_URL('RedirectBad.exe'),
    filename: 'RedirectBad.exe',
  });
  assert.deepEqual(redirectBad, { success: false, reason: 'untrusted_redirect' });
  assert.equal(fs.existsSync(path.join(updatesDir, 'RedirectBad.exe')), false);

  const calls = [];
  let step = 0;
  netFetchImpl = async (url, init) => {
    calls.push({ url, init });
    step += 1;
    if (step === 1) {
      return makeRedirectResponse(
        'https://objects.githubusercontent.com/github-production-release-asset/1',
        302,
      );
    }
    return makeOkResponse('redirected-bytes', {
      url: 'https://objects.githubusercontent.com/github-production-release-asset/1',
    });
  };
  const ok = await download(trustedEvent(), {
    url: RELEASE_URL('RedirectOk.exe'),
    filename: 'RedirectOk.exe',
  });
  assert.equal(ok.success, true);
  assert.equal(ok.filePath, path.join(updatesDir, 'RedirectOk.exe'));
  assert.equal(fs.readFileSync(ok.filePath, 'utf8'), 'redirected-bytes');
  assert.equal(calls.length, 2);
  assert.equal(calls.every((c) => c.init?.redirect === 'manual'), true);
  assert.equal(calls[0].url.startsWith('https://github.com/jauxgit/editor-app/'), true);
  assert.equal(
    calls[1].url,
    'https://objects.githubusercontent.com/github-production-release-asset/1',
  );

  netFetchImpl = async () => makeOkResponse('x', { url: 'https://evil.example/x' });
  const crossOrigin = await download(trustedEvent(), {
    url: RELEASE_URL('CrossOrigin.exe'),
    filename: 'CrossOrigin.exe',
  });
  assert.deepEqual(crossOrigin, { success: false, reason: 'untrusted_redirect' });

  let hops = 0;
  netFetchImpl = async () => {
    hops += 1;
    return makeRedirectResponse(
      'https://release-assets.githubusercontent.com/github-production-release-asset/1',
      302,
    );
  };
  const tooMany = await download(trustedEvent(), {
    url: RELEASE_URL('TooMany.exe'),
    filename: 'TooMany.exe',
  });
  assert.deepEqual(tooMany, { success: false, reason: 'too_many_redirects' });
  assert.equal(hops, 6);

  netFetchImpl = async () => ({
    ok: true,
    status: 200,
    url: '',
    headers: { get: () => String(600 * 1024 * 1024) },
    body: { getReader: () => ({ read: async () => ({ done: true }), cancel: async () => {} }) },
  });
  const tooLarge = await download(trustedEvent(), {
    url: RELEASE_URL('TooLarge.exe'),
    filename: 'TooLarge.exe',
  });
  assert.deepEqual(tooLarge, { success: false, reason: 'file_too_large' });
});

test('concurrent same-name downloads isolate temporary .part files', async () => {
  resetState();
  windowsState.focused = makeFakeWindow();
  let call = 0;
  netFetchImpl = async () => {
    call += 1;
    const payload = call === 1 ? 'payload-one' : 'payload-two';
    return makeOkResponse(payload, { delayMs: 10 });
  };
  const download = ipcHandlers.get('download:start');
  const name = 'Concurrent.exe';
  const request = () =>
    download(trustedEvent(), { url: RELEASE_URL(name), filename: name });

  const [first, second] = await Promise.all([request(), request()]);
  assert.equal(first.success, true, `first failed: ${first.reason}`);
  assert.equal(second.success, true, `second failed: ${second.reason}`);
  const finalContent = fs.readFileSync(path.join(updatesDir, name), 'utf8');
  assert.ok(['payload-one', 'payload-two'].includes(finalContent));
  const leftovers = fs.readdirSync(updatesDir).filter((entry) => entry.endsWith('.part'));
  assert.deepEqual(leftovers, []);
});

test('update:installAndRestart requires main-process unsaved confirmation', async () => {
  resetState();
  windowsState.focused = makeFakeWindow();
  const installer = await downloadTrustedInstaller('Confirm.Setup.exe', 'installer-bytes');
  const install = ipcHandlers.get('update:installAndRestart');

  const outside = path.join(tmpRoot, 'outside.exe');
  fs.writeFileSync(outside, 'x');
  assert.deepEqual(await install(trustedEvent(), outside), {
    success: false,
    reason: 'untrusted_installer',
  });

  const forged = path.join(updatesDir, 'forged.exe');
  fs.writeFileSync(forged, 'x');
  assert.deepEqual(await install(trustedEvent(), forged), {
    success: false,
    reason: 'untrusted_installer',
  });

  const fakeWin = { __allowClose: false };
  windowsState.list = [fakeWin];
  windowsState.fromWebContents = makeConfirmWindow(false);
  let spawnCalled = false;
  spawnImpl = () => {
    spawnCalled = true;
    return new EventEmitter();
  };
  quitState.calls = 0;
  assert.deepEqual(await install(trustedEvent(), installer), {
    success: false,
    reason: 'canceled',
  });
  assert.equal(spawnCalled, false);
  assert.equal(quitState.calls, 0);
  assert.equal(fakeWin.__allowClose, false);

  windowsState.fromWebContents = makeConfirmWindow(true);
  spawnImpl = () => {
    const child = new EventEmitter();
    child.unref = () => {};
    queueMicrotask(() => child.emit('error', new Error('spawn boom')));
    return child;
  };
  assert.deepEqual(await install(trustedEvent(), installer), {
    success: false,
    reason: 'spawn boom',
  });
  assert.equal(quitState.calls, 0);
  assert.equal(fakeWin.__allowClose, false);

  let unrefCalled = false;
  spawnImpl = () => {
    const child = new EventEmitter();
    child.unref = () => {
      unrefCalled = true;
    };
    queueMicrotask(() => child.emit('spawn'));
    return child;
  };
  assert.deepEqual(await install(trustedEvent(), installer), { success: true });
  assert.equal(unrefCalled, true);
  assert.equal(fakeWin.__allowClose, true);
  await new Promise((resolve) => setTimeout(resolve, 450));
  assert.equal(quitState.calls, 1);
});
