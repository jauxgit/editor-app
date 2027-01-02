import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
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
});

const { parseReleaseNotes, fetchLatestRelease, GITHUB_RELEASES } = await import(
  '../src/lib/update.ts'
);
const { useUpdateStore } = await import('../src/stores/updateStore.ts');

const RELEASE_PAYLOAD = {
  tag_name: 'v1.13.0',
  name: 'v1.13.0 更新详情弹窗',
  body: [
    "## What's Changed",
    '* Add update notes modal by @alice in https://github.com/jauxgit/editor-app/pull/101',
    '',
    '**Full Changelog**: https://github.com/jauxgit/editor-app/compare/v1.12.1...v1.13.0',
  ].join('\n'),
  published_at: '2027-01-02T10:00:00Z',
  html_url: 'https://github.com/jauxgit/editor-app/releases/tag/v1.13.0',
  assets: [
    {
      name: 'MarkEdit.Setup.1.13.0.exe',
      browser_download_url:
        'https://github.com/jauxgit/editor-app/releases/download/v1.13.0/MarkEdit.Setup.1.13.0.exe',
    },
  ],
};

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

async function withFetch(impl, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    return await fn();
  } finally {
    if (original === undefined) delete globalThis.fetch;
    else globalThis.fetch = original;
  }
}

async function withElectronApi(electronAPI, fn) {
  const original = globalThis.window;
  globalThis.window = { electronAPI };
  try {
    return await fn(electronAPI);
  } finally {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  }
}

// ===== 1. Release Notes 安全解析器 =====

test('parseReleaseNotes returns [] for empty content', () => {
  assert.deepEqual(parseReleaseNotes(''), []);
  assert.deepEqual(parseReleaseNotes('   \n\t\n'), []);
});

test('parseReleaseNotes parses headings, paragraphs and inline formatting', () => {
  const blocks = parseReleaseNotes(
    [
      '# Title',
      '',
      "## What's Changed",
      '### Fixes',
      '',
      'This is **bold** and `code` plus [docs](https://example.com/docs).',
    ].join('\n'),
  );

  assert.deepEqual(blocks[0], {
    type: 'heading',
    level: 1,
    inlines: [{ type: 'text', text: 'Title' }],
  });
  assert.equal(blocks[1].type, 'heading');
  assert.equal(blocks[1].level, 2);
  assert.equal(blocks[2].type, 'heading');
  assert.equal(blocks[2].level, 3);
  assert.deepEqual(blocks[3], {
    type: 'paragraph',
    inlines: [
      { type: 'text', text: 'This is ' },
      { type: 'strong', text: 'bold' },
      { type: 'text', text: ' and ' },
      { type: 'code', text: 'code' },
      { type: 'text', text: ' plus ' },
      { type: 'link', text: 'docs', href: 'https://example.com/docs' },
      { type: 'text', text: '.' },
    ],
  });
});

test('parseReleaseNotes parses GitHub generate-notes lists and multiline items', () => {
  const blocks = parseReleaseNotes(
    [
      "## What's Changed",
      '* Add update notes by @alice in https://github.com/jauxgit/editor-app/pull/101',
      '- Fix a tricky `bug` in https://github.com/jauxgit/editor-app/pull/102.',
      '',
      '1. First step',
      '2. Second step continues',
      '   on a new line',
      '',
      '**Full Changelog**: https://github.com/jauxgit/editor-app/compare/v1.12.1...v1.13.0',
    ].join('\n'),
  );

  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'list');
  assert.equal(blocks[1].ordered, false);
  assert.equal(blocks[1].items.length, 2);
  assert.deepEqual(blocks[1].items[0], [
    { type: 'text', text: 'Add update notes by @alice in ' },
    {
      type: 'link',
      text: '#101',
      href: 'https://github.com/jauxgit/editor-app/pull/101',
    },
  ]);
  assert.deepEqual(blocks[1].items[1], [
    { type: 'text', text: 'Fix a tricky ' },
    { type: 'code', text: 'bug' },
    { type: 'text', text: ' in ' },
    {
      type: 'link',
      text: '#102',
      href: 'https://github.com/jauxgit/editor-app/pull/102',
    },
    { type: 'text', text: '.' },
  ]);

  assert.equal(blocks[2].type, 'list');
  assert.equal(blocks[2].ordered, true);
  assert.equal(blocks[2].items.length, 2);
  assert.deepEqual(blocks[2].items[0], [{ type: 'text', text: 'First step' }]);
  assert.deepEqual(blocks[2].items[1], [
    { type: 'text', text: 'Second step continues on a new line' },
  ]);

  assert.equal(blocks[3].type, 'paragraph');
  assert.deepEqual(blocks[3].inlines, [
    { type: 'strong', text: 'Full Changelog' },
    { type: 'text', text: ': ' },
    {
      type: 'link',
      text: 'https://github.com/jauxgit/editor-app/compare/v1.12.1...v1.13.0',
      href: 'https://github.com/jauxgit/editor-app/compare/v1.12.1...v1.13.0',
    },
  ]);
});

test('parseReleaseNotes blocks dangerous link protocols and keeps safe links only', () => {
  const blocks = parseReleaseNotes(
    [
      '[click](javascript:alert(1)) [vb](vbscript:msgbox) [mail](mailto:a@b.c)',
      '',
      'See https://example.com/path.',
      '',
      'Also [safe](https://example.com/x)',
    ].join('\n'),
  );

  const first = blocks[0];
  assert.equal(first.type, 'paragraph');
  assert.equal(
    first.inlines.every((segment) => segment.type === 'text'),
    true,
  );
  assert.equal(
    first.inlines.map((segment) => segment.text).join(''),
    'click vb mail',
  );

  assert.deepEqual(blocks[1], {
    type: 'paragraph',
    inlines: [
      { type: 'text', text: 'See ' },
      {
        type: 'link',
        text: 'https://example.com/path',
        href: 'https://example.com/path',
      },
      { type: 'text', text: '.' },
    ],
  });

  assert.deepEqual(blocks[2], {
    type: 'paragraph',
    inlines: [
      { type: 'text', text: 'Also ' },
      { type: 'link', text: 'safe', href: 'https://example.com/x' },
    ],
  });

  const serialized = JSON.stringify(blocks);
  assert.equal(serialized.includes('javascript:'), false);
  assert.equal(serialized.includes('vbscript:'), false);
  assert.equal(serialized.includes('mailto:'), false);

  // 原始 HTML 仅作为纯文本片段输出，由声明式渲染自动转义
  assert.deepEqual(parseReleaseNotes('<img src=x onerror=alert(1)>'), [
    {
      type: 'paragraph',
      inlines: [{ type: 'text', text: '<img src=x onerror=alert(1)>' }],
    },
  ]);
});

test('parseReleaseNotes trims bare URLs around CJK punctuation and keeps bracket balance', () => {
  const blocks = parseReleaseNotes(
    [
      '链接：https://github.com/jauxgit/editor-app/pull/54，然后继续。',
      '',
      '（https://example.com/a）',
      '',
      '详见 https://example.com/b。',
      '',
      '（https://en.wikipedia.org/wiki/Foo_(bar)）',
      '',
      '前缀文字https://example.com/c 后继续',
      '',
      'nohttps://example.com/d',
    ].join('\n'),
  );

  assert.deepEqual(blocks[0], {
    type: 'paragraph',
    inlines: [
      { type: 'text', text: '链接：' },
      {
        type: 'link',
        text: '#54',
        href: 'https://github.com/jauxgit/editor-app/pull/54',
      },
      { type: 'text', text: '，然后继续。' },
    ],
  });

  assert.deepEqual(blocks[1], {
    type: 'paragraph',
    inlines: [
      { type: 'text', text: '（' },
      { type: 'link', text: 'https://example.com/a', href: 'https://example.com/a' },
      { type: 'text', text: '）' },
    ],
  });

  assert.deepEqual(blocks[2], {
    type: 'paragraph',
    inlines: [
      { type: 'text', text: '详见 ' },
      { type: 'link', text: 'https://example.com/b', href: 'https://example.com/b' },
      { type: 'text', text: '。' },
    ],
  });

  assert.deepEqual(blocks[3], {
    type: 'paragraph',
    inlines: [
      { type: 'text', text: '（' },
      {
        type: 'link',
        text: 'https://en.wikipedia.org/wiki/Foo_(bar)',
        href: 'https://en.wikipedia.org/wiki/Foo_(bar)',
      },
      { type: 'text', text: '）' },
    ],
  });

  // 任意非 ASCII 字符可作为 URL 前边界；ASCII 字母紧贴则不成链接
  assert.deepEqual(blocks[4], {
    type: 'paragraph',
    inlines: [
      { type: 'text', text: '前缀文字' },
      { type: 'link', text: 'https://example.com/c', href: 'https://example.com/c' },
      { type: 'text', text: ' 后继续' },
    ],
  });
  assert.deepEqual(blocks[5], {
    type: 'paragraph',
    inlines: [{ type: 'text', text: 'nohttps://example.com/d' }],
  });
});

test('parseReleaseNotes parses fenced code blocks and dividers', () => {
  const blocks = parseReleaseNotes(
    [
      'Intro',
      '---',
      '```json',
      '{"ok":true}',
      '```',
      '````',
      'plain code',
      '````',
      '```',
      'unclosed fence',
    ].join('\n'),
  );

  assert.deepEqual(blocks, [
    { type: 'paragraph', inlines: [{ type: 'text', text: 'Intro' }] },
    { type: 'divider' },
    { type: 'code', language: 'json', text: '{"ok":true}' },
    { type: 'code', language: '', text: 'plain code' },
    { type: 'code', language: '', text: 'unclosed fence' },
  ]);
});

// ===== 2. fetchLatestRelease 元数据提取与 URL 回退 =====

test('fetchLatestRelease extracts release details and validates release URL', async () => {
  await withFetch(
    async () => jsonResponse(RELEASE_PAYLOAD),
    async () => {
      const release = await fetchLatestRelease();
      assert.equal(release.version, '1.13.0');
      assert.equal(release.hasUpdate, true);
      assert.equal(release.releaseName, 'v1.13.0 更新详情弹窗');
      assert.equal(release.releaseNotes, RELEASE_PAYLOAD.body);
      assert.equal(release.publishedAt, '2027-01-02T10:00:00Z');
      assert.equal(
        release.releaseUrl,
        'https://github.com/jauxgit/editor-app/releases/tag/v1.13.0',
      );
      assert.deepEqual(release.assets, [
        {
          version: '1.13.0',
          name: 'MarkEdit.Setup.1.13.0.exe',
          url: 'https://github.com/jauxgit/editor-app/releases/download/v1.13.0/MarkEdit.Setup.1.13.0.exe',
        },
      ]);
    },
  );
});

test('fetchLatestRelease falls back on missing or unsafe release URL and tolerates missing fields', async () => {
  const cases = [
    { html_url: 'javascript:alert(1)' },
    { html_url: 'vbscript:msgbox' },
    { html_url: 'http://github.com/jauxgit/editor-app/releases/tag/v1.13.0' },
    { html_url: 'not a url' },
    { html_url: '//evil.example/release' },
    { html_url: null },
    {},
  ];

  for (const extra of cases) {
    await withFetch(
      async () =>
        jsonResponse({
          tag_name: 'v1.13.0',
          name: null,
          body: null,
          published_at: null,
          assets: [],
          ...extra,
        }),
      async () => {
        const release = await fetchLatestRelease();
        assert.equal(release.releaseUrl, GITHUB_RELEASES);
        assert.equal(release.releaseName, '');
        assert.equal(release.releaseNotes, '');
        assert.equal(release.publishedAt, null);
      },
    );
  }

  await withFetch(
    async () => jsonResponse({}, 500),
    async () => {
      await assert.rejects(() => fetchLatestRelease(), /HTTP 500/);
    },
  );
});

// ===== 3. updateStore 状态机流转 =====

test('updateStore auto-opens notes modal on first detection and respects dismissal rules', async () => {
  useUpdateStore.getState().reset();
  let payload = RELEASE_PAYLOAD;
  try {
    await withFetch(
      async () => jsonResponse(payload),
      async () => {
        await useUpdateStore.getState().checkForUpdates({ silent: true });
        let state = useUpdateStore.getState();
        assert.equal(state.status, 'available');
        assert.equal(state.latestVersion, '1.13.0');
        assert.equal(state.releaseName, 'v1.13.0 更新详情弹窗');
        assert.equal(state.releaseNotes, RELEASE_PAYLOAD.body);
        assert.equal(state.publishedAt, '2027-01-02T10:00:00Z');
        assert.equal(
          state.releaseUrl,
          'https://github.com/jauxgit/editor-app/releases/tag/v1.13.0',
        );
        assert.equal(state.showNotesModal, true);
        assert.equal(state.showPrompt, false);
        assert.equal(state.dismissedModalVersion, null);

        // 关闭详情弹窗：记住版本并回到右下角提示
        state.closeNotesModal();
        state = useUpdateStore.getState();
        assert.equal(state.showNotesModal, false);
        assert.equal(state.dismissedModalVersion, '1.13.0');
        assert.equal(state.showPrompt, true);

        // 同版本静默复查：不重复强制弹窗
        await state.checkForUpdates({ silent: true });
        state = useUpdateStore.getState();
        assert.equal(state.status, 'available');
        assert.equal(state.showNotesModal, false);
        assert.equal(state.showPrompt, true);

        // 用户显式手动检查：即使曾关闭过也重新弹出详情
        await state.checkForUpdates({ silent: false });
        state = useUpdateStore.getState();
        assert.equal(state.showNotesModal, true);
        assert.equal(state.showPrompt, false);

        // 关闭后出现更新版本：仍会自动弹出详情
        payload = { ...RELEASE_PAYLOAD, tag_name: 'v1.14.0' };
        await state.checkForUpdates({ silent: true });
        state = useUpdateStore.getState();
        assert.equal(state.latestVersion, '1.14.0');
        assert.equal(state.showNotesModal, true);
        assert.equal(state.showPrompt, false);
        assert.equal(state.dismissedModalVersion, '1.13.0');
      },
    );
  } finally {
    useUpdateStore.getState().reset();
  }
});

test('updateStore startDownload closes notes modal, shows corner progress and allows reopening details', async () => {
  useUpdateStore.getState().reset();
  let resolveDownload;
  let progressCallback = null;
  let downloadArgs = null;

  const electronAPI = {
    platform: 'win32',
    startDownload: async (url, name) => {
      downloadArgs = { url, name };
      return new Promise((resolve) => {
        resolveDownload = resolve;
      });
    },
    onDownloadProgress: (callback) => {
      progressCallback = callback;
      return () => {};
    },
  };

  try {
    await withElectronApi(electronAPI, async () => {
      useUpdateStore.setState({
        status: 'available',
        latestVersion: '1.13.0',
        assets: [
          {
            version: '1.13.0',
            url: 'https://github.com/jauxgit/editor-app/releases/download/v1.13.0/MarkEdit.Setup.1.13.0.exe',
            name: 'MarkEdit.Setup.1.13.0.exe',
          },
        ],
        releaseName: 'v1.13.0 更新详情弹窗',
        releaseNotes: RELEASE_PAYLOAD.body,
        publishedAt: '2027-01-02T10:00:00Z',
        releaseUrl: 'https://github.com/jauxgit/editor-app/releases/tag/v1.13.0',
        showNotesModal: true,
        showPrompt: false,
        dismissedModalVersion: null,
        _listening: false,
      });

      const downloadPromise = useUpdateStore.getState().startDownload();
      let state = useUpdateStore.getState();
      assert.equal(downloadArgs?.name, 'MarkEdit.Setup.1.13.0.exe');
      assert.equal(state.status, 'downloading');
      assert.equal(state.showNotesModal, false);
      assert.equal(state.showPrompt, true);

      // 下载进行中可主动重开详情页，且不破坏右下角进度提示
      state.openNotesModal();
      state = useUpdateStore.getState();
      assert.equal(state.showNotesModal, true);
      assert.equal(state.showPrompt, true);

      progressCallback?.({ percent: 42 });
      state = useUpdateStore.getState();
      assert.equal(state.progress, 42);
      assert.equal(state.status, 'downloading');

      // 后台下载：关闭弹窗保留进度卡片
      state.closeNotesModal();
      state = useUpdateStore.getState();
      assert.equal(state.showNotesModal, false);
      assert.equal(state.showPrompt, true);

      // 下载完成：详情页可随时再次打开
      progressCallback?.({
        percent: 100,
        done: true,
        filePath: '/tmp/updates/MarkEdit.Setup.1.13.0.exe',
      });
      state = useUpdateStore.getState();
      assert.equal(state.status, 'ready');
      assert.equal(state.filePath, '/tmp/updates/MarkEdit.Setup.1.13.0.exe');
      assert.equal(state.showPrompt, true);
      assert.equal(state.showNotesModal, false);

      state.openNotesModal();
      assert.equal(useUpdateStore.getState().showNotesModal, true);
      state.closeNotesModal();
      assert.equal(useUpdateStore.getState().showPrompt, true);

      resolveDownload({ success: true, filePath: '/tmp/updates/MarkEdit.Setup.1.13.0.exe' });
      await downloadPromise;
      assert.equal(useUpdateStore.getState().status, 'ready');

      // 下载失败：自动回到右下角错误卡片，随后仍可打开详情页重试
      electronAPI.startDownload = async () => ({ success: false, reason: 'HTTP 404' });
      useUpdateStore.setState({
        status: 'available',
        showNotesModal: true,
        showPrompt: false,
        progress: 0,
      });
      await useUpdateStore.getState().startDownload();
      state = useUpdateStore.getState();
      assert.equal(state.status, 'error');
      assert.equal(state.error, 'HTTP 404');
      assert.equal(state.showNotesModal, false);
      assert.equal(state.showPrompt, true);

      state.openNotesModal();
      state = useUpdateStore.getState();
      assert.equal(state.showNotesModal, true);
      assert.equal(state.showPrompt, true);
    });
  } finally {
    useUpdateStore.getState().reset();
  }
});

test('updateStore openNotesModal guards and early download failures keep corner flow', async () => {
  useUpdateStore.getState().reset();
  try {
    // 无更新信息时不允许打开详情弹窗
    useUpdateStore.getState().openNotesModal();
    assert.equal(useUpdateStore.getState().showNotesModal, false);

    useUpdateStore.setState({ status: 'latest', latestVersion: '1.13.0' });
    useUpdateStore.getState().openNotesModal();
    assert.equal(useUpdateStore.getState().showNotesModal, false);

    useUpdateStore.setState({ status: 'checking', latestVersion: '1.13.0' });
    useUpdateStore.getState().openNotesModal();
    assert.equal(useUpdateStore.getState().showNotesModal, false);

    // 无匹配安装包时：关闭详情弹窗并展示右下角错误提示
    await withElectronApi(
      { platform: 'win32', startDownload: async () => ({ success: true }) },
      async () => {
        useUpdateStore.setState({
          status: 'available',
          latestVersion: '1.13.0',
          assets: [{ version: '1.13.0', url: 'u', name: 'latest.yml' }],
          showNotesModal: true,
          showPrompt: false,
          _listening: false,
        });
        await useUpdateStore.getState().startDownload();
        const state = useUpdateStore.getState();
        assert.equal(state.status, 'error');
        assert.equal(state.error, 'no_matching_asset');
        assert.equal(state.showNotesModal, false);
        assert.equal(state.showPrompt, true);
      },
    );

    // reset 清空所有新增字段
    useUpdateStore.setState({
      releaseName: 'v1.13.0',
      releaseNotes: 'notes',
      publishedAt: '2027-01-02T10:00:00Z',
      releaseUrl: 'https://github.com/jauxgit/editor-app/releases/tag/v1.13.0',
      showNotesModal: true,
      dismissedModalVersion: '1.13.0',
    });
    useUpdateStore.getState().reset();
    const state = useUpdateStore.getState();
    assert.equal(state.releaseName, '');
    assert.equal(state.releaseNotes, '');
    assert.equal(state.publishedAt, null);
    assert.equal(state.releaseUrl, '');
    assert.equal(state.showNotesModal, false);
    assert.equal(state.dismissedModalVersion, null);
  } finally {
    useUpdateStore.getState().reset();
  }
});
