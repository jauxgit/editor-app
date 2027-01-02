import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

registerHooks({
  resolve(specifier, context, nextResolve) {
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
});

const adapterMod = await import('../src/lib/editorAdapter.ts');
const pluginApiMod = await import('../src/lib/pluginApi.ts');
const registryMod = await import('../src/lib/pluginRegistry.ts');
const urlSafety = await import('../src/lib/urlSafety.ts');
const wysiwygMarkdown = await import('../src/lib/wysiwygMarkdown.ts');

const {
  registerActiveEditorAdapter,
  unregisterActiveEditorAdapter,
  computeInlineWrap,
  toggleLinePrefixText,
  mapOffsetAfterPrefixToggle,
} = adapterMod;
const { createPluginEditorAPI } = pluginApiMod;
const { PluginRegistry, matchPluginKeybinding, runPluginKeybindings } = registryMod;

const FORMAT_METHODS = [
  'setHeading',
  'toggleBold',
  'toggleItalic',
  'toggleStrike',
  'toggleInlineCode',
  'insertCodeBlock',
  'insertLink',
  'insertImage',
  'toggleBulletList',
  'toggleOrderedList',
  'toggleTaskList',
  'toggleBlockquote',
  'insertHorizontalRule',
];

function makeAdapter(kind, docPath, calls, options = {}) {
  const format = options.noFormat
    ? undefined
    : Object.fromEntries(
        FORMAT_METHODS.map((method) => [
          method,
          (...args) => {
            calls.push([method, ...args]);
            return true;
          },
        ]),
      );
  return {
    kind,
    docPath,
    getMarkdown: () => '# Document',
    focus: () => {
      calls.push(['focus']);
    },
    undo: () => {
      calls.push(['undo']);
      return true;
    },
    redo: () => {
      calls.push(['redo']);
      return true;
    },
    insertText: (text) => {
      calls.push(['insertText', text]);
    },
    getSelectedText: () => 'selected',
    deleteSelection: () => true,
    selectAll: () => {},
    format,
  };
}

function keyEvent({
  key,
  code = '',
  ctrl = false,
  meta = false,
  shift = false,
  alt = false,
}) {
  return {
    key,
    code,
    ctrlKey: ctrl,
    metaKey: meta,
    shiftKey: shift,
    altKey: alt,
  };
}

test('createPluginEditorAPI safely returns false/empty/null without an active editor', () => {
  const api = createPluginEditorAPI();
  assert.equal(api.getMode(), null);
  assert.equal(api.isMarkdown(), false);
  assert.equal(api.focus(), false);
  assert.equal(api.getContent(), '');
  assert.equal(api.getSelectedText(), '');
  assert.equal(api.insertText('x'), false);
  assert.equal(api.setHeading(2), false);
  for (const method of [
    'toggleBold',
    'toggleItalic',
    'toggleStrike',
    'toggleInlineCode',
    'insertCodeBlock',
    'insertLink',
    'insertImage',
    'toggleBulletList',
    'toggleOrderedList',
    'toggleTaskList',
    'toggleBlockquote',
    'insertHorizontalRule',
    'undo',
    'redo',
  ]) {
    assert.equal(api[method](), false, `${method} should be false without adapter`);
  }
});

test('createPluginEditorAPI forwards every command to CM6 (source) adapters', () => {
  const calls = [];
  const adapter = makeAdapter('cm6', '/workspace/notes.md', calls);
  registerActiveEditorAdapter(adapter);
  try {
    const api = createPluginEditorAPI();
    assert.equal(api.getMode(), 'source');
    assert.equal(api.isMarkdown(), true);
    assert.equal(api.getContent(), '# Document');
    assert.equal(api.getSelectedText(), 'selected');
    assert.equal(api.focus(), true);
    assert.equal(api.insertText('hello'), true);
    assert.equal(api.setHeading(3), true);
    assert.equal(api.toggleBold(), true);
    assert.equal(api.toggleItalic(), true);
    assert.equal(api.toggleStrike(), true);
    assert.equal(api.toggleInlineCode(), true);
    assert.equal(api.insertCodeBlock('ts'), true);
    assert.equal(api.insertLink('https://example.com', 'site'), true);
    assert.equal(api.insertImage('images/a.png', 'alt'), true);
    assert.equal(api.toggleBulletList(), true);
    assert.equal(api.toggleOrderedList(), true);
    assert.equal(api.toggleTaskList(), true);
    assert.equal(api.toggleBlockquote(), true);
    assert.equal(api.insertHorizontalRule(), true);
    assert.equal(api.undo(), true);
    assert.equal(api.redo(), true);

    assert.deepEqual(
      calls,
      [
        ['focus'],
        ['insertText', 'hello'],
        ['setHeading', 3],
        ['toggleBold'],
        ['toggleItalic'],
        ['toggleStrike'],
        ['toggleInlineCode'],
        ['insertCodeBlock', 'ts'],
        ['insertLink', 'https://example.com', 'site'],
        ['insertImage', 'images/a.png', 'alt'],
        ['toggleBulletList'],
        ['toggleOrderedList'],
        ['toggleTaskList'],
        ['toggleBlockquote'],
        ['insertHorizontalRule'],
        ['undo'],
        ['redo'],
      ],
    );
  } finally {
    unregisterActiveEditorAdapter(adapter);
  }
});

test('createPluginEditorAPI reports WYSIWYG mode and follows the most recent adapter', () => {
  const calls = [];
  const cm6 = makeAdapter('cm6', '/workspace/main.ts', calls);
  const rich = makeAdapter('wysiwyg', 'untitled-1', calls);
  registerActiveEditorAdapter(cm6);
  const sourceApi = createPluginEditorAPI();
  assert.equal(sourceApi.isMarkdown(), false);
  registerActiveEditorAdapter(rich);
  try {
    const api = createPluginEditorAPI();
    assert.equal(api.getMode(), 'wysiwyg');
    assert.equal(api.isMarkdown(), true);
    assert.equal(api.toggleBold(), true);
    assert.deepEqual(calls, [['toggleBold']]);
  } finally {
    unregisterActiveEditorAdapter(rich);
  }
  const fallbackApi = createPluginEditorAPI();
  assert.equal(fallbackApi.getMode(), 'source');
  assert.equal(fallbackApi.isMarkdown(), false);
  unregisterActiveEditorAdapter(cm6);
});

test('createPluginEditorAPI returns false for format commands when adapter has no format', () => {
  const adapter = makeAdapter('cm6', '/workspace/notes.md', [], { noFormat: true });
  registerActiveEditorAdapter(adapter);
  try {
    const api = createPluginEditorAPI();
    assert.equal(api.toggleBold(), false);
    assert.equal(api.setHeading(1), false);
    assert.equal(api.insertLink('https://example.com'), false);
  } finally {
    unregisterActiveEditorAdapter(adapter);
  }
});

test('URL safety blocks dangerous link protocols and unsafe image sources', () => {
  assert.equal(urlSafety.isSafeLinkHref('https://example.com'), true);
  assert.equal(urlSafety.isSafeLinkHref('http://example.com/a?b=1'), true);
  assert.equal(urlSafety.isSafeLinkHref('mailto:a@b.c'), true);
  assert.equal(urlSafety.isSafeLinkHref('tel:+123'), true);
  assert.equal(urlSafety.isSafeLinkHref('/docs/a'), true);
  assert.equal(urlSafety.isSafeLinkHref('#anchor'), true);
  for (const bad of [
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'java\nscript:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
    '',
  ]) {
    assert.equal(urlSafety.isSafeLinkHref(bad), false, `link should block ${JSON.stringify(bad)}`);
  }

  assert.equal(urlSafety.isSafeImageSrc('https://example.com/a.png'), true);
  assert.equal(urlSafety.isSafeImageSrc('data:image/png;base64,AAAA'), true);
  assert.equal(urlSafety.isSafeImageSrc('blob:https://example.com/id'), true);
  assert.equal(urlSafety.isSafeImageSrc('markedit://local-asset/?path=a.png'), true);
  assert.equal(urlSafety.isSafeImageSrc('images/a.png'), true);
  for (const bad of [
    'javascript:alert(1)',
    'vbscript:msgbox(1)',
    '//evil.example/a.png',
    '#anchor',
    '',
  ]) {
    assert.equal(urlSafety.isSafeImageSrc(bad), false, `image should block ${JSON.stringify(bad)}`);
  }

  assert.equal(wysiwygMarkdown.isSafeLinkHref, urlSafety.isSafeLinkHref);
  assert.equal(wysiwygMarkdown.isSafeImageSrc, urlSafety.isSafeImageSrc);
});

test('PluginRegistry exposes keybindings only for active plugins', async () => {
  const registry = new PluginRegistry();
  const binding = { key: 'Mod-b', run: () => true };
  registry.register({
    id: 'kb-test',
    name: 'KB Test',
    version: '1.0.0',
    keybindings: [binding],
  });
  assert.deepEqual(registry.getKeybindings(), [binding]);
  await registry.deactivate('kb-test');
  assert.deepEqual(registry.getKeybindings(), []);
  await registry.activate('kb-test');
  assert.deepEqual(registry.getKeybindings(), [binding]);
  registry.unregister('kb-test');
  assert.deepEqual(registry.getKeybindings(), []);

  await registry.registerExternal(
    {
      id: 'kb-ext',
      name: 'KB Ext',
      version: '1.0.0',
      keybindings: [binding],
    },
    true,
  );
  assert.deepEqual(registry.getKeybindings(), []);
  await registry.activate('kb-ext');
  assert.deepEqual(registry.getKeybindings(), [binding]);
  await registry.deactivate('kb-ext');
  assert.deepEqual(registry.getKeybindings(), []);
});

test('matchPluginKeybinding handles Mod, platform differences and shifted symbol keys', () => {
  // Mod-b：Windows/Linux 为 Ctrl，macOS 为 Cmd
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: 'b', code: 'KeyB', ctrl: true }), 'Mod-b', false),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: 'b', code: 'KeyB', meta: true }), 'Mod-b', true),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: 'b', code: 'KeyB', meta: true }), 'Mod-b', false),
    false,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: 'b', code: 'KeyB', ctrl: true }), 'Mod-b', true),
    false,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: 'B', code: 'KeyB', ctrl: true, shift: true }), 'Mod-b', false),
    false,
  );

  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '1', code: 'Digit1', ctrl: true }), 'Mod-1', false),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '1', code: 'Digit1', meta: true }), 'Mod-1', true),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '`', code: 'Backquote', ctrl: true }), 'Mod-`', false),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: 'C', code: 'KeyC', ctrl: true, shift: true }), 'Mod-Shift-c', false),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: 'c', code: 'KeyC', ctrl: true }), 'Mod-Shift-c', false),
    false,
  );

  // Mod-Shift--：Shift+Minus 的 event.key 为 '_'，需按物理键匹配
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '_', code: 'Minus', ctrl: true, shift: true }), 'Mod-Shift--', false),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '_', code: 'Minus', meta: true, shift: true }), 'Mod-Shift--', true),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '_', code: 'Minus', ctrl: true }), 'Mod-Shift--', false),
    false,
  );

  // Mod->：Shift+Period 产生 '>'，Shift 已隐含在符号中
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '>', code: 'Period', ctrl: true, shift: true }), 'Mod->', false),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '>', code: 'Period', meta: true, shift: true }), 'Mod->', true),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '>', code: 'Period', ctrl: true }), 'Mod->', false),
    true,
  );
  assert.equal(
    matchPluginKeybinding(keyEvent({ key: '>', code: 'Period', ctrl: true, alt: true }), 'Mod->', false),
    false,
  );

  assert.equal(
    matchPluginKeybinding(keyEvent({ key: 'b', code: 'KeyB', ctrl: true, alt: true }), 'Mod-Alt-b', false),
    true,
  );
});

test('runPluginKeybindings honors void consumption, false fallback and IME composition', () => {
  const calls = [];
  const bindings = [
    {
      key: 'Mod-1',
      run: () => {
        calls.push('first');
        return false;
      },
    },
    {
      key: 'Mod-1',
      run: () => {
        calls.push('second');
        return undefined;
      },
    },
    {
      key: 'Mod-1',
      run: () => {
        calls.push('third');
        return true;
      },
    },
  ];
  const event = keyEvent({ key: '1', code: 'Digit1', ctrl: true });

  // 首个绑定返回 false：继续尝试后续同键绑定；void 视为已消费并停止
  assert.equal(runPluginKeybindings(event, bindings, false), true);
  assert.deepEqual(calls, ['first', 'second']);

  calls.length = 0;
  const allFalse = [
    { key: 'Mod-1', run: () => { calls.push('a'); return false; } },
    { key: 'Mod-1', run: () => { calls.push('b'); return false; } },
  ];
  assert.equal(runPluginKeybindings(event, allFalse, false), false);
  assert.deepEqual(calls, ['a', 'b']);

  calls.length = 0;
  assert.equal(
    runPluginKeybindings({ ...event, isComposing: true }, bindings, false),
    false,
  );
  assert.deepEqual(calls, []);
  assert.equal(
    runPluginKeybindings({ ...event, keyCode: 229 }, bindings, false),
    false,
  );
  assert.deepEqual(calls, []);
});

test('source inline wrapping keeps bold when toggling italic and unwraps exact italic', () => {
  const apply = (text, from, to, before, after) => {
    const result = computeInlineWrap(text, from, to, before, after);
    return text.slice(0, result.replaceFrom) + result.insert + text.slice(result.replaceTo);
  };

  // **bold** 内选 bold 切斜体：偶数星号不剥离，外层再加一层变成 ***bold***
  assert.equal(apply('**bold**', 2, 6, '*', '*'), '***bold***');
  // *bold* 切斜体：两侧奇数星号，剥离一层
  assert.equal(apply('*bold*', 1, 5, '*', '*'), 'bold');
  // ***bold*** 切斜体：保留粗体
  assert.equal(apply('***bold***', 3, 7, '*', '*'), '**bold**');
  // 粗体切换语义保持不变
  assert.equal(apply('**bold**', 2, 6, '**', '**'), 'bold');
  assert.equal(apply('***bold***', 3, 7, '**', '**'), '*bold*');
  // 无标记时正常包裹
  assert.equal(apply('bold', 0, 4, '*', '*'), '*bold*');
  // 无选区时插入标记并把光标置于中间
  const empty = computeInlineWrap('hello', 5, 5, '**', '**');
  assert.equal(empty.insert, '****');
  assert.equal(empty.selectionAnchor, 7);
  assert.equal(empty.selectionHead, 7);
});

test('source list toggling preserves collapsed cursor offset inside the line', () => {
  // 加前缀：光标在 hello 行首 -> 前缀之后
  const added = toggleLinePrefixText('hello', '- ', /^- /);
  assert.equal(added.text, '- hello');
  assert.equal(mapOffsetAfterPrefixToggle(0, added.removedLength, added.insertedLength), 2);
  // 加前缀：光标在 he|llo（偏移 2）-> - he|llo（偏移 4）
  assert.equal(mapOffsetAfterPrefixToggle(2, added.removedLength, added.insertedLength), 4);
  // 去前缀：- he|llo（偏移 4）-> he|llo（偏移 2）
  const removed = toggleLinePrefixText('- hello', '- ', /^- /);
  assert.equal(removed.text, 'hello');
  assert.equal(mapOffsetAfterPrefixToggle(4, removed.removedLength, removed.insertedLength), 2);
  // 去前缀：光标落在前缀内部时归零到正文起点
  assert.equal(mapOffsetAfterPrefixToggle(1, removed.removedLength, removed.insertedLength), 0);
  // 有序列表与任务列表前缀
  assert.equal(toggleLinePrefixText('item', '1. ', /^\d+\.\s/).text, '1. item');
  assert.equal(toggleLinePrefixText('2. item', '1. ', /^\d+\.\s/).text, 'item');
  assert.equal(toggleLinePrefixText('task', '- [ ] ', /^- \[[ xX]\] /).text, '- [ ] task');
  assert.equal(toggleLinePrefixText('- [x] task', '- [ ] ', /^- \[[ xX]\] /).text, 'task');
});

function readPluginSource(dir) {
  const base = path.join(repoRoot, dir);
  return {
    manifest: JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8')),
    code: fs.readFileSync(path.join(base, 'index.js'), 'utf8'),
  };
}

function assertPluginCopiesMatch(pluginId) {
  for (const file of ['manifest.json', 'index.js']) {
    const example = fs.readFileSync(
      path.join(repoRoot, 'examples', 'plugins', pluginId, file),
      'utf8',
    );
    const packaged = fs.readFileSync(
      path.join(repoRoot, 'plugins', pluginId, file),
      'utf8',
    );
    assert.equal(example, packaged, `${pluginId}/${file} must match in both directories`);
  }
}

const MD_SYNTAX_MENU_METHODS = {
  'md-syntax.h1': ['setHeading', 1],
  'md-syntax.h2': ['setHeading', 2],
  'md-syntax.h3': ['setHeading', 3],
  'md-syntax.h4': ['setHeading', 4],
  'md-syntax.h5': ['setHeading', 5],
  'md-syntax.h6': ['setHeading', 6],
  'md-syntax.bold': ['toggleBold'],
  'md-syntax.italic': ['toggleItalic'],
  'md-syntax.code': ['toggleInlineCode'],
  'md-syntax.code-block': ['insertCodeBlock'],
  'md-syntax.link': ['insertLink'],
  'md-syntax.image': ['insertImage'],
  'md-syntax.ul': ['toggleBulletList'],
  'md-syntax.ol': ['toggleOrderedList'],
  'md-syntax.quote': ['toggleBlockquote'],
  'md-syntax.hr': ['insertHorizontalRule'],
};

const MD_SYNTAX_KEY_METHODS = {
  'Mod-b': ['toggleBold'],
  'Mod-i': ['toggleItalic'],
  'Mod-`': ['toggleInlineCode'],
  'Mod-1': ['setHeading', 1],
  'Mod-2': ['setHeading', 2],
  'Mod-3': ['setHeading', 3],
  'Mod-4': ['setHeading', 4],
  'Mod-5': ['setHeading', 5],
  'Mod-6': ['setHeading', 6],
  'Mod-Shift-c': ['insertCodeBlock'],
  'Mod-Shift-l': ['insertLink'],
  'Mod-Shift-i': ['insertImage'],
  'Mod-Shift--': ['toggleBulletList'],
  'Mod-Shift-1': ['toggleOrderedList'],
  'Mod->': ['toggleBlockquote'],
  'Mod-Shift-x': ['insertHorizontalRule'],
};

function assertForwardedCall(calls, expected, message) {
  assert.equal(calls.length, 1, message);
  assert.equal(calls[0][0], expected[0], message);
  if (expected.length > 1) {
    assert.deepEqual(calls[0].slice(1, expected.length), expected.slice(1), message);
  }
}

test('md-syntax v2 plugins stay in sync and drive both modes through the unified API', async () => {
  assertPluginCopiesMatch('md-syntax');
  const exampleSource = readPluginSource('examples/plugins/md-syntax');
  const packagedSource = readPluginSource('plugins/md-syntax');
  for (const source of [exampleSource, packagedSource]) {
    assert.equal(source.manifest.version, '2.0.0');
    assert.match(source.manifest.description, /所见即所得|源码|双模式/);
    assert.equal(source.code.includes('getActiveEditorView'), false);
    assert.equal(source.code.includes('keymapOf'), false);
    assert.equal(source.code.includes('view.dispatch'), false);
  }

  const previousWindow = globalThis.window;
  for (const pluginPath of [
    'examples/plugins/md-syntax/index.js',
    'plugins/md-syntax/index.js',
  ]) {
    const mod = await import(pathToFileURL(path.join(repoRoot, pluginPath)).href);
    const plugin = mod.default;
    assert.equal(plugin.version, '2.0.0');

    const menuItems = plugin.contextMenuItems.filter((item) => !item.divider);
    const dividers = plugin.contextMenuItems.filter((item) => item.divider);
    assert.equal(menuItems.length, 16);
    assert.equal(dividers.length, 3);
    assert.equal(plugin.keybindings.length, 16);

    for (const [kind, docPath] of [
      ['cm6', '/workspace/demo.md'],
      ['wysiwyg', '/workspace/demo.md'],
    ]) {
      const calls = [];
      const adapter = makeAdapter(kind, docPath, calls);
      registerActiveEditorAdapter(adapter);
      globalThis.window = {
        markeditAPI: { editor: createPluginEditorAPI() },
      };
      try {
        for (const item of menuItems) {
          const expected = MD_SYNTAX_MENU_METHODS[item.id];
          assert.ok(expected, `unexpected menu item ${item.id}`);
          calls.length = 0;
          item.action();
          assertForwardedCall(calls, expected, `${pluginPath} ${kind} menu ${item.id}`);
          assert.match(item.shortcut, /^Mod\+/, `${item.id} shortcut should use Mod+`);
        }

        for (const binding of plugin.keybindings) {
          const expected = MD_SYNTAX_KEY_METHODS[binding.key];
          assert.ok(expected, `unexpected keybinding ${binding.key}`);
          calls.length = 0;
          assert.equal(binding.run(), true, `${pluginPath} ${kind} key ${binding.key}`);
          assertForwardedCall(calls, expected, `${pluginPath} ${kind} key ${binding.key}`);
        }
      } finally {
        unregisterActiveEditorAdapter(adapter);
      }
    }
  }
  if (previousWindow === undefined) delete globalThis.window;
  else globalThis.window = previousWindow;
});

test('hello-world v1.1 inserts time text through the unified API in both modes', async () => {
  assertPluginCopiesMatch('hello-world');
  const source = readPluginSource('examples/plugins/hello-world');
  assert.equal(source.manifest.version, '1.1.0');
  assert.equal(source.code.includes('getActiveEditorView'), false);
  assert.equal(source.code.includes('view.dispatch'), false);

  const previousWindow = globalThis.window;
  for (const pluginPath of [
    'examples/plugins/hello-world/index.js',
    'plugins/hello-world/index.js',
  ]) {
    const mod = await import(pathToFileURL(path.join(repoRoot, pluginPath)).href);
    const plugin = mod.default;
    assert.equal(plugin.version, '1.1.0');
    const timeCommand = plugin.commands.find((cmd) => cmd.id === 'hello-world.time');
    assert.ok(timeCommand);

    for (const [kind, docPath] of [
      ['cm6', '/workspace/demo.md'],
      ['wysiwyg', '/workspace/demo.md'],
    ]) {
      const calls = [];
      const adapter = makeAdapter(kind, docPath, calls);
      registerActiveEditorAdapter(adapter);
      globalThis.window = {
        markeditAPI: { editor: createPluginEditorAPI() },
      };
      try {
        timeCommand.action();
        assert.equal(calls.length, 1);
        assert.equal(calls[0][0], 'insertText');
        assert.equal(typeof calls[0][1], 'string');
        assert.match(calls[0][1], /^<!--.+-->$/);
      } finally {
        unregisterActiveEditorAdapter(adapter);
      }
    }
  }
  if (previousWindow === undefined) delete globalThis.window;
  else globalThis.window = previousWindow;
});
