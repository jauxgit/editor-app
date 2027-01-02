import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { highlightSelectionMatches, openSearchPanel, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  crosshairCursor,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { warmEditorTheme, warmSyntaxHighlight } from '../../lib/cm6Theme';
import { removeActiveEditorView, setActiveEditorView } from '../../lib/commands';
import {
  applyLineEnding,
  computeInlineWrap,
  detectLineEnding,
  mapOffsetAfterPrefixToggle,
  normalizeToLf,
  registerActiveEditorAdapter,
  toggleLinePrefixText,
  unregisterActiveEditorAdapter,
  type ActiveEditorAdapter,
  type EditorFormatActions,
  type HeadingLevel,
  type LineEnding,
} from '../../lib/editorAdapter';
import { getFont } from '../../lib/editorFonts';
import { extractFenceLanguages } from '../../lib/markdown';
import { PluginRegistry, usePlugins } from '../../lib/pluginRegistry';
import { isSafeImageSrc, isSafeLinkHref } from '../../lib/urlSafety';
import { saveActiveTab } from '../../lib/workspaceActions';
import { imageInlinePlugin } from '../../plugins/builtin/imagePlugin';
import { useEditorStore } from '../../stores/editorStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { ContextMenu, type ContextMenuItem } from '../ContextMenu';
import { FormatToolbar } from './FormatToolbar';
import { useImageHandler } from './ImageDropHandler';

/** 构建编辑区右键菜单（全部由外置插件注册） */
function buildEditorContextMenu(registry: PluginRegistry): ContextMenuItem[] {
  return registry.getContextMenuItems();
}

const themeCompartment = new Compartment();
const pluginExtensionsCompartment = new Compartment();
/** docChanged 后合并高频按键再写入 store 的防抖窗口 */
const EDIT_DEBOUNCE_MS = 120;
/** 已注册的图片内联插件根目录（避免每次挂载重复 unregister/register 触发 version 跳变） */
let lastImagePluginRoot: string | null | undefined = undefined;

/** 语言支持 + 插件扩展（装入 Compartment，可原地热更新） */
function buildPluginExtensions(docPath: string, registry: PluginRegistry): Extension[] {
  const fileLang = registry.getFileLanguage(docPath);
  return [
    fileLang ??
      markdown({
        base: markdownLanguage,
        codeLanguages: registry.getCodeParser(),
      }),
    ...registry.getAllExtensions(),
    keymap.of(
      registry.getKeybindings().map((binding) => ({
        key: binding.key,
        run: () => binding.run() !== false,
      })),
    ),
  ];
}

function wrapSelection(view: EditorView, before: string, after: string): boolean {
  const { from, to } = view.state.selection.main;
  const result = computeInlineWrap(view.state.doc.toString(), from, to, before, after);
  view.dispatch({
    changes: { from: result.replaceFrom, to: result.replaceTo, insert: result.insert },
    selection: { anchor: result.selectionAnchor, head: result.selectionHead },
  });
  view.focus();
  return true;
}

function setLineHeading(view: EditorView, level: HeadingLevel): boolean {
  const sel = view.state.selection.main;
  const line = view.state.doc.lineAt(sel.from);
  const match = /^(#{1,6})[ \t]+/.exec(line.text);
  const oldLength = match ? match[0].length : 0;
  const oldLevel = match ? match[1].length : 0;
  const prefix = oldLevel === level ? '' : `${'#'.repeat(level)} `;
  const mapOffset = (offset: number) => {
    const relative = Math.max(0, offset - line.from - oldLength);
    return line.from + prefix.length + relative;
  };
  view.dispatch({
    changes: { from: line.from, to: line.from + oldLength, insert: prefix },
    selection: { anchor: mapOffset(sel.from), head: mapOffset(sel.to) },
  });
  view.focus();
  return true;
}

function insertFencedCodeBlock(view: EditorView, language?: string): boolean {
  const { from, to } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const leading = from > line.from && line.text.trim().length > 0 ? '\n' : '';
  const lang = (language ?? '').replace(/[\r\n`]/g, '').trim();
  const selected = view.state.sliceDoc(from, to);
  const block = `${leading}\`\`\`${lang}\n${selected}\n\`\`\`\n`;
  const contentStart = from + leading.length + 3 + lang.length + 1;
  view.dispatch({
    changes: { from, to, insert: block },
    selection: selected
      ? { anchor: contentStart, head: contentStart + selected.length }
      : { anchor: contentStart },
  });
  view.focus();
  return true;
}

function insertMarkdownLink(view: EditorView, rawUrl?: string, text?: string): boolean {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const label = text ?? selected;
  if (rawUrl !== undefined) {
    const url = rawUrl.trim();
    if (!isSafeLinkHref(url)) return false;
    const insert = `[${label}](${url})`;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
    });
    view.focus();
    return true;
  }
  const insert = `[${label}](url)`;
  const placeholderStart = from + 1 + label.length + 2;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: placeholderStart, head: placeholderStart + 3 },
  });
  view.focus();
  return true;
}

function insertMarkdownImage(view: EditorView, rawUrl?: string, alt?: string): boolean {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const label = alt ?? selected;
  if (rawUrl !== undefined) {
    const url = rawUrl.trim();
    if (!isSafeImageSrc(url)) return false;
    const insert = `![${label}](${url})`;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
    });
    view.focus();
    return true;
  }
  const insert = `![${label}](url)`;
  const placeholderStart = from + 2 + label.length + 2;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: placeholderStart, head: placeholderStart + 3 },
  });
  view.focus();
  return true;
}

function toggleLinePrefix(
  view: EditorView,
  prefix: string,
  matcher: RegExp,
): boolean {
  const sel = view.state.selection.main;
  const doc = view.state.doc;
  const startLine = doc.lineAt(sel.from);
  const endLineNumber =
    sel.to > sel.from && doc.lineAt(sel.to).from === sel.to
      ? doc.lineAt(sel.to).number - 1
      : doc.lineAt(sel.to).number;
  const endLine = doc.line(Math.max(startLine.number, endLineNumber));
  const blockFrom = startLine.from;
  const blockTo = endLine.to;
  const oldLines: { from: number; to: number }[] = [];
  const edits: { removedLength: number; insertedLength: number }[] = [];
  const nextLines: string[] = [];
  for (let lineNo = startLine.number; lineNo <= endLine.number; lineNo++) {
    const line = doc.line(lineNo);
    const toggled = toggleLinePrefixText(line.text, prefix, matcher);
    oldLines.push({ from: line.from, to: line.to });
    edits.push({
      removedLength: toggled.removedLength,
      insertedLength: toggled.insertedLength,
    });
    nextLines.push(toggled.text);
  }
  const cumulativeShifts: number[] = [];
  let cumulative = 0;
  for (const edit of edits) {
    cumulativeShifts.push(cumulative);
    cumulative += edit.insertedLength - edit.removedLength;
  }
  const mapPos = (pos: number): number => {
    let idx = 0;
    while (idx < oldLines.length - 1 && pos > oldLines[idx].to) idx++;
    const oldLine = oldLines[idx];
    const edit = edits[idx];
    const offsetInLine = Math.min(pos, oldLine.to) - oldLine.from;
    return (
      oldLine.from +
      cumulativeShifts[idx] +
      mapOffsetAfterPrefixToggle(offsetInLine, edit.removedLength, edit.insertedLength)
    );
  };
  const nextText = nextLines.join('\n');
  view.dispatch({
    changes: { from: blockFrom, to: blockTo, insert: nextText },
    selection: { anchor: mapPos(sel.from), head: mapPos(sel.to) },
  });
  view.focus();
  return true;
}

interface Props {
  docPath: string;
  onScrollChange?: (ratio: number) => void;
  scrollToRatioRef?: MutableRefObject<((ratio: number) => void) | null>;
}

export function EditorWrapper({ docPath, onScrollChange, scrollToRatioRef }: Props) {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const isSyncingFromExternalRef = useRef(false);
  const syncReleaseRafRef = useRef<number | null>(null);
  const updateContent = useWorkspaceStore((s) => s.updateContent);
  const markDirty = useWorkspaceStore((s) => s.markDirty);
  const root = useWorkspaceStore((s) => s.root);
  const tab = useWorkspaceStore((s) => s.openTabs.find((t) => t.path === docPath));
  const theme = useEditorStore((s) => s.theme);
  const font = useEditorStore((s) => s.font);
  const fontSize = useEditorStore((s) => s.fontSize);
  const setFontSize = useEditorStore((s) => s.setFontSize);
  const registry = usePlugins();
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; view: EditorView } | null>(null);
  const [formatBar, setFormatBar] = useState<{ top: number; bottom: number; left: number; view: EditorView } | null>(null);
  const pendingEditRef = useRef<{ path: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const isApplyingExternalRef = useRef(false);
  const hasUserEditedRef = useRef(false);
  const lineEndingRef = useRef<LineEnding>('\n');
  const lastSyncedContentRef = useRef<string | null>(null);

  // 将尚未落入 store 的防抖编辑立即同步（切换文档 / 失焦 / 卸载 / 保存前）
  const flushPendingEdit = useCallback(
    (view?: EditorView | null): string | null => {
      const pending = pendingEditRef.current;
      if (!pending) return null;
      clearTimeout(pending.timer);
      pendingEditRef.current = null;
      const target = view ?? viewRef.current;
      if (!target) return null;
      const next = applyLineEnding(target.state.doc.toString(), lineEndingRef.current);
      lastSyncedContentRef.current = next;
      updateContent(pending.path, next);
      return next;
    },
    [updateContent],
  );

  // 在光标位置插入文本
  const onInsertAtCursor = useCallback((text: string) => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch(view.state.replaceSelection(text));
    view.focus();
  }, []);

  // 图片拖入/粘贴处理
  useImageHandler({ docPath, containerRef: editorRef, onInsertAtCursor });

  // 动态注册/更新图片内联渲染插件（依赖 workspace root）
  useEffect(() => {
    const id = 'core.image-render';
    if (registry.has(id) && lastImagePluginRoot === root) return;
    if (registry.has(id)) registry.unregister(id);
    registry.register(imageInlinePlugin(root));
    lastImagePluginRoot = root;
  }, [root, registry]);

  // 按需加载代码语言：打开代码文件或 Markdown 围栏语言时再动态 import 语言包
  useEffect(() => {
    const timer = setTimeout(() => {
      if (registry.hasFileLanguageLoader(docPath)) {
        void registry.ensureFileLanguage(docPath);
        return;
      }
      const langs = extractFenceLanguages(tab?.content ?? '');
      if (langs.length > 0) void registry.ensureCodeLanguages(langs);
    }, 60);
    return () => clearTimeout(timer);
  }, [docPath, tab?.content, registry, registry.version]);

  // 初始化 CodeMirror
  useEffect(() => {
    if (!editorRef.current || !tab) return;

    if (viewRef.current) {
      viewRef.current.destroy();
    }

    const extensions = [
      lineNumbers(),
      EditorView.lineWrapping,
      highlightActiveLine(),
      highlightSpecialChars(),
      highlightSelectionMatches(),
      drawSelection(),
      rectangularSelection(),
      crosshairCursor(),
      history(),
      closeBrackets(),
      warmSyntaxHighlight,
      keymap.of([
        ...markdownKeymap,
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        { key: 'Mod-h', run: openSearchPanel },
        ...closeBracketsKeymap,
        indentWithTab,
        // Markdown 格式化快捷键
        {
          key: 'Mod-b',
          run: (view) => {
            const { from, to } = view.state.selection.main;
            if (from === to) return false;
            const text = view.state.sliceDoc(from, to);
            view.dispatch({
              changes: { from, to, insert: `**${text}**` },
              selection: { anchor: from + 2, head: from + 2 + text.length },
            });
            return true;
          },
        },
        {
          key: 'Mod-i',
          run: (view) => {
            const { from, to } = view.state.selection.main;
            if (from === to) return false;
            const text = view.state.sliceDoc(from, to);
            view.dispatch({
              changes: { from, to, insert: `*${text}*` },
              selection: { anchor: from + 1, head: from + 1 + text.length },
            });
            return true;
          },
        },
      ]),
      // 语言支持 + 插件扩展 / 主题放入 Compartment，可在不重建 EditorView 的前提下热更新
      pluginExtensionsCompartment.of(buildPluginExtensions(docPath, registry)),
      themeCompartment.of(warmEditorTheme),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !isApplyingExternalRef.current) {
          hasUserEditedRef.current = true;
          markDirty(docPath);
          if (pendingEditRef.current) clearTimeout(pendingEditRef.current.timer);
          const view = update.view;
          pendingEditRef.current = {
            path: docPath,
            timer: setTimeout(() => {
              pendingEditRef.current = null;
              const next = applyLineEnding(view.state.doc.toString(), lineEndingRef.current);
              lastSyncedContentRef.current = next;
              updateContent(docPath, next);
            }, EDIT_DEBOUNCE_MS),
          };
        }
        // 检测选区变化 → 显示/隐藏格式化工具栏
        if (update.selectionSet) {
          const sel = update.state.selection.main;
          // 仅在编辑器有焦点且选区非空时显示工具栏
          if (!sel.empty && sel.from !== sel.to && update.view.hasFocus) {
            // 计算选区位置（取选区起始处）
            try {
              const view = update.view;
              const coords = view.coordsAtPos(sel.from);
              if (coords) {
                setFormatBar({
                  top: coords.top,
                  bottom: coords.bottom,
                  left: coords.left,
                  view,
                });
              }
            } catch {
              // 坐标计算可能失败，忽略
            }
          } else {
            setFormatBar(null);
          }
        }
      }),
      EditorView.domEventHandlers({
        blur: (_event, view) => {
          flushPendingEdit(view);
          return false;
        },
      }),
    ];

    hasUserEditedRef.current = false;
    lineEndingRef.current = detectLineEnding(tab.savedContent || tab.content);
    lastSyncedContentRef.current = tab.content;

    const state = EditorState.create({
      doc: tab.content,
      extensions,
    });

    const view = new EditorView({
      state,
      parent: editorRef.current,
    });

    viewRef.current = view;
    setActiveEditorView(view);

    const adapter: ActiveEditorAdapter = {
      kind: 'cm6',
      docPath,
      getMarkdown: () => {
        if (pendingEditRef.current) {
          const flushed = flushPendingEdit(view);
          if (flushed !== null) return flushed;
        }
        if (hasUserEditedRef.current) {
          const next = applyLineEnding(view.state.doc.toString(), lineEndingRef.current);
          lastSyncedContentRef.current = next;
          return next;
        }
        return (
          useWorkspaceStore.getState().openTabs.find((x) => x.path === docPath)?.content ??
          applyLineEnding(view.state.doc.toString(), lineEndingRef.current)
        );
      },
      focus: () => view.focus(),
      undo: () => undo(view),
      redo: () => redo(view),
      insertText: (text) => {
        view.dispatch(view.state.replaceSelection(text));
        view.focus();
      },
      format: {
        setHeading: (level) => setLineHeading(view, level),
        toggleBold: () => wrapSelection(view, '**', '**'),
        toggleItalic: () => wrapSelection(view, '*', '*'),
        toggleStrike: () => wrapSelection(view, '~~', '~~'),
        toggleInlineCode: () => wrapSelection(view, '`', '`'),
        insertCodeBlock: (language) => insertFencedCodeBlock(view, language),
        insertLink: (url, text) => insertMarkdownLink(view, url, text),
        insertImage: (url, alt) => insertMarkdownImage(view, url, alt),
        toggleBulletList: () => toggleLinePrefix(view, '- ', /^- /),
        toggleOrderedList: () => toggleLinePrefix(view, '1. ', /^\d+\.\s/),
        toggleTaskList: () => toggleLinePrefix(view, '- [ ] ', /^- \[[ xX]\] /),
        toggleBlockquote: () => toggleLinePrefix(view, '> ', /^> /),
        insertHorizontalRule: () => {
          const { from, to } = view.state.selection.main;
          const insert = '\n---\n';
          view.dispatch({
            changes: { from, to, insert },
            selection: { anchor: from + insert.length },
          });
          view.focus();
          return true;
        },
      } satisfies EditorFormatActions,
      getSelectedText: () => {
        const { from, to } = view.state.selection.main;
        return view.state.sliceDoc(from, to);
      },
      deleteSelection: () => {
        const sel = view.state.selection.main;
        if (sel.empty) return false;
        view.dispatch(view.state.replaceSelection(''));
        view.focus();
        return true;
      },
      selectAll: () => {
        view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
        view.focus();
      },
      scrollToHeading: (_id, index) => {
        const doc = view.state.doc;
        let targetLine = 1;
        let seen = 0;
        let fence = '';
        for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
          const text = doc.line(lineNo).text;
          const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(text);
          if (fence) {
            if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) {
              fence = '';
            }
            continue;
          }
          if (fenceMatch) {
            fence = fenceMatch[1];
            continue;
          }
          if (/^ {0,3}#{1,6}[ \t]/.test(text)) {
            if (seen === index) {
              targetLine = lineNo;
              break;
            }
            seen++;
          }
        }
        const line = doc.line(Math.max(1, Math.min(targetLine, doc.lines)));
        view.dispatch({
          selection: { anchor: line.from, head: line.from + line.text.length },
          scrollIntoView: true,
        });
        view.focus();
      },
      scrollToLine: (line, query) => {
        const doc = view.state.doc;
        const clamped = Math.max(1, Math.min(Math.round(line) || 1, doc.lines));
        let anchor = doc.line(clamped).from;
        let head = anchor;
        if (query) {
          const full = doc.toString();
          let hit = full.indexOf(query, anchor);
          if (hit < 0) hit = full.indexOf(query);
          if (hit >= 0) {
            anchor = hit;
            head = hit + query.length;
          }
        }
        view.dispatch({ selection: { anchor, head }, scrollIntoView: true });
        view.focus();
      },
    };
    registerActiveEditorAdapter(adapter);

    return () => {
      flushPendingEdit(view);
      unregisterActiveEditorAdapter(adapter);
      removeActiveEditorView(view);
      view.destroy();
      if (viewRef.current === view) viewRef.current = null;
    };
  }, [docPath]);

  // 主题变更 → 原地热更新主题 Compartment（保留撤销栈、光标与选区）
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: themeCompartment.reconfigure(warmEditorTheme) });
  }, [theme]);

  // 插件启用/禁用或插件变更 → 原地热更新语言支持与插件扩展
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: pluginExtensionsCompartment.reconfigure(buildPluginExtensions(docPath, registry)),
    });
  }, [docPath, registry.version]);

  // 保存落盘后刷新干净基线（与外部内容同步拆分，避免首字 markDirty 触发重刷吞掉用户输入）
  useEffect(() => {
    if (!tab || tab.isDirty || pendingEditRef.current) return;
    hasUserEditedRef.current = false;
    lineEndingRef.current = detectLineEnding(tab.savedContent || tab.content);
  }, [tab?.isDirty, tab?.savedContent]);

  // 同步外部内容变更到编辑器（仅响应 tab.content 真正来自外部的变化）
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !tab || tab.content === undefined) return;
    if (pendingEditRef.current || tab.content === lastSyncedContentRef.current) return;
    lastSyncedContentRef.current = tab.content;
    const current = view.state.doc.toString();
    const incomingLf = normalizeToLf(tab.content);
    if (incomingLf !== current) {
      // 外部同步不视为用户编辑，避免误标脏
      lineEndingRef.current = detectLineEnding(tab.savedContent || tab.content);
      hasUserEditedRef.current = false;
      isApplyingExternalRef.current = true;
      try {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: incomingLf },
        });
      } finally {
        isApplyingExternalRef.current = false;
      }
    }
  }, [tab?.content]);

  // 注册 Electron 菜单保存事件 → 统一走 workspaceActions
  useEffect(() => {
    if (!window.electronAPI) return;
    const unsubscribe = window.electronAPI.onMenuSave(() => {
      flushPendingEdit();
      void saveActiveTab();
    });
    return () => {
      unsubscribe?.();
    };
  }, [flushPendingEdit]);

  // Ctrl+S 保存
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        flushPendingEdit();
        void saveActiveTab();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [flushPendingEdit]);

  // 滚动位置同步：scroll 事件上报（不再每帧 rAF 轮询）
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const scroller = view.scrollDOM;

    const onScroll = () => {
      setFormatBar((prev) => (prev ? null : prev));
      if (isSyncingFromExternalRef.current) return;
      if (!onScrollChange) return;
      const max = scroller.scrollHeight - scroller.clientHeight;
      if (max > 0) onScrollChange(scroller.scrollTop / max);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [onScrollChange, docPath]);

  // 暴露设置滚动比例的回调（供父级双向滚动同步使用，带防回环锁）
  useEffect(() => {
    if (!scrollToRatioRef) return;
    scrollToRatioRef.current = (ratio: number) => {
      const view = viewRef.current;
      if (!view) return;
      const scroller = view.scrollDOM;
      const max = scroller.scrollHeight - scroller.clientHeight;
      if (max <= 0) return;
      const clamped = Math.max(0, Math.min(1, ratio));
      isSyncingFromExternalRef.current = true;
      scroller.scrollTop = clamped * max;
      if (syncReleaseRafRef.current !== null) {
        cancelAnimationFrame(syncReleaseRafRef.current);
      }
      syncReleaseRafRef.current = requestAnimationFrame(() => {
        isSyncingFromExternalRef.current = false;
        syncReleaseRafRef.current = null;
      });
    };
    return () => {
      if (scrollToRatioRef.current) scrollToRatioRef.current = null;
      if (syncReleaseRafRef.current !== null) {
        cancelAnimationFrame(syncReleaseRafRef.current);
        syncReleaseRafRef.current = null;
      }
      isSyncingFromExternalRef.current = false;
    };
  }, [scrollToRatioRef, docPath]);

  // 切换字体时直接应用到编辑器 DOM（使用 !important 覆盖 CM6 内部样式）
  // 依赖项与 init effect 保持一致，确保 EditorView 重建后重新应用字体 + 字号
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const def = getFont(font);
    if (!def) return;
    const fontVal = def.monoFont;
    view.dom.style.setProperty('font-family', fontVal, 'important');
    if (view.contentDOM) {
      view.contentDOM.style.setProperty('font-family', fontVal, 'important');
    }
    view.dom.style.setProperty('font-size', `${fontSize}px`, 'important');
    if (view.contentDOM) {
      view.contentDOM.style.setProperty('font-size', `${fontSize}px`, 'important');
    }
  }, [font, docPath, fontSize]);

  // 监听图片双击事件
  useEffect(() => {
    const handler = (e: Event) => {
      const { path } = (e as CustomEvent).detail;
      // 在 Electron 中，发送到主进程以系统查看器打开
      if (window.electronAPI && path) {
        // 使用 openExternal 之类的 API（此处简化处理）
        console.log('Open image externally:', path);
      }
    };
    window.addEventListener('image:dblclick', handler);
    return () => window.removeEventListener('image:dblclick', handler);
  }, []);

  // 跳转到指定行（由全局搜索等功能触发）
  useEffect(() => {
    const handler = (e: Event) => {
      const { line } = (e as CustomEvent).detail;
      const view = viewRef.current;
      if (!view || !line) return;
      const pos = view.state.doc.line(line);
      view.dispatch({
        selection: { anchor: pos.from },
        scrollIntoView: true,
      });
      view.focus();
    };
    window.addEventListener('editor:goto-line', handler);
    return () => window.removeEventListener('editor:goto-line', handler);
  }, []);

  // 编辑区右键菜单
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const handler = (e: MouseEvent) => {
      const view = viewRef.current;
      if (!view) return;
      // 没有外置插件菜单项时放行系统/浏览器原生菜单
      const items = buildEditorContextMenu(registry);
      if (items.length === 0) return;
      e.preventDefault();
      setCtxMenu({ x: e.clientX, y: e.clientY, view });
    };
    el.addEventListener('contextmenu', handler);
    return () => el.removeEventListener('contextmenu', handler);
  }, [registry]);

  // Ctrl + 鼠标滚轮 → 调整字号
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const el = view.scrollDOM;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const dir = e.deltaY > 0 ? -1 : 1;
      const step = e.shiftKey ? 2 : 1;
      const next = Math.max(10, Math.min(24, fontSize + dir * step));
      if (next !== fontSize) setFontSize(next);
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, [fontSize, setFontSize, docPath]);

  // 构建 MD 语法插入 + 插件右键菜单项
  const editorCtxItems: ContextMenuItem[] = ctxMenu ? buildEditorContextMenu(registry) : [];

  return (
    <>
      <div ref={editorRef} className="h-full w-full" />
      {ctxMenu && editorCtxItems.length > 0 && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={editorCtxItems}
          onClose={() => setCtxMenu(null)}
        />
      )}
      {formatBar && (
        <FormatToolbar
          view={formatBar.view}
          top={formatBar.top}
          bottom={formatBar.bottom}
          left={formatBar.left}
          onClose={() => setFormatBar(null)}
        />
      )}
    </>
  );
}
