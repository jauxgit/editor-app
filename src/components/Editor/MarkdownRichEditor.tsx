import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Extension, mergeAttributes, Node, type Editor } from '@tiptap/core';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { isHistoryTransaction } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { selectedRect } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
  EditorContent,
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type NodeViewProps,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { common, createLowlight } from 'lowlight';
import {
  applyLineEnding,
  detectLineEnding,
  registerActiveEditorAdapter,
  unregisterActiveEditorAdapter,
  type ActiveEditorAdapter,
  type EditorFormatActions,
  type LineEnding,
  type TocItem,
} from '../../lib/editorAdapter';
import { getFont } from '../../lib/editorFonts';
import { applyHighlightTheme } from '../../lib/highlightThemes';
import { isMacPlatform, useT } from '../../lib/i18n';
import { normalizePath } from '../../lib/pathUtils';
import {
  runPluginKeybindings,
  usePlugins,
} from '../../lib/pluginRegistry';
import { isSafeLinkHref } from '../../lib/urlSafety';
import {
  extractTocFromTiptapDoc,
  findBlockIndexForSourceLine,
  markdownToTiptapDoc,
  tiptapDocToMarkdown,
  toDisplayImageSrc,
} from '../../lib/wysiwygMarkdown';
import { saveActiveTab } from '../../lib/workspaceActions';
import { useEditorStore } from '../../stores/editorStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  TableAddColAfterIcon,
  TableAddColBeforeIcon,
  TableAddRowAfterIcon,
  TableAddRowBeforeIcon,
  TableDeleteColIcon,
  TableDeleteRowIcon,
} from '../Common/Icons';
import { ContextMenu } from '../ContextMenu';
import { FormatToolbar } from './FormatToolbar';
import { useImageHandler } from './ImageDropHandler';

interface InsertPromptState {
  kind: 'link' | 'image';
  docPath: string;
  url: string;
  left: number;
  top: number;
  from: number;
  to: number;
}

const EDIT_DEBOUNCE_MS = 150;
const COMMON_LANGUAGES = [
  'typescript',
  'javascript',
  'tsx',
  'jsx',
  'python',
  'rust',
  'go',
  'java',
  'c',
  'cpp',
  'bash',
  'json',
  'yaml',
  'css',
  'html',
  'sql',
  'markdown',
];

let cachedLowlight: ReturnType<typeof createLowlight> | null = null;
function getLowlight() {
  return (cachedLowlight ??= createLowlight(common));
}

interface TextMatch {
  from: number;
  to: number;
}

const findHighlightPluginKey = new PluginKey<{ matches: TextMatch[]; activeIdx: number }>(
  'wysiwygFindHighlight',
);

function findDocMatches(editor: Editor, query: string): TextMatch[] {
  if (!query) return [];
  const lowerNeedle = query.toLowerCase();
  const matches: TextMatch[] = [];

  editor.state.doc.descendants((block, blockPos) => {
    if (!block.isTextblock) return true;
    const segs: { startOffset: number; pmPos: number; len: number }[] = [];
    let full = '';
    block.descendants((child, relPos) => {
      if (child.isText && child.text) {
        segs.push({
          startOffset: full.length,
          pmPos: blockPos + 1 + relPos,
          len: child.text.length,
        });
        full += child.text;
      }
    });
    if (!full) return false;

    const toPmPos = (offset: number): number => {
      for (const s of segs) {
        if (offset <= s.startOffset + s.len) return s.pmPos + (offset - s.startOffset);
      }
      const last = segs[segs.length - 1];
      return last ? last.pmPos + last.len : blockPos + 1;
    };

    const lower = full.toLowerCase();
    let idx = 0;
    while (idx <= lower.length - lowerNeedle.length) {
      const found = lower.indexOf(lowerNeedle, idx);
      if (found === -1) break;
      matches.push({ from: toPmPos(found), to: toPmPos(found + query.length) });
      idx = found + Math.max(1, lowerNeedle.length);
    }
    return false;
  });

  return matches;
}

function findMatchInRange(
  doc: Editor['state']['doc'],
  rangeFrom: number,
  rangeTo: number,
  needle: string,
  occurrenceIndex = 0,
): TextMatch | null {
  const lowerNeedle = needle.trim().toLowerCase();
  if (!lowerNeedle) return null;
  const matches: TextMatch[] = [];
  doc.nodesBetween(rangeFrom, rangeTo, (node, pos) => {
    if (!node.isTextblock) return true;
    const segs: { startOffset: number; pmPos: number; len: number }[] = [];
    let full = '';
    node.descendants((child, relPos) => {
      if (child.isText && child.text) {
        segs.push({
          startOffset: full.length,
          pmPos: pos + 1 + relPos,
          len: child.text.length,
        });
        full += child.text;
      }
    });
    if (!full) return false;
    const toPmPos = (offset: number): number => {
      for (const s of segs) {
        if (offset <= s.startOffset + s.len) return s.pmPos + (offset - s.startOffset);
      }
      const last = segs[segs.length - 1];
      return last ? last.pmPos + last.len : pos + 1;
    };
    const lower = full.toLowerCase();
    let idx = 0;
    while (idx <= lower.length - lowerNeedle.length) {
      const found = lower.indexOf(lowerNeedle, idx);
      if (found === -1) break;
      matches.push({ from: toPmPos(found), to: toPmPos(found + lowerNeedle.length) });
      idx = found + Math.max(1, lowerNeedle.length);
    }
    return false;
  });
  if (matches.length === 0) return null;
  return matches[Math.min(Math.max(0, occurrenceIndex), matches.length - 1)];
}

const FindHighlightExtension = Extension.create({
  name: 'wysiwygFindHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: findHighlightPluginKey,
        state: {
          init: () => ({ matches: [] as TextMatch[], activeIdx: 0 }),
          apply(tr, value) {
            const meta = tr.getMeta(findHighlightPluginKey) as
              | { matches: TextMatch[]; activeIdx: number }
              | undefined;
            if (meta) return meta;
            if (tr.docChanged && value.matches.length > 0) {
              return {
                matches: value.matches
                  .map((m) => ({ from: tr.mapping.map(m.from), to: tr.mapping.map(m.to) }))
                  .filter((m) => m.from < m.to),
                activeIdx: value.activeIdx,
              };
            }
            return value;
          },
        },
        props: {
          decorations(state) {
            const pluginState = findHighlightPluginKey.getState(state);
            if (!pluginState || pluginState.matches.length === 0) return DecorationSet.empty;
            const decos = pluginState.matches.map((m, idx) =>
              Decoration.inline(m.from, m.to, {
                class: idx === pluginState.activeIdx ? 'wysiwyg-find-match-active' : 'wysiwyg-find-match',
              }),
            );
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

const RichShortcuts = Extension.create({
  name: 'wysiwygShortcuts',
  addKeyboardShortcuts() {
    return {
      'Mod-b': () => this.editor.commands.toggleBold(),
      'Mod-i': () => this.editor.commands.toggleItalic(),
      'Mod-Shift-s': () => this.editor.commands.toggleStrike(),
      'Mod-e': () => this.editor.commands.toggleCode(),
      'Mod-1': () => this.editor.commands.toggleHeading({ level: 1 }),
      'Mod-2': () => this.editor.commands.toggleHeading({ level: 2 }),
      'Mod-3': () => this.editor.commands.toggleHeading({ level: 3 }),
      'Mod-4': () => this.editor.commands.toggleHeading({ level: 4 }),
      'Mod-5': () => this.editor.commands.toggleHeading({ level: 5 }),
      'Mod-6': () => this.editor.commands.toggleHeading({ level: 6 }),
      'Mod-Shift-7': () => this.editor.commands.toggleOrderedList(),
      'Mod-Shift-8': () => this.editor.commands.toggleBulletList(),
      'Mod-Shift-9': () => this.editor.commands.toggleBlockquote(),
    };
  },
});

interface RichEditorCtxValue {
  tocItems: TocItem[];
  onSwitchToSource?: () => void;
  scrollToHeading: (id: string, index: number) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const RichEditorContext = createContext<RichEditorCtxValue>({
  tocItems: [],
  scrollToHeading: () => {},
  t: (k) => k,
});

function createAlignAttribute() {
  return {
    align: {
      default: null as 'left' | 'center' | 'right' | null,
      parseHTML: (el: HTMLElement) => (el.style.textAlign as 'left' | 'center' | 'right' | '') || null,
      renderHTML: (attrs: Record<string, unknown>) =>
        attrs.align ? { style: `text-align: ${String(attrs.align)}` } : {},
    },
  };
}

const AlignedTableHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...createAlignAttribute() };
  },
});

const AlignedTableCell = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...createAlignAttribute() };
  },
});

function ImageNodeView({ node, selected }: NodeViewProps) {
  const { t } = useContext(RichEditorContext);
  const src = String(node.attrs.src || '');
  const rawSrc = String(node.attrs.rawSrc || src);
  const alt = String(node.attrs.alt || '');
  const title = node.attrs.title ? String(node.attrs.title) : undefined;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const hasError = !src || failedSrc === src;

  return (
    <NodeViewWrapper as="span" className={`wysiwyg-image-wrapper ${selected ? 'is-selected' : ''}`}>
      {hasError ? (
        <span className="wysiwyg-image-fallback">
          <span>🖼</span>
          <span>{alt || rawSrc || t('image.loadFailed')}</span>
        </span>
      ) : (
        <img
          src={src}
          alt={alt}
          title={title}
          draggable={false}
          onError={() => setFailedSrc(src)}
        />
      )}
    </NodeViewWrapper>
  );
}

const RichImage = Image.configure({
  inline: true,
  allowBase64: true,
}).extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      rawSrc: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-raw-src') || el.getAttribute('src'),
        renderHTML: (attrs) => (attrs.rawSrc ? { 'data-raw-src': String(attrs.rawSrc) } : {}),
      },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageNodeView);
  },
});

function CodeBlockNodeView({ node, updateAttributes }: NodeViewProps) {
  const { t } = useContext(RichEditorContext);
  const language = typeof node.attrs.language === 'string' ? node.attrs.language : '';
  const meta = typeof node.attrs.meta === 'string' ? node.attrs.meta.trim() : '';
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(node.textContent || '').then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <NodeViewWrapper className="code-block-wrapper wysiwyg-code-block">
      <div className="code-header" contentEditable={false}>
        <div className="flex items-center gap-2 min-w-0">
          <input
            type="text"
            list="wysiwyg-code-languages"
            value={language}
            onChange={(e) => updateAttributes({ language: e.target.value.trim() || null })}
            placeholder={t('code.languagePlaceholder')}
            aria-label={t('code.languageAriaLabel')}
            className="wysiwyg-code-lang-input"
          />
          {meta && (
            <span className="truncate text-[11px] opacity-70 font-mono normal-case tracking-normal" title={meta}>
              {meta}
            </span>
          )}
        </div>
        <button
          type="button"
          className="code-copy-btn"
          data-copied={copied ? 'true' : undefined}
          onClick={handleCopy}
          title={copied ? t('code.copied') : t('code.copy')}
          aria-label={copied ? t('code.copied') : t('code.copy')}
        >
          {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
        </button>
      </div>
      <pre>
        <NodeViewContent<'code'> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}

const RichCodeBlock = CodeBlockLowlight.configure({
  lowlight: getLowlight(),
}).extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      meta: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-meta') || null,
        renderHTML: (attrs) => (attrs.meta ? { 'data-meta': String(attrs.meta) } : {}),
      },
    };
  },
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Tab: () => {
        if (!this.editor.isActive('codeBlock')) return false;
        return this.editor.commands.insertContent('  ');
      },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },
});

function RawMarkdownNodeView({ node }: NodeViewProps) {
  const { onSwitchToSource, t } = useContext(RichEditorContext);
  const content = String(node.attrs.content || '');
  const kind = String(node.attrs.kind || 'raw');
  const lines = content.split('\n');
  const preview = lines.slice(0, 4).join('\n') + (lines.length > 4 ? '\n…' : '');

  return (
    <NodeViewWrapper className="wysiwyg-raw-card" contentEditable={false}>
      <div className="wysiwyg-raw-header">
        <div className="flex items-center gap-2 min-w-0">
          <span className="wysiwyg-raw-badge">{kind}</span>
          <span className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
            {t('wysiwyg.rawTitle')}
          </span>
          <span className="text-[11px] truncate max-sm:hidden" style={{ color: 'var(--text-dim)' }}>
            {t('wysiwyg.rawHint')}
          </span>
        </div>
        {onSwitchToSource && (
          <button
            type="button"
            onClick={onSwitchToSource}
            className="px-2 py-0.5 rounded-md text-xs font-medium shrink-0 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--accent)', border: '1px solid var(--border)' }}
          >
            {t('wysiwyg.editInSource')}
          </button>
        )}
      </div>
      <pre className="wysiwyg-raw-preview">{preview}</pre>
    </NodeViewWrapper>
  );
}

const RawMarkdownNode = Node.create({
  name: 'rawMarkdown',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      content: { default: '' },
      kind: { default: 'raw' },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-raw-markdown]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-raw-markdown': 'true' })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(RawMarkdownNodeView);
  },
});

function TocBlockNodeView() {
  const { tocItems, scrollToHeading, t } = useContext(RichEditorContext);

  return (
    <NodeViewWrapper className="wysiwyg-toc-card" contentEditable={false}>
      <div className="micro-label mb-1.5">{t('wysiwyg.tocTitle')}</div>
      {tocItems.length === 0 ? (
        <div className="text-xs" style={{ color: 'var(--text-dim)' }}>
          {t('wysiwyg.tocEmpty')}
        </div>
      ) : (
        <ul className="!my-0 !pl-0 list-none">
          {tocItems.map((item, idx) => (
            <li key={`${item.id}-${idx}`} className="list-none my-0.5" style={{ paddingLeft: `${(item.level - 1) * 14}px` }}>
              <a
                href={`#${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToHeading(item.id, idx);
                }}
                className="text-sm no-underline hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                {item.text}
              </a>
            </li>
          ))}
        </ul>
      )}
    </NodeViewWrapper>
  );
}

const TocBlockNode = Node.create({
  name: 'tocBlock',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML() {
    return [{ tag: 'div[data-toc-block]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-toc-block': 'true' })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(TocBlockNodeView);
  },
});

function setColumnAlign(editor: Editor, align: 'left' | 'center' | 'right') {
  editor
    .chain()
    .focus()
    .command(({ state, tr, dispatch }) => {
      try {
        const rect = selectedRect(state);
        for (let row = 0; row < rect.map.height; row++) {
          const cellPos = rect.tableStart + rect.map.positionAt(row, rect.left, rect.table);
          const cellNode = state.doc.nodeAt(cellPos);
          if (cellNode) {
            tr.setNodeMarkup(cellPos, undefined, { ...cellNode.attrs, align });
          }
        }
        dispatch?.(tr);
        return true;
      } catch {
        return false;
      }
    })
    .run();
}

interface Props {
  docPath: string;
  workspaceRoot?: string | null;
  onTocChange?: (items: TocItem[]) => void;
  onActiveIdChange?: (id: string | null) => void;
  onSwitchToSource?: () => void;
}

export function MarkdownRichEditor({
  docPath,
  workspaceRoot,
  onTocChange,
  onActiveIdChange,
  onSwitchToSource,
}: Props) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const insertPromptRef = useRef<HTMLDivElement>(null);
  const insertPromptInputRef = useRef<HTMLInputElement>(null);
  const updateContent = useWorkspaceStore((s) => s.updateContent);
  const markDirty = useWorkspaceStore((s) => s.markDirty);
  const tab = useWorkspaceStore((s) => s.openTabs.find((item) => item.path === docPath));
  const registry = usePlugins();

  const font = useEditorStore((s) => s.font);
  const fontSize = useEditorStore((s) => s.fontSize);
  const highlightTheme = useEditorStore((s) => s.highlightTheme);

  const [tocItems, setTocItems] = useState<TocItem[]>([]);
  const [formatBar, setFormatBar] = useState<{ top: number; bottom: number; left: number } | null>(null);
  const [tableBar, setTableBar] = useState<{ top: number; left: number } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; docPath: string } | null>(null);
  const [insertPrompt, setInsertPrompt] = useState<InsertPromptState | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findMatches, setFindMatches] = useState<TextMatch[]>([]);
  const [findActiveIdx, setFindActiveIdx] = useState(0);
  const [docRev, setDocRev] = useState(0);

  const activeCtxMenu = ctxMenu?.docPath === docPath ? ctxMenu : null;
  const activeInsertPrompt = insertPrompt?.docPath === docPath ? insertPrompt : null;

  const isSyncingExternalRef = useRef(false);
  const hasUserEditedRef = useRef(false);
  const wasCleanOnLoadRef = useRef(true);
  const cleanDocRef = useRef<ProseMirrorNode | null>(null);
  const cleanSavedContentRef = useRef<string | null>(null);
  const lineEndingRef = useRef<LineEnding>('\n');
  const lastFlushedMdRef = useRef<string | null>(null);
  const loadedDocPathRef = useRef<string | null>(null);
  const pendingEditRef = useRef<{ path: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const docPathRef = useRef(docPath);
  const onTocChangeRef = useRef(onTocChange);
  const onActiveIdChangeRef = useRef(onActiveIdChange);

  useEffect(() => { onTocChangeRef.current = onTocChange; }, [onTocChange]);
  useEffect(() => { onActiveIdChangeRef.current = onActiveIdChange; }, [onActiveIdChange]);

  const convertCtx = useMemo(
    () => ({ docPath, workspaceRoot: workspaceRoot ?? null, resolveLocalImages: true }),
    [docPath, workspaceRoot],
  );
  const convertCtxRef = useRef(convertCtx);
  useEffect(() => { convertCtxRef.current = convertCtx; }, [convertCtx]);

  const editorRef = useRef<Editor | null>(null);

  const flushPendingEdit = useCallback(
    (targetEditor?: Editor | null): string => {
      const target = targetEditor ?? editorRef.current;
      const pending = pendingEditRef.current;
      if (pending) {
        clearTimeout(pending.timer);
        pendingEditRef.current = null;
      }
      const currentPath = pending?.path ?? docPathRef.current;
      if (!target) {
        return useWorkspaceStore.getState().openTabs.find((x) => x.path === currentPath)?.content ?? '';
      }
      const md = applyLineEnding(tiptapDocToMarkdown(target.getJSON()), lineEndingRef.current);
      if (hasUserEditedRef.current || pending) {
        lastFlushedMdRef.current = md;
        updateContent(currentPath, md);
      }
      return md;
    },
    [updateContent],
  );

  const syncToc = useCallback((target: Editor) => {
    const items = extractTocFromTiptapDoc(target.getJSON());
    setTocItems(items);
    onTocChangeRef.current?.(items);
  }, []);

  const updateOverlays = useCallback((target: Editor) => {
    const { from, to, empty } = target.state.selection;
    if (!empty && from !== to && target.isFocused) {
      try {
        const coords = target.view.coordsAtPos(from);
        setFormatBar({ top: coords.top, bottom: coords.bottom, left: coords.left });
      } catch {
        setFormatBar(null);
      }
    } else {
      setFormatBar(null);
    }

    if (target.isActive('table') && target.isFocused) {
      try {
        const domInfo = target.view.domAtPos(from);
        const baseEl = domInfo.node instanceof HTMLElement ? domInfo.node : domInfo.node.parentElement;
        const tableEl = baseEl?.closest('table');
        if (tableEl) {
          const rect = tableEl.getBoundingClientRect();
          setTableBar({
            top: Math.max(52, rect.top - 36),
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 400)),
          });
          return;
        }
      } catch {
        // ignore table positioning error
      }
    }
    setTableBar(null);
  }, []);

  const initialDoc = useMemo(() => {
    return markdownToTiptapDoc(tab?.content ?? '', convertCtx);
    // 仅在文档路径切换时重新生成初始文档，避免每次输入触发重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docPath]);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          codeBlock: false,
          trailingNode: false,
          link: {
            openOnClick: false,
            autolink: true,
            isAllowedUri: (url) => isSafeLinkHref(url),
            shouldAutoLink: (url) => isSafeLinkHref(url),
          },
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Table.configure({ resizable: false }),
        TableRow,
        AlignedTableHeader,
        AlignedTableCell,
        RichImage,
        RichCodeBlock,
        RawMarkdownNode,
        TocBlockNode,
        FindHighlightExtension,
        RichShortcuts,
        Placeholder.configure({ placeholder: t('editor.placeholder') }),
      ],
      content: initialDoc,
      editorProps: {
        handleClick: (_view, _pos, event) => {
          if (!(event.ctrlKey || event.metaKey)) return false;
          const anchor = (event.target as HTMLElement | null)?.closest('a[href]');
          const href = anchor?.getAttribute('href');
          if (href && isSafeLinkHref(href) && /^(https?:|mailto:|tel:)/i.test(href)) {
            event.preventDefault();
            window.open(href, '_blank', 'noopener,noreferrer');
            return true;
          }
          return false;
        },
        handlePaste: (_view, event) => {
          const items = event.clipboardData?.items;
          if (!items) return false;
          return Array.from(items).some((item) => item.type.startsWith('image/'));
        },
        handleDrop: (_view, event) => {
          const files = event.dataTransfer?.files;
          if (!files) return false;
          return Array.from(files).some((file) => file.type.startsWith('image/'));
        },
      },
      onUpdate: ({ editor: ed, transaction }) => {
        setDocRev((r) => r + 1);
        if (isSyncingExternalRef.current) return;
        const isHistoryTx = isHistoryTransaction(transaction);
        if (transaction.getMeta('addToHistory') === false && !isHistoryTx) {
          if (!hasUserEditedRef.current) {
            cleanDocRef.current = ed.state.doc;
          }
          return;
        }
        const activePath = docPathRef.current;
        // 用户撤回至打开/保存时的干净文档基线（且 savedContent 未被期间的异步写盘推进）→ 恢复原始原文并清掉脏状态
        if (wasCleanOnLoadRef.current && cleanDocRef.current && ed.state.doc.eq(cleanDocRef.current)) {
          const activeTab = useWorkspaceStore.getState().openTabs.find((x) => x.path === activePath);
          if (activeTab && !activeTab.isUntitled && activeTab.savedContent === cleanSavedContentRef.current) {
            if (pendingEditRef.current) {
              clearTimeout(pendingEditRef.current.timer);
              pendingEditRef.current = null;
            }
            hasUserEditedRef.current = false;
            lastFlushedMdRef.current = activeTab.savedContent;
            updateContent(activePath, activeTab.savedContent);
            syncToc(ed);
            updateOverlays(ed);
            return;
          }
          // 若期间已有异步保存推进了 savedContent，则旧基线失效，继续走正常标脏流程
          cleanDocRef.current = null;
          cleanSavedContentRef.current = null;
          wasCleanOnLoadRef.current = false;
        }
        hasUserEditedRef.current = true;
        markDirty(activePath);
        if (pendingEditRef.current) clearTimeout(pendingEditRef.current.timer);
        pendingEditRef.current = {
          path: activePath,
          timer: setTimeout(() => {
            pendingEditRef.current = null;
            const md = applyLineEnding(tiptapDocToMarkdown(ed.getJSON()), lineEndingRef.current);
            lastFlushedMdRef.current = md;
            updateContent(activePath, md);
          }, EDIT_DEBOUNCE_MS),
        };
        syncToc(ed);
        updateOverlays(ed);
      },
      onSelectionUpdate: ({ editor: ed }) => updateOverlays(ed),
      onBlur: ({ editor: ed }) => {
        flushPendingEdit(ed);
        setFormatBar(null);
      },
    },
    [docPath],
  );

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // 文档路径切换前 flush 旧文档；新文档装载与外部内容变更同步（不误标脏）
  useEffect(() => {
    docPathRef.current = docPath;
    return () => {
      setCtxMenu(null);
      setInsertPrompt(null);
      flushPendingEdit(editor);
    };
  }, [docPath, editor, flushPendingEdit]);

  useEffect(() => {
    if (!editor || tab?.content === undefined) return;
    if (loadedDocPathRef.current !== docPath) {
      loadedDocPathRef.current = docPath;
      lastFlushedMdRef.current = tab.content;
      hasUserEditedRef.current = false;
      wasCleanOnLoadRef.current = !tab.isDirty;
      cleanDocRef.current = !tab.isDirty ? editor.state.doc : null;
      cleanSavedContentRef.current = !tab.isDirty ? tab.savedContent : null;
      lineEndingRef.current = detectLineEnding(tab.savedContent || tab.content);
      const raf = requestAnimationFrame(() => syncToc(editor));
      return () => cancelAnimationFrame(raf);
    }
    // 保存落盘后标签变为干净态，同步刷新干净基线；若写盘期间继续编辑导致 savedContent 推进但当前仍脏/有 pending，立即使旧基线失效
    if (!tab.isDirty && !pendingEditRef.current && tab.content === lastFlushedMdRef.current) {
      cleanDocRef.current = editor.state.doc;
      cleanSavedContentRef.current = tab.savedContent;
      wasCleanOnLoadRef.current = true;
      hasUserEditedRef.current = false;
      lineEndingRef.current = detectLineEnding(tab.savedContent || tab.content);
      return;
    }
    if (cleanSavedContentRef.current !== null && tab.savedContent !== cleanSavedContentRef.current) {
      cleanDocRef.current = null;
      cleanSavedContentRef.current = null;
      wasCleanOnLoadRef.current = false;
    }
    if (tab.content === lastFlushedMdRef.current) return;
    lastFlushedMdRef.current = tab.content;
    hasUserEditedRef.current = false;
    wasCleanOnLoadRef.current = !tab.isDirty;
    lineEndingRef.current = detectLineEnding(tab.savedContent || tab.content);
    isSyncingExternalRef.current = true;
    try {
      editor.commands.setContent(markdownToTiptapDoc(tab.content, convertCtxRef.current), {
        emitUpdate: false,
      });
      cleanDocRef.current = !tab.isDirty ? editor.state.doc : null;
      cleanSavedContentRef.current = !tab.isDirty ? tab.savedContent : null;
    } finally {
      isSyncingExternalRef.current = false;
    }
    const raf = requestAnimationFrame(() => syncToc(editor));
    return () => cancelAnimationFrame(raf);
  }, [docPath, editor, syncToc, tab?.content, tab?.isDirty, tab?.savedContent]);

  // 图片拖入/粘贴后直接插入可编辑内联 Image 节点
  const onInsertImageMarkdown = useCallback(
    (markdown: string) => {
      if (!editor) return;
      const match = markdown.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (!match) {
        const { from, to } = editor.state.selection;
        editor.view.dispatch(editor.state.tr.insertText(markdown, from, to));
        return;
      }
      const [, alt, rawSrc] = match;
      const src = toDisplayImageSrc(rawSrc, convertCtxRef.current);
      if (!src) return;
      editor
        .chain()
        .focus()
        .setImage({ src, rawSrc, alt } as unknown as { src: string; alt?: string })
        .run();
    },
    [editor],
  );

  useImageHandler({ docPath, containerRef, onInsertAtCursor: onInsertImageMarkdown });

  const scrollToHeading = useCallback((id: string, index: number) => {
    const headings = containerRef.current?.querySelectorAll<HTMLElement>(
      '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6',
    );
    const target = headings?.[index];
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onActiveIdChangeRef.current?.(id);
    }
  }, []);

  const scrollToLine = useCallback(
    (line: number, query?: string) => {
      const scroller = containerRef.current;
      const pm = scroller?.querySelector<HTMLElement>('.ProseMirror');
      if (!scroller || !pm) return;

      const currentMd =
        hasUserEditedRef.current || pendingEditRef.current
          ? tiptapDocToMarkdown(editor?.getJSON() ?? { type: 'doc' })
          : (useWorkspaceStore.getState().openTabs.find((x) => x.path === docPath)?.content ?? '');

      const trimmedQuery = query?.trim() ?? '';
      const mapped = findBlockIndexForSourceLine(currentMd, line, trimmedQuery || undefined);
      if (mapped && editor) {
        const doc = editor.state.doc;
        const idx = Math.max(0, Math.min(mapped.blockIndex, doc.childCount - 1));
        let blockStart = 0;
        for (let i = 0; i < idx; i++) {
          blockStart += doc.child(i).nodeSize;
        }
        const targetNode = doc.child(idx);
        const blockEnd = blockStart + targetNode.nodeSize;
        const textMatch = trimmedQuery
          ? (findMatchInRange(doc, blockStart, blockEnd, trimmedQuery, mapped.occurrenceInBlock) ??
            (mapped.snippet ? findMatchInRange(doc, blockStart, blockEnd, mapped.snippet, 0) : null))
          : (mapped.snippet ? findMatchInRange(doc, blockStart, blockEnd, mapped.snippet, 0) : null);
        if (textMatch) {
          editor.view.dispatch(
            editor.state.tr
              .setSelection(TextSelection.create(doc, textMatch.from, textMatch.to))
              .scrollIntoView(),
          );
          try {
            const coords = editor.view.coordsAtPos(textMatch.from);
            const scrollerRect = scroller.getBoundingClientRect();
            const targetTop =
              scroller.scrollTop + (coords.top - scrollerRect.top) - scroller.clientHeight / 2;
            scroller.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
          } catch {
            // fallback to block scroll below
          }
          const blockEl = pm.children[idx] as HTMLElement | undefined;
          if (blockEl) {
            blockEl.classList.add('wysiwyg-line-highlight');
            window.setTimeout(() => blockEl.classList.remove('wysiwyg-line-highlight'), 900);
          }
          return;
        }

        const blockEl = pm.children[idx] as HTMLElement | undefined;
        if (blockEl) {
          blockEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          blockEl.classList.add('wysiwyg-line-highlight');
          window.setTimeout(() => blockEl.classList.remove('wysiwyg-line-highlight'), 900);
          return;
        }
      }

      if (query && editor) {
        const fallbackMatches = findDocMatches(editor, query.trim());
        if (fallbackMatches.length > 0) {
          const m = fallbackMatches[0];
          const domInfo = editor.view.domAtPos(m.from);
          const el = domInfo.node instanceof HTMLElement ? domInfo.node : domInfo.node.parentElement;
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el?.classList.add('wysiwyg-line-highlight');
          window.setTimeout(() => el?.classList.remove('wysiwyg-line-highlight'), 900);
          return;
        }
      }

      const totalLines = Math.max(1, currentMd.split('\n').length);
      const ratio = Math.max(0, Math.min(1, (line - 1) / totalLines));
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTo({ top: ratio * maxScroll, behavior: 'smooth' });
    },
    [docPath, editor],
  );

  const openInsertPrompt = useCallback(
    (kind: 'link' | 'image') => {
      if (!editor) return;
      const { from, to } = editor.state.selection;
      const rect = containerRef.current?.getBoundingClientRect();
      let left = (rect?.left ?? 0) + 24;
      let top = (rect?.top ?? 0) + 24;
      try {
        const coords = editor.view.coordsAtPos(from);
        left = coords.left;
        top = coords.bottom + 6;
      } catch {
        // 坐标计算失败时退回容器左上角
      }
      setFormatBar(null);
      setCtxMenu(null);
      setInsertPrompt({
        kind,
        docPath,
        url: kind === 'link' ? 'https://' : '',
        left: Math.max(8, Math.min(left, window.innerWidth - 360)),
        top: Math.max(8, Math.min(top, window.innerHeight - 64)),
        from,
        to,
      });
    },
    [docPath, editor],
  );

  const confirmInsertPrompt = useCallback(() => {
    if (!editor || !activeInsertPrompt) return;
    const url = activeInsertPrompt.url.trim();
    if (activeInsertPrompt.kind === 'link') {
      if (!isSafeLinkHref(url)) return;
      if (activeInsertPrompt.from !== activeInsertPrompt.to) {
        editor
          .chain()
          .focus()
          .setTextSelection({ from: activeInsertPrompt.from, to: activeInsertPrompt.to })
          .setLink({ href: url })
          .run();
      } else {
        editor
          .chain()
          .focus()
          .setTextSelection(activeInsertPrompt.from)
          .insertContent({
            type: 'text',
            text: url,
            marks: [{ type: 'link', attrs: { href: url } }],
          })
          .run();
      }
    } else {
      const src = toDisplayImageSrc(url, convertCtxRef.current);
      if (!src) return;
      const alt =
        activeInsertPrompt.from !== activeInsertPrompt.to
          ? editor.state.doc.textBetween(activeInsertPrompt.from, activeInsertPrompt.to, ' ')
          : '';
      editor
        .chain()
        .focus()
        .setTextSelection({ from: activeInsertPrompt.from, to: activeInsertPrompt.to })
        .setImage({ src, rawSrc: url, alt } as unknown as { src: string; alt?: string })
        .run();
    }
    setInsertPrompt(null);
  }, [editor, activeInsertPrompt]);

  const insertPromptOpen = activeInsertPrompt !== null;
  const insertPromptKind = activeInsertPrompt?.kind ?? null;

  useEffect(() => {
    if (!insertPromptOpen) return;
    const raf = requestAnimationFrame(() => {
      insertPromptInputRef.current?.focus();
      insertPromptInputRef.current?.select();
    });
    return () => cancelAnimationFrame(raf);
  }, [insertPromptKind, insertPromptOpen]);

  useEffect(() => {
    if (!insertPromptOpen) return;
    const handler = (e: MouseEvent) => {
      const target = e.target;
      if (
        insertPromptRef.current &&
        target instanceof Element &&
        !insertPromptRef.current.contains(target)
      ) {
        setInsertPrompt(null);
      }
    };
    const raf = requestAnimationFrame(() => document.addEventListener('mousedown', handler));
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', handler);
    };
  }, [insertPromptOpen]);

  // 注册统一活动编辑器适配器
  useEffect(() => {
    if (!editor) return;
    const adapter: ActiveEditorAdapter = {
      kind: 'wysiwyg',
      docPath,
      getMarkdown: () => {
        if (hasUserEditedRef.current || pendingEditRef.current) {
          return flushPendingEdit(editor);
        }
        return useWorkspaceStore.getState().openTabs.find((x) => x.path === docPath)?.content ?? '';
      },
      focus: () => editor.commands.focus(),
      undo: () => editor.commands.undo(),
      redo: () => editor.commands.redo(),
      insertText: (text: string) => {
        editor.commands.focus();
        const { from, to } = editor.state.selection;
        editor.view.dispatch(editor.state.tr.insertText(text, from, to));
      },
      format: {
        setHeading: (level) => editor.chain().focus().toggleHeading({ level }).run(),
        toggleBold: () => editor.chain().focus().toggleBold().run(),
        toggleItalic: () => editor.chain().focus().toggleItalic().run(),
        toggleStrike: () => editor.chain().focus().toggleStrike().run(),
        toggleInlineCode: () => editor.chain().focus().toggleCode().run(),
        insertCodeBlock: (language) => {
          const lang = (language ?? '').trim();
          return editor
            .chain()
            .focus()
            .setCodeBlock({ language: lang })
            .run();
        },
        insertLink: (url, text) => {
          if (url === undefined) {
            openInsertPrompt('link');
            return true;
          }
          const href = url.trim();
          if (!isSafeLinkHref(href)) return false;
          const { from, to } = editor.state.selection;
          if (from !== to && text === undefined) {
            return editor.chain().focus().setLink({ href }).run();
          }
          const label = text || href;
          return editor
            .chain()
            .focus()
            .insertContent({
              type: 'text',
              text: label,
              marks: [{ type: 'link', attrs: { href } }],
            })
            .run();
        },
        insertImage: (url, alt) => {
          if (url === undefined) {
            openInsertPrompt('image');
            return true;
          }
          const rawUrl = url.trim();
          const src = toDisplayImageSrc(rawUrl, convertCtxRef.current);
          if (!src) return false;
          return editor
            .chain()
            .focus()
            .setImage({ src, rawSrc: rawUrl, alt: alt ?? '' } as unknown as { src: string; alt?: string })
            .run();
        },
        toggleBulletList: () => editor.chain().focus().toggleBulletList().run(),
        toggleOrderedList: () => editor.chain().focus().toggleOrderedList().run(),
        toggleTaskList: () => editor.chain().focus().toggleTaskList().run(),
        toggleBlockquote: () => editor.chain().focus().toggleBlockquote().run(),
        insertHorizontalRule: () => editor.chain().focus().setHorizontalRule().run(),
      } satisfies EditorFormatActions,
      getSelectedText: () => {
        const { from, to } = editor.state.selection;
        return from === to ? '' : editor.state.doc.textBetween(from, to, '\n');
      },
      deleteSelection: () => editor.chain().focus().deleteSelection().run(),
      selectAll: () => {
        editor.chain().focus().selectAll().run();
      },
      scrollToHeading,
      scrollToLine,
    };

    registerActiveEditorAdapter(adapter);
    return () => unregisterActiveEditorAdapter(adapter);
  }, [docPath, editor, flushPendingEdit, openInsertPrompt, scrollToHeading, scrollToLine]);

  const scrollMatchIntoView = useCallback((target: Editor, match: TextMatch | undefined) => {
    if (!match) return;
    try {
      const domInfo = target.view.domAtPos(match.from);
      const el = domInfo.node instanceof HTMLElement ? domInfo.node : domInfo.node.parentElement;
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      // ignore invalid DOM position
    }
  }, []);

  const openFindBar = useCallback(
    (withReplace: boolean) => {
      if (editor) {
        const { from, to } = editor.state.selection;
        if (from !== to) {
          const selText = editor.state.doc.textBetween(from, to, ' ').trim();
          if (selText && !selText.includes('\n')) setFindQuery(selText);
        }
      }
      setFindOpen(true);
      if (withReplace) setShowReplace(true);
      requestAnimationFrame(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      });
    },
    [editor],
  );

  const closeFindBar = useCallback(() => {
    setFindOpen(false);
    setFindMatches([]);
    if (editor) {
      editor.view.dispatch(editor.state.tr.setMeta(findHighlightPluginKey, { matches: [], activeIdx: 0 }));
      editor.commands.focus();
    }
  }, [editor]);

  // 同步文档内查找匹配高亮
  useEffect(() => {
    if (!editor) return;
    if (!findOpen) {
      editor.view.dispatch(editor.state.tr.setMeta(findHighlightPluginKey, { matches: [], activeIdx: 0 }));
      return;
    }
    const matches = findDocMatches(editor, findQuery);
    const clampedIdx = matches.length > 0 ? Math.min(findActiveIdx, matches.length - 1) : 0;
    const raf = requestAnimationFrame(() => {
      setFindMatches(matches);
      if (clampedIdx !== findActiveIdx) setFindActiveIdx(clampedIdx);
    });
    editor.view.dispatch(
      editor.state.tr.setMeta(findHighlightPluginKey, { matches, activeIdx: clampedIdx }),
    );
    return () => cancelAnimationFrame(raf);
  }, [docRev, editor, findActiveIdx, findOpen, findQuery]);

  const stepFindMatch = useCallback(
    (delta: 1 | -1) => {
      if (!editor || findMatches.length === 0) return;
      const nextIdx = (findActiveIdx + delta + findMatches.length) % findMatches.length;
      setFindActiveIdx(nextIdx);
      scrollMatchIntoView(editor, findMatches[nextIdx]);
    },
    [editor, findActiveIdx, findMatches, scrollMatchIntoView],
  );

  const replaceCurrentMatch = useCallback(() => {
    if (!editor || findMatches.length === 0) return;
    const idx = Math.min(findActiveIdx, findMatches.length - 1);
    const m = findMatches[idx];
    editor.view.dispatch(editor.state.tr.insertText(replaceQuery, m.from, m.to));
  }, [editor, findActiveIdx, findMatches, replaceQuery]);

  const replaceAllMatches = useCallback(() => {
    if (!editor || findMatches.length === 0) return;
    const tr = editor.state.tr;
    for (let i = findMatches.length - 1; i >= 0; i--) {
      const m = findMatches[i];
      tr.insertText(replaceQuery, m.from, m.to);
    }
    editor.view.dispatch(tr);
  }, [editor, findMatches, replaceQuery]);

  // 搜索跳转、文档内查找/替换快捷键（Ctrl+F / Ctrl+H）与保存
  useEffect(() => {
    const onGotoLine = (e: Event) => {
      const detail = (e as CustomEvent<{ line?: number; query?: string; path?: string }>).detail;
      if (!detail?.line) return;
      if (detail.path && normalizePath(detail.path) !== normalizePath(docPath)) return;
      scrollToLine(detail.line, detail.query);
    };
    const onOpenFindEvent = (e: Event) => {
      const replace = Boolean((e as CustomEvent<{ replace?: boolean }>).detail?.replace);
      openFindBar(replace);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        flushPendingEdit();
        void saveActiveTab();
      } else if (key === 'f') {
        e.preventDefault();
        openFindBar(false);
      } else if (key === 'h') {
        e.preventDefault();
        openFindBar(true);
      }
    };
    const unsubMenuSave = window.electronAPI?.onMenuSave(() => {
      flushPendingEdit();
      void saveActiveTab();
    });

    window.addEventListener('editor:goto-line', onGotoLine);
    window.addEventListener('wysiwyg:open-find', onOpenFindEvent);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('editor:goto-line', onGotoLine);
      window.removeEventListener('wysiwyg:open-find', onOpenFindEvent);
      window.removeEventListener('keydown', onKeyDown);
      unsubMenuSave?.();
    };
  }, [docPath, flushPendingEdit, openFindBar, scrollToLine]);

  // 滚动容器：隐藏浮层 + 活跃标题追踪
  useEffect(() => {
    const rootEl = containerRef.current;
    if (!rootEl) return;

    let raf = 0;
    const updateActiveHeading = () => {
      const headings = rootEl.querySelectorAll<HTMLElement>(
        '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6',
      );
      if (headings.length === 0 || tocItems.length === 0) {
        onActiveIdChangeRef.current?.(null);
        return;
      }
      const rootTop = rootEl.getBoundingClientRect().top;
      const markerY = rootEl.scrollTop + 12;
      let activeIdx = 0;
      headings.forEach((h, idx) => {
        const headingTop = h.getBoundingClientRect().top - rootTop + rootEl.scrollTop;
        if (headingTop <= markerY) activeIdx = idx;
      });
      if (rootEl.scrollTop + rootEl.clientHeight >= rootEl.scrollHeight - 2) {
        activeIdx = Math.min(headings.length - 1, tocItems.length - 1);
      }
      onActiveIdChangeRef.current?.(tocItems[activeIdx]?.id ?? null);
    };

    const onScroll = () => {
      setFormatBar(null);
      setTableBar(null);
      setCtxMenu(null);
      setInsertPrompt(null);
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(updateActiveHeading);
    };

    raf = requestAnimationFrame(updateActiveHeading);
    rootEl.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      rootEl.removeEventListener('scroll', onScroll);
    };
  }, [tocItems]);

  // 编辑区右键菜单（全部由外置插件注册）
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea')) return;
      const items = registry.getContextMenuItems();
      if (items.length === 0) return;
      e.preventDefault();
      setFormatBar(null);
      setInsertPrompt(null);
      setCtxMenu({ x: e.clientX, y: e.clientY, docPath });
    };
    el.addEventListener('contextmenu', handler);
    return () => el.removeEventListener('contextmenu', handler);
  }, [docPath, registry]);

  // 双模式插件快捷键（捕获阶段优先于编辑器内置快捷键）
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.isComposing || e.keyCode === 229) return;
      if (runPluginKeybindings(e, registry.getKeybindings(), isMacPlatform())) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    el.addEventListener('keydown', handler, true);
    return () => el.removeEventListener('keydown', handler, true);
  }, [registry]);

  // 同步字体、字号与代码块高亮主题
  useInsertionEffect(() => {
    applyHighlightTheme(highlightTheme);
  }, [highlightTheme]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const fontDef = getFont(font);
    el.style.setProperty('--font-ui', fontDef.uiFont);
    el.style.setProperty('--font-mono', fontDef.monoFont);
    el.style.setProperty('--wysiwyg-font-size', `${fontSize}px`);
  }, [font, fontSize]);

  const ctxValue = useMemo<RichEditorCtxValue>(
    () => ({ tocItems, onSwitchToSource, scrollToHeading, t }),
    [onSwitchToSource, scrollToHeading, t, tocItems],
  );

  const tableActions = editor
    ? [
        { key: 'row-before', icon: <TableAddRowBeforeIcon size={13} />, title: t('table.addRowBefore'), run: () => editor.chain().focus().addRowBefore().run() },
        { key: 'row-after', icon: <TableAddRowAfterIcon size={13} />, title: t('table.addRowAfter'), run: () => editor.chain().focus().addRowAfter().run() },
        { key: 'col-before', icon: <TableAddColBeforeIcon size={13} />, title: t('table.addColBefore'), run: () => editor.chain().focus().addColumnBefore().run() },
        { key: 'col-after', icon: <TableAddColAfterIcon size={13} />, title: t('table.addColAfter'), run: () => editor.chain().focus().addColumnAfter().run() },
        null,
        { key: 'align-left', icon: <AlignLeftIcon size={13} />, title: t('table.alignLeft'), run: () => setColumnAlign(editor, 'left') },
        { key: 'align-center', icon: <AlignCenterIcon size={13} />, title: t('table.alignCenter'), run: () => setColumnAlign(editor, 'center') },
        { key: 'align-right', icon: <AlignRightIcon size={13} />, title: t('table.alignRight'), run: () => setColumnAlign(editor, 'right') },
        null,
        { key: 'del-row', icon: <TableDeleteRowIcon size={13} />, title: t('table.deleteRow'), run: () => editor.chain().focus().deleteRow().run() },
        { key: 'del-col', icon: <TableDeleteColIcon size={13} />, title: t('table.deleteCol'), run: () => editor.chain().focus().deleteColumn().run() },
        { key: 'del-table', icon: <CloseIcon size={10} />, title: t('table.deleteTable'), danger: true, run: () => editor.chain().focus().deleteTable().run() },
      ]
    : [];

  const matchCounter =
    findMatches.length > 0
      ? `${findActiveIdx + 1} / ${findMatches.length}`
      : findQuery
        ? t('find.noMatches')
        : '0 / 0';

  const ctxItems = activeCtxMenu ? registry.getContextMenuItems() : [];

  // 双击末尾非段落块（表格/代码块/列表等）下方的空白画布时，按需追加空段落以便继续写作
  const handleContainerDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.button !== 0 || !editor) return;
      const scroller = containerRef.current;
      const pm = scroller?.querySelector<HTMLElement>('.ProseMirror');
      if (!pm) return;
      if (e.target !== scroller && e.target !== pm && e.target !== pm.parentElement) return;
      const lastEl = pm.lastElementChild as HTMLElement | null;
      if (!lastEl) return;
      const lastBottom = lastEl.getBoundingClientRect().bottom;
      if (e.clientY <= lastBottom + 8) return;
      const lastNode = editor.state.doc.lastChild;
      if (!lastNode || lastNode.type.name === 'paragraph') return;
      const paragraphType = editor.state.schema.nodes.paragraph;
      if (!paragraphType) return;
      e.preventDefault();
      const endPos = editor.state.doc.content.size;
      const tr = editor.state.tr.insert(endPos, paragraphType.create());
      tr.setSelection(TextSelection.create(tr.doc, endPos + 1));
      editor.view.dispatch(tr.scrollIntoView());
      editor.commands.focus();
    },
    [editor],
  );

  return (
    <RichEditorContext.Provider value={ctxValue}>
      <div className="relative h-full w-full">
        <div ref={containerRef} className="markdown-wysiwyg" onDoubleClick={handleContainerDoubleClick}>
          <datalist id="wysiwyg-code-languages">
            {COMMON_LANGUAGES.map((lang) => (
              <option key={lang} value={lang} />
            ))}
          </datalist>

          <EditorContent editor={editor} />

          {editor && tableBar && (
            <div
              className="wysiwyg-table-toolbar"
              style={{ top: tableBar.top, left: tableBar.left }}
              onMouseDown={(e) => e.preventDefault()}
            >
              {tableActions.map((act, idx) =>
                act === null ? (
                  <span key={`sep-${idx}`} className="wysiwyg-table-sep" />
                ) : (
                  <button
                    key={act.key}
                    type="button"
                    title={act.title}
                    aria-label={act.title}
                    data-danger={act.danger ? 'true' : undefined}
                    onClick={act.run}
                    className="wysiwyg-table-btn"
                  >
                    {act.icon}
                  </button>
                ),
              )}
            </div>
          )}

          {editor && formatBar && (
            <FormatToolbar
              richEditor={editor}
              validateLink={isSafeLinkHref}
              top={formatBar.top}
              bottom={formatBar.bottom}
              left={formatBar.left}
              onClose={() => setFormatBar(null)}
            />
          )}
        </div>

        {activeCtxMenu && ctxItems.length > 0 && (
          <ContextMenu
            x={activeCtxMenu.x}
            y={activeCtxMenu.y}
            items={ctxItems}
            onClose={() => setCtxMenu(null)}
          />
        )}

        {activeInsertPrompt && (
          <div
            ref={insertPromptRef}
            className="fixed z-[110] flex items-center gap-1 p-1 rounded-[var(--radius-sheet)] border"
            style={{
              left: activeInsertPrompt.left,
              top: activeInsertPrompt.top,
              background: 'var(--bg-elevated)',
              borderColor: 'var(--border-hairline)',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            <input
              ref={insertPromptInputRef}
              type="text"
              value={activeInsertPrompt.url}
              onChange={(e) => setInsertPrompt((prev) => (prev ? { ...prev, url: e.target.value } : prev))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  confirmInsertPrompt();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setInsertPrompt(null);
                  editor?.commands.focus();
                }
              }}
              placeholder={
                activeInsertPrompt.kind === 'link'
                  ? t('insert.linkPlaceholder')
                  : t('insert.imagePlaceholder')
              }
              aria-label={
                activeInsertPrompt.kind === 'link'
                  ? t('insert.linkAriaLabel')
                  : t('insert.imageAriaLabel')
              }
              className="w-56 px-2 py-1 rounded-[var(--radius-micro)] text-xs outline-none border"
              style={{
                background: 'var(--bg-base)',
                color: 'var(--text-primary)',
                borderColor: 'var(--accent)',
              }}
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={confirmInsertPrompt}
              title={t('insert.confirm')}
              aria-label={t('insert.confirm')}
              className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors"
              style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <CheckIcon size={12} />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setInsertPrompt(null);
                editor?.commands.focus();
              }}
              title={t('insert.cancel')}
              aria-label={t('insert.cancel')}
              className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <CloseIcon size={10} />
            </button>
          </div>
        )}

        {findOpen && (
          <div className="wysiwyg-find-bar">
            <div className="flex items-center gap-1">
              <button
                type="button"
                title={t('find.toggleReplace')}
                aria-label={t('find.toggleReplace')}
                onClick={() => setShowReplace((prev) => !prev)}
                className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronDownIcon size={12} rotated={!showReplace} />
              </button>
              <input
                ref={findInputRef}
                type="text"
                value={findQuery}
                onChange={(e) => {
                  setFindQuery(e.target.value);
                  setFindActiveIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    stepFindMatch(e.shiftKey ? -1 : 1);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    closeFindBar();
                  }
                }}
                placeholder={t('find.placeholder')}
                aria-label={t('find.placeholder')}
                className="flex-1 min-w-0 px-2 py-1 text-xs rounded-[var(--radius-micro)] border outline-none"
                style={{
                  background: 'var(--bg-base)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
              <span className="text-[11px] shrink-0 tabular-nums px-1" style={{ color: 'var(--text-dim)' }}>
                {matchCounter}
              </span>
              <button
                type="button"
                title={t('find.previous')}
                aria-label={t('find.previous')}
                disabled={findMatches.length === 0}
                onClick={() => stepFindMatch(-1)}
                className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors enabled:hover:bg-[var(--bg-hover)] disabled:opacity-35"
              >
                <ArrowUpIcon size={12} />
              </button>
              <button
                type="button"
                title={t('find.next')}
                aria-label={t('find.next')}
                disabled={findMatches.length === 0}
                onClick={() => stepFindMatch(1)}
                className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors enabled:hover:bg-[var(--bg-hover)] disabled:opacity-35"
              >
                <ArrowDownIcon size={12} />
              </button>
              <button
                type="button"
                title={t('find.close')}
                aria-label={t('find.close')}
                onClick={closeFindBar}
                className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <CloseIcon size={10} />
              </button>
            </div>

            {showReplace && (
              <div className="flex items-center gap-1.5 mt-1.5 pl-7">
                <input
                  type="text"
                  value={replaceQuery}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      replaceCurrentMatch();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      closeFindBar();
                    }
                  }}
                  placeholder={t('find.replacePlaceholder')}
                  aria-label={t('find.replacePlaceholder')}
                  className="flex-1 min-w-0 px-2 py-1 text-xs rounded-[var(--radius-micro)] border outline-none"
                  style={{
                    background: 'var(--bg-base)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={replaceCurrentMatch}
                  className="px-2 py-1 rounded-[var(--radius-micro)] text-xs font-medium shrink-0 transition-colors enabled:hover:bg-[var(--bg-hover)] disabled:opacity-35"
                  style={{ border: '1px solid var(--border-hairline)', color: 'var(--text-primary)' }}
                >
                  {t('find.replaceOne')}
                </button>
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={replaceAllMatches}
                  className="px-2 py-1 rounded-[var(--radius-micro)] text-xs font-medium shrink-0 transition-colors enabled:hover:opacity-90 disabled:opacity-35"
                  style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  {t('find.replaceAll')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </RichEditorContext.Provider>
  );
}

export default MarkdownRichEditor;
