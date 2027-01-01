import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { getSchema } from '@tiptap/core';
import CodeBlock from '@tiptap/extension-code-block';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import StarterKit from '@tiptap/starter-kit';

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

const md = await import('../src/lib/wysiwygMarkdown.ts');
const adapter = await import('../src/lib/editorAdapter.ts');
const workspaceActions = await import('../src/lib/workspaceActions.ts');
const { useWorkspaceStore } = await import('../src/stores/workspaceStore.ts');
const { useEditorStore } = await import('../src/stores/editorStore.ts');

function findNodes(node, type, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === type) out.push(node);
  for (const child of node.content ?? []) findNodes(child, type, out);
  return out;
}

function textMarks(paragraph, text) {
  const node = (paragraph?.content ?? []).find(
    (child) => child.type === 'text' && child.text === text,
  );
  return (node?.marks ?? []).map((mark) => mark.type);
}

test('editorStore defaults to wysiwyg, toggles and normalizes legacy view modes', () => {
  const store = useEditorStore.getState();
  assert.equal(store.viewMode, 'wysiwyg');
  store.toggleViewMode();
  assert.equal(useEditorStore.getState().viewMode, 'source');
  store.toggleViewMode();
  assert.equal(useEditorStore.getState().viewMode, 'wysiwyg');
  store.setViewMode('preview');
  assert.equal(useEditorStore.getState().viewMode, 'wysiwyg');
  store.setViewMode('split');
  assert.equal(useEditorStore.getState().viewMode, 'wysiwyg');
  store.setViewMode('wysiwyg');
  assert.equal(useEditorStore.getState().viewMode, 'wysiwyg');
});

test('headings, paragraphs, inline marks, safe links and hard breaks round-trip', () => {
  const input = [
    '# H1',
    '',
    '## H2',
    '',
    '### H3',
    '',
    '#### H4',
    '',
    '##### H5',
    '',
    '###### H6',
    '',
    'Plain **bold** *italic* ~~strike~~ `inline` and [link](https://example.com/a?b=1 "Title").',
    '',
    'Hard break line one\\',
    'line two.',
    '',
  ].join('\n');
  const doc = md.markdownToTiptapDoc(input);
  const headings = doc.content.filter((node) => node.type === 'heading');
  assert.deepEqual(headings.map((h) => h.attrs.level), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(
    headings.map((h) => h.content[0].text),
    ['H1', 'H2', 'H3', 'H4', 'H5', 'H6'],
  );
  const para = doc.content.find((node) => node.type === 'paragraph');
  assert.deepEqual(textMarks(para, 'bold'), ['bold']);
  assert.deepEqual(textMarks(para, 'italic'), ['italic']);
  assert.deepEqual(textMarks(para, 'strike'), ['strike']);
  assert.deepEqual(textMarks(para, 'inline'), ['code']);
  const link = para.content.find((node) => node.marks?.some((mark) => mark.type === 'link'));
  assert.equal(link.text, 'link');
  assert.deepEqual(
    link.marks.find((mark) => mark.type === 'link').attrs,
    { href: 'https://example.com/a?b=1', title: 'Title' },
  );
  assert.equal(findNodes(doc, 'hardBreak').length, 1);

  const out = md.tiptapDocToMarkdown(doc);
  assert.ok(out.includes('# H1'));
  assert.ok(out.includes('###### H6'));
  assert.ok(out.includes('**bold**'));
  assert.ok(out.includes('~~strike~~'));
  assert.ok(out.includes('`inline`'));
  assert.ok(out.includes('[link](https://example.com/a?b=1 "Title")'));
  assert.equal(md.tiptapDocToMarkdown(md.markdownToTiptapDoc(out)), out);

  assert.deepEqual(md.markdownToTiptapDoc(''), {
    type: 'doc',
    content: [{ type: 'paragraph' }],
  });
});

test('blockquotes, lists with custom start and nested task lists round-trip', () => {
  const input = [
    '> 引用第一行',
    '> 引用第二行',
    '',
    '- 无序项 A',
    '  - 嵌套项 B',
    '- 无序项 C',
    '',
    '3. 第三项',
    '4. 第四项',
    '',
    '- [x] 已完成任务',
    '  - [ ] 嵌套未完成任务',
    '- [ ] 顶层未完成任务',
    '',
  ].join('\n');
  const doc = md.markdownToTiptapDoc(input);
  const quote = doc.content.find((node) => node.type === 'blockquote');
  assert.ok(quote);
  assert.equal(
    quote.content[0].content.map((node) => node.text).join(''),
    '引用第一行\n引用第二行',
  );

  const bullets = doc.content.filter((node) => node.type === 'bulletList');
  assert.equal(bullets.length, 1);
  assert.equal(bullets[0].content.length, 2);
  assert.equal(bullets[0].content[0].type, 'listItem');
  const nestedList = bullets[0].content[0].content[1];
  assert.equal(nestedList.type, 'bulletList');
  assert.equal(nestedList.content[0].content[0].content[0].text, '嵌套项 B');

  const ordered = doc.content.find((node) => node.type === 'orderedList');
  assert.ok(ordered);
  assert.equal(ordered.attrs.start, 3);
  assert.equal(ordered.content.length, 2);

  const tasks = doc.content.find((node) => node.type === 'taskList');
  assert.ok(tasks);
  assert.equal(tasks.content[0].type, 'taskItem');
  assert.equal(tasks.content[0].attrs.checked, true);
  assert.equal(tasks.content[1].attrs.checked, false);
  const nestedTasks = tasks.content[0].content[1];
  assert.equal(nestedTasks.type, 'taskList');
  assert.equal(nestedTasks.content[0].attrs.checked, false);

  const out = md.tiptapDocToMarkdown(doc);
  assert.ok(out.includes('> 引用第一行'));
  assert.ok(out.includes('3. 第三项'));
  assert.ok(out.includes('[x] 已完成任务'));
  assert.ok(out.includes('[ ] 顶层未完成任务'));
  assert.equal(md.tiptapDocToMarkdown(md.markdownToTiptapDoc(out)), out);
  assert.equal(findNodes(md.markdownToTiptapDoc(out), 'taskItem').length, 3);
});

test('mixed unordered task lists split by runs and ordered task lists stay raw', () => {
  const input = '- [x] done\n- normal\n- [ ] todo\n- plain\n';
  const doc = md.markdownToTiptapDoc(input);
  assert.deepEqual(
    doc.content.map((node) => node.type),
    ['taskList', 'bulletList', 'taskList', 'bulletList'],
  );
  assert.equal(doc.content[0].content[0].type, 'taskItem');
  assert.equal(doc.content[0].content[0].attrs.checked, true);
  assert.equal(doc.content[1].content[0].type, 'listItem');
  assert.equal(doc.content[2].content[0].attrs.checked, false);
  assert.equal(doc.content[3].content[0].type, 'listItem');

  const out = md.tiptapDocToMarkdown(doc);
  const reparsed = md.markdownToTiptapDoc(out);
  assert.deepEqual(
    reparsed.content.map((node) => node.type),
    ['taskList', 'bulletList', 'taskList', 'bulletList'],
  );
  assert.equal(findNodes(reparsed, 'taskItem').length, 2);
  assert.equal(findNodes(reparsed, 'listItem').length, 2);
  assert.equal(md.tiptapDocToMarkdown(reparsed), out);

  const orderedInput = '1. [x] done\n2. normal\n';
  const orderedDoc = md.markdownToTiptapDoc(orderedInput);
  assert.equal(orderedDoc.content.length, 1);
  assert.equal(orderedDoc.content[0].type, 'rawMarkdown');
  assert.equal(orderedDoc.content[0].attrs.content, '1. [x] done\n2. normal');
  assert.equal(md.tiptapDocToMarkdown(orderedDoc), orderedInput);

  const nestedInput = '- outer\n  1. [x] done\n  2. normal\n';
  const nestedDoc = md.markdownToTiptapDoc(nestedInput);
  assert.equal(nestedDoc.content[0].type, 'rawMarkdown');
  assert.equal(md.tiptapDocToMarkdown(nestedDoc), nestedInput);
});

test('fenced code blocks preserve language, multiline content and special characters', () => {
  const input = [
    '```python',
    'def hello(name):',
    '    # <tag> & "quotes" 你好',
    '    return f"hi, {name}"',
    '```',
    '',
    '~~~',
    'plain block',
    'with ``` backticks inside',
    '~~~',
    '',
    '```js',
    'const s = "````"',
    '```',
    '',
  ].join('\n');
  const doc = md.markdownToTiptapDoc(input);
  const blocks = doc.content.filter((node) => node.type === 'codeBlock');
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].attrs.language, 'python');
  assert.equal(
    blocks[0].content[0].text,
    'def hello(name):\n    # <tag> & "quotes" 你好\n    return f"hi, {name}"',
  );
  assert.equal(blocks[1].attrs.language, null);
  assert.ok(blocks[1].content[0].text.includes('with ``` backticks inside'));
  assert.equal(blocks[2].attrs.language, 'js');
  assert.ok(blocks[2].content[0].text.includes('````'));

  const out = md.tiptapDocToMarkdown(doc);
  assert.ok(out.includes('```python'));
  assert.equal(md.tiptapDocToMarkdown(md.markdownToTiptapDoc(out)), out);

  const empty = md.markdownToTiptapDoc('```js\n```\n');
  assert.equal(empty.content[0].type, 'codeBlock');
  assert.equal(empty.content[0].attrs.language, 'js');
  assert.equal(empty.content[0].attrs.meta, null);
  assert.equal('content' in empty.content[0], false);
});

test('fenced code blocks preserve info meta metadata', () => {
  const input = [
    '```js title="demo.ts"',
    'const a = 1',
    '```',
    '',
    '```mermaid {theme=dark}',
    'graph TD',
    '```',
    '',
  ].join('\n');
  const doc = md.markdownToTiptapDoc(input);
  const blocks = doc.content.filter((node) => node.type === 'codeBlock');
  assert.deepEqual(
    blocks.map((node) => ({ language: node.attrs.language, meta: node.attrs.meta })),
    [
      { language: 'js', meta: 'title="demo.ts"' },
      { language: 'mermaid', meta: '{theme=dark}' },
    ],
  );
  assert.equal(md.tiptapDocToMarkdown(doc), input);
  assert.equal(md.tiptapDocToMarkdown(md.markdownToTiptapDoc(md.tiptapDocToMarkdown(doc))), input);
});

test('GFM tables preserve alignment and inline cell formatting', () => {
  const input = [
    '| 名称 | 对齐 | 备注 |',
    '| :--- | :---: | ---: |',
    '| **粗体** | `code` | [link](https://example.com) |',
    '| plain | *em* | ~~del~~ |',
    '',
  ].join('\n');
  const doc = md.markdownToTiptapDoc(input);
  const table = doc.content.find((node) => node.type === 'table');
  assert.ok(table);
  assert.equal(table.content.length, 3);
  const headerRow = table.content[0];
  assert.equal(headerRow.type, 'tableRow');
  assert.deepEqual(
    headerRow.content.map((cell) => cell.type),
    ['tableHeader', 'tableHeader', 'tableHeader'],
  );
  assert.deepEqual(
    headerRow.content.map((cell) => cell.attrs.align),
    ['left', 'center', 'right'],
  );
  const boldRow = table.content[1];
  const plainRow = table.content[2];
  assert.deepEqual(
    boldRow.content.map((cell) => cell.type),
    ['tableCell', 'tableCell', 'tableCell'],
  );
  for (const cell of [...headerRow.content, ...boldRow.content, ...plainRow.content]) {
    assert.equal(cell.attrs.colspan, 1);
    assert.equal(cell.attrs.rowspan, 1);
    assert.equal(cell.attrs.colwidth, null);
    assert.equal(cell.content[0].type, 'paragraph');
  }
  assert.deepEqual(textMarks(boldRow.content[0].content[0], '粗体'), ['bold']);
  assert.deepEqual(textMarks(boldRow.content[1].content[0], 'code'), ['code']);
  const linkNode = boldRow.content[2].content[0].content[0];
  assert.equal(linkNode.text, 'link');
  assert.equal(
    linkNode.marks.find((mark) => mark.type === 'link').attrs.href,
    'https://example.com',
  );
  assert.deepEqual(textMarks(plainRow.content[1].content[0], 'em'), ['italic']);
  assert.deepEqual(textMarks(plainRow.content[2].content[0], 'del'), ['strike']);

  const out = md.tiptapDocToMarkdown(doc);
  const reparsed = md.markdownToTiptapDoc(out).content.find((node) => node.type === 'table');
  assert.deepEqual(
    reparsed.content[0].content.map((cell) => cell.attrs.align),
    ['left', 'center', 'right'],
  );
  assert.equal(md.tiptapDocToMarkdown(md.markdownToTiptapDoc(out)), out);

  const plainTable = md.markdownToTiptapDoc('| A | B |\n| --- | --- |\n| 1 | 2 |\n');
  const plain = plainTable.content[0];
  assert.deepEqual(plain.content[0].content.map((cell) => cell.attrs.align), [null, null]);
});

test('local images resolve to markedit:// for display and write back raw relative paths', () => {
  const ctx = { docPath: '/ws/docs/note.md', workspaceRoot: '/ws', resolveLocalImages: true };
  const input = 'Paragraph with ![logo](assets/images/logo.png "Logo")\n';
  const doc = md.markdownToTiptapDoc(input, ctx);
  const image = findNodes(doc, 'image')[0];
  assert.ok(image);
  assert.equal(image.attrs.rawSrc, 'assets/images/logo.png');
  assert.equal(
    image.attrs.src,
    `markedit://local-asset/?path=${encodeURIComponent('/ws/docs/assets/images/logo.png')}`,
  );
  assert.equal(image.attrs.alt, 'logo');
  assert.equal(image.attrs.title, 'Logo');

  const out = md.tiptapDocToMarkdown(doc);
  assert.ok(out.includes('![logo](assets/images/logo.png "Logo")'));
  assert.equal(out.includes('markedit://'), false);

  const plainCtx = { docPath: '/ws/docs/note.md', workspaceRoot: '/ws', resolveLocalImages: false };
  const plainDoc = md.markdownToTiptapDoc(input, plainCtx);
  const plainImage = findNodes(plainDoc, 'image')[0];
  assert.equal(plainImage.attrs.src, 'assets/images/logo.png');
  assert.equal(plainImage.attrs.rawSrc, 'assets/images/logo.png');

  // 仅误存 markedit 显示地址时也不得写回文件
  const misStored = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'image',
            attrs: {
              src: `markedit://local-asset/?path=${encodeURIComponent('/ws/docs/x.png')}`,
              alt: 'x',
            },
          },
        ],
      },
    ],
  };
  const recovered = md.tiptapDocToMarkdown(misStored);
  assert.equal(recovered.includes('markedit://'), false);
});

test('linked images preserve outer link mark and reject unsafe link protocols', () => {
  const input = '[![alt](img.png "Img")](https://example.com "Link")\n';
  const doc = md.markdownToTiptapDoc(input);
  const image = findNodes(doc, 'image')[0];
  assert.ok(image);
  assert.equal(image.attrs.src, 'img.png');
  const linkMark = image.marks?.find((mark) => mark.type === 'link');
  assert.ok(linkMark);
  assert.deepEqual(linkMark.attrs, { href: 'https://example.com', title: 'Link' });
  assert.equal(md.tiptapDocToMarkdown(doc), input);
  assert.equal(
    md.tiptapDocToMarkdown(md.markdownToTiptapDoc(md.tiptapDocToMarkdown(doc))),
    input,
  );

  const malicious = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'image',
            attrs: { src: 'img.png', rawSrc: 'img.png', alt: 'alt', title: null },
            marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)', title: null } }],
          },
        ],
      },
    ],
  };
  const sanitized = md.tiptapDocToMarkdown(malicious);
  assert.equal(sanitized, '![alt](img.png)\n');
  assert.equal(sanitized.includes('javascript:'), false);
});

test('unsafe link and image protocols are blocked', () => {
  assert.equal(md.isSafeLinkHref('https://example.com'), true);
  assert.equal(md.isSafeLinkHref('http://example.com'), true);
  assert.equal(md.isSafeLinkHref('mailto:a@b.c'), true);
  assert.equal(md.isSafeLinkHref('tel:+123'), true);
  assert.equal(md.isSafeLinkHref('/docs/a'), true);
  assert.equal(md.isSafeLinkHref('#anchor'), true);
  assert.equal(md.isSafeLinkHref('javascript:alert(1)'), false);
  assert.equal(md.isSafeLinkHref('JavaScript:alert(1)'), false);
  assert.equal(md.isSafeLinkHref('java\nscript:alert(1)'), false);
  assert.equal(md.isSafeLinkHref('vbscript:msgbox(1)'), false);
  assert.equal(md.isSafeLinkHref('data:text/html,<script>'), false);
  assert.equal(md.isSafeLinkHref(''), false);

  const ctx = { docPath: '/ws/a.md', workspaceRoot: '/ws', resolveLocalImages: true };
  assert.equal(md.toDisplayImageSrc('javascript:alert(1)', ctx), '');
  assert.equal(md.toDisplayImageSrc('vbscript:alert(1)', ctx), '');
  assert.ok(md.toDisplayImageSrc('data:image/png;base64,AAAA', ctx).startsWith('data:'));
  assert.ok(md.toDisplayImageSrc('https://example.com/a.png', ctx).startsWith('https://'));

  const doc = md.markdownToTiptapDoc(
    '[click](javascript:alert(1)) and ![img](javascript:alert(2))\n',
    ctx,
  );
  assert.equal(JSON.stringify(doc).includes('javascript:'), false);
  const out = md.tiptapDocToMarkdown(doc);
  assert.equal(out.includes('javascript:'), false);
  assert.ok(out.includes('click'));

  // 防御性：即便 TipTap JSON 被注入危险链接标记，序列化也会剥离
  const malicious = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'bad',
            marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
          },
        ],
      },
    ],
  };
  const sanitized = md.tiptapDocToMarkdown(malicious);
  assert.equal(sanitized.includes('javascript:'), false);
  assert.ok(sanitized.includes('bad'));
});

test('rawMarkdown preserves frontmatter, raw HTML, definitions, footnotes and TOC blocks', () => {
  const frontmatterDoc = '---\ntitle: 测试\ntags:\n  - wysiwyg\n---\n\n# 正文\n\n段落。\n';
  const fmParsed = md.markdownToTiptapDoc(frontmatterDoc);
  assert.equal(fmParsed.content[0].type, 'rawMarkdown');
  assert.equal(fmParsed.content[0].attrs.kind, 'frontmatter');
  assert.equal(fmParsed.content[0].attrs.content, '---\ntitle: 测试\ntags:\n  - wysiwyg\n---');
  assert.equal(fmParsed.content[1].type, 'heading');
  assert.equal(md.tiptapDocToMarkdown(fmParsed), frontmatterDoc);

  const htmlDoc = '# T\n\n<div class="note">\n  <span>raw</span>\n</div>\n\n段落\n';
  const htmlParsed = md.markdownToTiptapDoc(htmlDoc);
  const htmlRaw = htmlParsed.content.find((node) => node.type === 'rawMarkdown');
  assert.ok(htmlRaw);
  assert.equal(htmlRaw.attrs.kind, 'html');
  assert.ok(htmlRaw.attrs.content.includes('<span>raw</span>'));
  assert.equal(md.tiptapDocToMarkdown(htmlParsed), htmlDoc);

  const refDoc = 'See [docs] here.\n\n[docs]: https://example.com/docs "Docs"\n';
  const refParsed = md.markdownToTiptapDoc(refDoc);
  const refRaw = refParsed.content.filter((node) => node.type === 'rawMarkdown');
  assert.equal(refRaw.length, 2);
  assert.ok(refRaw.some((node) => node.attrs.kind === 'definition'));
  assert.ok(refRaw.some((node) => node.attrs.kind === 'reference'));
  assert.equal(md.tiptapDocToMarkdown(refParsed), refDoc);

  const footnoteDoc = 'Text with footnote[^1].\n\n[^1]: Footnote body.\n';
  const footnoteParsed = md.markdownToTiptapDoc(footnoteDoc);
  const footnoteRaw = footnoteParsed.content.filter((node) => node.type === 'rawMarkdown');
  assert.equal(footnoteRaw.length, 2);
  assert.ok(footnoteRaw.every((node) => node.attrs.kind === 'footnote'));
  assert.equal(md.tiptapDocToMarkdown(footnoteParsed), footnoteDoc);

  const inlineHtmlDoc = 'Line with <span>inline html</span> here.\n';
  const inlineHtmlParsed = md.markdownToTiptapDoc(inlineHtmlDoc);
  assert.equal(inlineHtmlParsed.content[0].type, 'rawMarkdown');
  assert.equal(inlineHtmlParsed.content[0].attrs.kind, 'html');
  assert.equal(md.tiptapDocToMarkdown(inlineHtmlParsed), inlineHtmlDoc);

  const tocDoc = '# Title\n\n[TOC]\n\n## Section\n';
  const tocParsed = md.markdownToTiptapDoc(tocDoc);
  assert.equal(tocParsed.content[1].type, 'tocBlock');
  assert.equal(md.tiptapDocToMarkdown(tocParsed), tocDoc);
});

test('TOC block only matches a bare unstyled paragraph', () => {
  const input = '[TOC]\n\n**[TOC]**\n\n`[TOC]`\n\n[TOC] extra\n';
  const doc = md.markdownToTiptapDoc(input);
  assert.deepEqual(
    doc.content.map((node) => node.type),
    ['tocBlock', 'paragraph', 'paragraph', 'paragraph'],
  );
  assert.deepEqual(textMarks(doc.content[1], '[TOC]'), ['bold']);
  assert.deepEqual(textMarks(doc.content[2], '[TOC]'), ['code']);
  assert.equal(doc.content[3].content[0].text, '[TOC] extra');

  const out = md.tiptapDocToMarkdown(doc);
  const reparsed = md.markdownToTiptapDoc(out);
  assert.deepEqual(
    reparsed.content.map((node) => node.type),
    ['tocBlock', 'paragraph', 'paragraph', 'paragraph'],
  );
  assert.deepEqual(textMarks(reparsed.content[1], '[TOC]'), ['bold']);
  assert.deepEqual(textMarks(reparsed.content[2], '[TOC]'), ['code']);
  assert.equal(findNodes(reparsed, 'tocBlock').length, 1);
  assert.equal(md.tiptapDocToMarkdown(reparsed), out);
});

test('findBlockIndexForSourceLine maps source lines to WYSIWYG blocks and snippets', () => {
  const plain = [
    '# Title',
    '',
    'First line',
    'second line',
    '',
    '## Next',
    '',
    '- item a',
    '- item b',
    '',
  ].join('\n');
  assert.deepEqual(md.findBlockIndexForSourceLine(plain, 1), {
    blockIndex: 0,
    snippet: '# Title',
    occurrenceInBlock: 0,
  });
  assert.deepEqual(md.findBlockIndexForSourceLine(plain, 3), {
    blockIndex: 1,
    snippet: 'First line',
    occurrenceInBlock: 0,
  });
  assert.deepEqual(md.findBlockIndexForSourceLine(plain, 4), {
    blockIndex: 1,
    snippet: 'second line',
    occurrenceInBlock: 0,
  });
  assert.deepEqual(md.findBlockIndexForSourceLine(plain, 6), {
    blockIndex: 2,
    snippet: '## Next',
    occurrenceInBlock: 0,
  });
  assert.deepEqual(md.findBlockIndexForSourceLine(plain, 8), {
    blockIndex: 3,
    snippet: '- item a',
    occurrenceInBlock: 0,
  });
  assert.equal(md.findBlockIndexForSourceLine(plain, 0), null);
  assert.equal(md.findBlockIndexForSourceLine(plain, 999), null);

  const withFrontmatter = '---\ntitle: Demo\n---\n\n# Heading\n\nBody\n';
  assert.deepEqual(md.findBlockIndexForSourceLine(withFrontmatter, 2), {
    blockIndex: 0,
    snippet: 'title: Demo',
    occurrenceInBlock: 0,
  });
  assert.deepEqual(md.findBlockIndexForSourceLine(withFrontmatter, 5), {
    blockIndex: 1,
    snippet: '# Heading',
    occurrenceInBlock: 0,
  });
  assert.deepEqual(md.findBlockIndexForSourceLine(withFrontmatter, 7), {
    blockIndex: 2,
    snippet: 'Body',
    occurrenceInBlock: 0,
  });
  assert.equal(md.findBlockIndexForSourceLine(withFrontmatter, 4), null);

  const mixed = '- [x] done\n- normal\n- [ ] todo\n';
  assert.deepEqual(md.findBlockIndexForSourceLine(mixed, 1), {
    blockIndex: 0,
    snippet: '- [x] done',
    occurrenceInBlock: 0,
  });
  assert.deepEqual(md.findBlockIndexForSourceLine(mixed, 2), {
    blockIndex: 1,
    snippet: '- normal',
    occurrenceInBlock: 0,
  });
  assert.deepEqual(md.findBlockIndexForSourceLine(mixed, 3), {
    blockIndex: 2,
    snippet: '- [ ] todo',
    occurrenceInBlock: 0,
  });

  const ordered = '1. [x] done\n2. normal\n';
  assert.deepEqual(md.findBlockIndexForSourceLine(ordered, 2), {
    blockIndex: 0,
    snippet: '2. normal',
    occurrenceInBlock: 0,
  });

  // 同一长代码块内第 3 行与第 80 行均含 needle，能准确区分块内第 0 次与第 1 次命中（忽略首行围栏）
  const longCode = [
    '# Heading',
    '',
    '```ts needle',
    'const line1 = 1',
    'const line2 = 2',
    'const first = "needle"',
    ...Array.from({ length: 76 }, (_, i) => `const pad${i} = ${i}`),
    'const second = "needle"',
    '```',
  ].join('\n');
  assert.deepEqual(md.findBlockIndexForSourceLine(longCode, 6, 'needle'), {
    blockIndex: 1,
    snippet: 'const first = "needle"',
    occurrenceInBlock: 0,
  });
  assert.deepEqual(md.findBlockIndexForSourceLine(longCode, 83, 'needle'), {
    blockIndex: 1,
    snippet: 'const second = "needle"',
    occurrenceInBlock: 1,
  });
});

test('real TipTap schema preserves linked image marks, local rawSrc and code meta', () => {
  const RawSrcImage = Image.configure({ inline: true, allowBase64: true }).extend({
    addAttributes() {
      return { ...this.parent?.(), rawSrc: { default: null } };
    },
  });
  const MetaCodeBlock = CodeBlock.extend({
    addAttributes() {
      return { ...this.parent?.(), meta: { default: null } };
    },
  });
  const schema = getSchema([
    StarterKit.configure({ codeBlock: false, link: false }),
    Link.configure({ openOnClick: false }),
    RawSrcImage,
    MetaCodeBlock,
  ]);

  const ctx = { docPath: '/ws/docs/note.md', workspaceRoot: '/ws', resolveLocalImages: true };
  const imageInput = '[![logo](assets/logo.png)](https://example.com "Site")\n';
  const imageDoc = md.markdownToTiptapDoc(imageInput, ctx);
  const imageJson = schema.nodeFromJSON(imageDoc).toJSON();
  const schemaImage = findNodes(imageJson, 'image')[0];
  assert.ok(schemaImage);
  assert.equal(schemaImage.attrs.rawSrc, 'assets/logo.png');
  assert.ok(schemaImage.attrs.src.startsWith('markedit://local-asset/'));
  assert.ok(
    schemaImage.marks?.some(
      (mark) => mark.type === 'link' && mark.attrs.href === 'https://example.com',
    ),
  );
  const imageOut = md.tiptapDocToMarkdown(imageJson);
  assert.ok(imageOut.includes('[![logo](assets/logo.png)](https://example.com "Site")'));
  assert.equal(imageOut.includes('markedit://'), false);

  const codeInput = [
    '```js title="demo.ts"',
    'const a = 1',
    '```',
    '',
    '```mermaid {theme=dark}',
    'graph TD',
    '```',
    '',
  ].join('\n');
  const codeJson = schema.nodeFromJSON(md.markdownToTiptapDoc(codeInput)).toJSON();
  const codeBlocks = codeJson.content.filter((node) => node.type === 'codeBlock');
  assert.deepEqual(
    codeBlocks.map((node) => ({ language: node.attrs.language, meta: node.attrs.meta })),
    [
      { language: 'js', meta: 'title="demo.ts"' },
      { language: 'mermaid', meta: '{theme=dark}' },
    ],
  );
  assert.equal(md.tiptapDocToMarkdown(codeJson), codeInput);
});

test('extractTocFromTiptapDoc deduplicates slugs and isMarkdownFile classifies paths', () => {
  const input = [
    '# Overview',
    '',
    '## Details',
    '',
    '## Overview',
    '',
    '> ### Overview',
    '',
  ].join('\n');
  const toc = md.extractTocFromTiptapDoc(md.markdownToTiptapDoc(input));
  assert.deepEqual(toc, [
    { id: 'overview', text: 'Overview', level: 1 },
    { id: 'details', text: 'Details', level: 2 },
    { id: 'overview-1', text: 'Overview', level: 2 },
    { id: 'overview-2', text: 'Overview', level: 3 },
  ]);
  const zhToc = md.extractTocFromTiptapDoc(md.markdownToTiptapDoc('## 性能 & 优化\n'));
  assert.deepEqual(zhToc, [{ id: '性能--优化', text: '性能 & 优化', level: 2 }]);

  assert.equal(adapter.isMarkdownFile('/ws/note.md'), true);
  assert.equal(adapter.isMarkdownFile('C:\\ws\\README.MD'), true);
  assert.equal(adapter.isMarkdownFile('/ws/a.markdown'), true);
  assert.equal(adapter.isMarkdownFile('/ws/a.mdown'), true);
  assert.equal(adapter.isMarkdownFile('/ws/a.mkd'), true);
  assert.equal(adapter.isMarkdownFile('/ws/untitled-3'), true);
  assert.equal(adapter.isMarkdownFile('/ws/untitled-3', true), true);
  assert.equal(adapter.isMarkdownFile(null, true), true);
  assert.equal(adapter.isMarkdownFile('/ws/app.ts'), false);
  assert.equal(adapter.isMarkdownFile('/ws/app.js'), false);
  assert.equal(adapter.isMarkdownFile('/ws/app.py'), false);
  assert.equal(adapter.isMarkdownFile('/ws/data.json'), false);
  assert.equal(adapter.isMarkdownFile('/ws/readme.txt'), false);
  assert.equal(adapter.isMarkdownFile('/ws/style.css'), false);
  assert.equal(adapter.isMarkdownFile('/ws/Makefile'), false);
  assert.equal(adapter.isMarkdownFile(undefined, false), false);
});

test('ActiveEditorAdapter registry and flushEditorContentToTab prefer the WYSIWYG adapter', () => {
  const pathA = '/ws/a.md';
  const pathB = '/ws/b.md';
  useWorkspaceStore.setState({
    root: '/ws',
    openTabs: [
      { path: pathA, name: 'a.md', content: 'old content', savedContent: 'old content', isDirty: false },
    ],
    activeTabPath: pathA,
    refreshSignal: 0,
  });
  useEditorStore.setState({ saveStatus: 'saved' });

  const makeAdapter = (docPath, getMarkdown) => ({
    kind: 'wysiwyg',
    docPath,
    getMarkdown,
    focus() {},
    undo: () => false,
    redo: () => false,
    insertText() {},
    getSelectedText: () => '',
    deleteSelection: () => false,
    selectAll() {},
  });
  const first = makeAdapter(pathA, () => 'first markdown');
  const second = makeAdapter(pathB, () => 'second markdown');
  adapter.registerActiveEditorAdapter(first);
  assert.equal(adapter.getActiveEditorAdapter(pathA), first);
  assert.equal(adapter.getActiveEditorAdapter(), first);
  assert.equal(adapter.getActiveEditorAdapter('/ws/other.md'), null);
  adapter.registerActiveEditorAdapter(second);
  assert.equal(adapter.getActiveEditorAdapter(), second);
  assert.equal(adapter.getActiveEditorAdapter(pathA), first);

  const tab = useWorkspaceStore.getState().openTabs[0];
  const flushed = workspaceActions.flushEditorContentToTab(tab);
  assert.equal(flushed.content, 'first markdown');
  assert.equal(flushed.isDirty, true);
  assert.equal(useWorkspaceStore.getState().openTabs[0].content, 'first markdown');
  assert.equal(useEditorStore.getState().saveStatus, 'unsaved');

  // 未编辑文档（内容一致）不误标脏
  const samePath = '/ws/same.md';
  useWorkspaceStore.setState({
    openTabs: [
      { path: samePath, name: 'same.md', content: 'same', savedContent: 'same', isDirty: false },
    ],
    activeTabPath: samePath,
  });
  useEditorStore.setState({ saveStatus: 'saved' });
  const sameAdapter = makeAdapter(samePath, () => 'same');
  adapter.registerActiveEditorAdapter(sameAdapter);
  const sameFlushed = workspaceActions.flushEditorContentToTab(
    useWorkspaceStore.getState().openTabs[0],
  );
  assert.equal(sameFlushed.isDirty, false);
  assert.equal(useWorkspaceStore.getState().openTabs[0].isDirty, false);
  assert.equal(useEditorStore.getState().saveStatus, 'saved');

  adapter.unregisterActiveEditorAdapter(first);
  assert.equal(adapter.getActiveEditorAdapter(pathA), null);
  adapter.unregisterActiveEditorAdapter(second);
  adapter.unregisterActiveEditorAdapter(sameAdapter);
  assert.equal(adapter.getActiveEditorAdapter(), null);
});

test('line ending helpers preserve CRLF and normalize LF cleanly', () => {
  assert.equal(adapter.detectLineEnding('a\r\nb\r\n'), '\r\n');
  assert.equal(adapter.detectLineEnding('a\nb\n'), '\n');
  assert.equal(adapter.detectLineEnding('single line'), '\n');
  assert.equal(adapter.normalizeToLf('a\r\nb\rc\n'), 'a\nb\nc\n');
  assert.equal(adapter.applyLineEnding('a\nb\n', '\r\n'), 'a\r\nb\r\n');
  assert.equal(adapter.applyLineEnding('a\r\nb\r\n', '\n'), 'a\nb\n');
});

test('updateContent resets global saveStatus when edits are undone back to savedContent', () => {
  const pathA = '/ws/crlf.json';
  const pathB = '/ws/other.ts';
  const original = '{\r\n  "name": "markedit"\r\n}\r\n';
  useWorkspaceStore.setState({
    root: '/ws',
    openTabs: [
      { path: pathA, name: 'crlf.json', content: original, savedContent: original, isDirty: false },
      { path: pathB, name: 'other.ts', content: 'const x = 1\n', savedContent: 'const x = 1\n', isDirty: false },
    ],
    activeTabPath: pathA,
    refreshSignal: 0,
  });
  useEditorStore.setState({ saveStatus: 'saved' });

  useWorkspaceStore.getState().updateContent(pathA, '{\r\n  "name": "changed"\r\n}\r\n');
  assert.equal(useWorkspaceStore.getState().openTabs[0].isDirty, true);
  assert.equal(useEditorStore.getState().saveStatus, 'unsaved');

  // Undo back to original CRLF text → tab clean and global saveStatus restored to saved
  useWorkspaceStore.getState().updateContent(pathA, original);
  assert.equal(useWorkspaceStore.getState().openTabs[0].isDirty, false);
  assert.equal(useEditorStore.getState().saveStatus, 'saved');

  // If another tab is still dirty, undoing pathA keeps global saveStatus unsaved
  useWorkspaceStore.getState().markDirty(pathB);
  useWorkspaceStore.getState().updateContent(pathA, '{\r\n  "name": "changed"\r\n}\r\n');
  useWorkspaceStore.getState().updateContent(pathA, original);
  assert.equal(useWorkspaceStore.getState().openTabs[0].isDirty, false);
  assert.equal(useWorkspaceStore.getState().openTabs[1].isDirty, true);
  assert.equal(useEditorStore.getState().saveStatus, 'unsaved');
});

test('StarterKit with trailingNode disabled does not mutate docs ending in table or list on plugin init', async () => {
  const { Editor } = await import('@tiptap/core');
  const { default: StarterKit } = await import('@tiptap/starter-kit');
  const { Table, TableRow, TableHeader, TableCell } = await import('@tiptap/extension-table');
  const { Plugin, PluginKey } = await import('@tiptap/pm/state');

  const cases = [
    '| A | B |\n| --- | --- |\n| 1 | 2 |\n',
    '- item 1\n- item 2\n',
    '```js\nconsole.log(1)\n```\n',
    '# Heading Only\n',
  ];

  for (const source of cases) {
    const doc = md.markdownToTiptapDoc(source, { docPath: '/ws/doc.md', workspaceRoot: '/ws' });
    let updateCalls = 0;
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ codeBlock: false, trailingNode: false }),
        CodeBlock,
        Table.configure({ resizable: false }),
        TableRow,
        TableHeader,
        TableCell,
      ],
      content: doc,
      onUpdate: () => { updateCalls += 1; },
    });
    const beforeDoc = editor.state.doc;
    // Simulate PureEditorContent.init() calling registerPlugin
    editor.registerPlugin(new Plugin({ key: new PluginKey('probe-init') }));
    assert.equal(updateCalls, 0, `unexpected onUpdate for doc ending in ${beforeDoc.lastChild?.type.name}`);
    assert.equal(editor.state.doc.eq(beforeDoc), true);
    editor.destroy();
  }
});
