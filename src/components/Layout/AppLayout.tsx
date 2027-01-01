import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { commands } from '../../lib/commands';
import { getActiveEditorAdapter, isMarkdownFile, type TocItem } from '../../lib/editorAdapter';
import { editorFonts } from '../../lib/editorFonts';
import { editorThemes, getTheme } from '../../lib/editorThemes';
import { highlightThemes } from '../../lib/highlightThemes';
import { formatShortcut, useT } from '../../lib/i18n';
import { countWordsFast } from '../../lib/markdown';
import { usePlugins } from '../../lib/pluginRegistry';
import {
  activateNextTab,
  closeActiveTab,
  closeTabWithConfirm,
  confirmCloseAllTabs,
  createNewDocument,
  openFileFromDialog,
  openFolderFromDialog,
  saveActiveTab,
} from '../../lib/workspaceActions';
import { useEditorStore } from '../../stores/editorStore';
import { useToastStore } from '../../stores/toastStore';
import type { TabInfo } from '../../stores/workspaceStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { CloseIcon, CodeIcon, SearchIcon, SidebarToggleIcon, Svg, ViewModeIcon } from '../Common/Icons';
import { EditorWrapper } from '../Editor/EditorWrapper';
import { FileTree } from '../FileTree/FileTree';
import { TocView } from '../FileTree/TocView';
import { HomePage } from '../Home/HomePage';
import { TitleBar } from './TitleBar';

const MarkdownRichEditor = lazy(() => import('../Editor/MarkdownRichEditor'));
const CommandPalette = lazy(() => import('./CommandPalette'));
const PluginManager = lazy(() => import('../Settings/PluginManager'));
const SettingsDialog = lazy(() => import('../Settings/SettingsDialog'));
const AboutDialog = lazy(() => import('../Settings/AboutDialog'));
const SearchPanel = lazy(() =>
  import('../Search/SearchPanel').then((m) => ({ default: m.SearchPanel })),
);

const VIEW_MODES = ['wysiwyg', 'source'] as const;
const IMAGE_DROP_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const TOOLBAR_ICON_BTN_CLASS =
  'flex items-center justify-center w-7 h-7 rounded-md text-xs transition-all duration-150 shrink-0 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]';

function countLinesFast(text: string): number {
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

function useLazyModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const open = useCallback(() => {
    setEverOpened(true);
    setIsOpen(true);
  }, []);
  const close = useCallback(() => setIsOpen(false), []);
  return { isOpen, everOpened, setIsOpen, setEverOpened, open, close };
}

function syncActiveAdapterToStore() {
  const ws = useWorkspaceStore.getState();
  const current = ws.openTabs.find((item) => item.path === ws.activeTabPath);
  if (!current) return;
  const adapter = getActiveEditorAdapter(current.path);
  if (!adapter) return;
  const md = adapter.getMarkdown();
  if (md !== current.content) {
    ws.updateContent(current.path, md);
  }
}

/** 注册所有命令面板命令（保留在轻量 AppLayout 侧，确保 CommandPalette 懒加载前快捷键与命令可用） */
function useRegisterCommands() {
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const toggleViewMode = useEditorStore((s) => s.toggleViewMode);
  const toggleFileTree = useEditorStore((s) => s.toggleFileTree);
  const setTheme = useEditorStore((s) => s.setTheme);
  const setHighlightTheme = useEditorStore((s) => s.setHighlightTheme);
  const setFont = useEditorStore((s) => s.setFont);
  const fontSize = useEditorStore((s) => s.fontSize);
  const setFontSize = useEditorStore((s) => s.setFontSize);
  const autoSave = useEditorStore((s) => s.autoSave);
  const setAutoSave = useEditorStore((s) => s.setAutoSave);
  const setLanguage = useEditorStore((s) => s.setLanguage);
  const language = useEditorStore((s) => s.language);
  const tabs = useWorkspaceStore((s) => s.openTabs);
  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);
  const t = useT();
  const registry = usePlugins();
  const registryVersion = registry.version;

  useEffect(() => {
    const hasActiveTab = Boolean(activeTabPath);
    const multipleTabs = tabs.length > 1;
    const catFile = t('cmd.category.file');
    const catTabs = t('cmd.category.tabs');
    const catSettings = t('cmd.category.settings');
    const catEditor = t('cmd.category.editor');
    const catView = t('cmd.category.view');
    const catLang = t('cmd.category.language');
    const catHighlight = t('cmd.category.highlight');
    const cmd = (
      id: string,
      label: string,
      category: string,
      keywords: string[],
      action: () => void,
      extra?: { shortcut?: string; disabledReason?: string | null },
    ) => ({ id, label, category, keywords, action, ...extra });

    commands.clear();
    commands.registerAll([
      cmd('plugins.manager', t('cmd.plugins.manager'), t('cmd.category.plugins'), ['extension', 'addon'], () => window.dispatchEvent(new CustomEvent('open-plugin-manager'))),
      cmd('settings.open', t('cmd.settings.open'), catSettings, ['preferences', 'options'], () => window.dispatchEvent(new CustomEvent('open-settings')), { shortcut: 'Ctrl+,' }),
      cmd('file.new', t('cmd.file.new'), catFile, ['create', 'document', 'untitled'], () => createNewDocument(), { shortcut: 'Ctrl+N' }),
      cmd('file.open', t('cmd.file.open'), catFile, ['load', 'recent'], () => openFileFromDialog(), { shortcut: 'Ctrl+O' }),
      cmd('file.open-folder', t('cmd.file.openFolder'), catFile, ['workspace', 'directory'], () => openFolderFromDialog(), { shortcut: 'Ctrl+Shift+O' }),
      cmd('file.save', t('cmd.file.save'), catFile, ['write'], () => saveActiveTab(), { shortcut: 'Ctrl+S', disabledReason: hasActiveTab ? null : t('cmd.disabled.noActiveFile') }),
      cmd('file.close-tab', t('cmd.file.closeTab'), catFile, ['tab'], () => closeActiveTab(), { shortcut: 'Ctrl+W', disabledReason: hasActiveTab ? null : t('cmd.disabled.noActiveFile') }),
      cmd('tabs.next', t('cmd.tabs.next'), catTabs, ['switch'], () => { activateNextTab(1); }, { shortcut: 'Ctrl+Tab', disabledReason: multipleTabs ? null : t('cmd.disabled.needMultipleTabs') }),
      cmd('tabs.previous', t('cmd.tabs.previous'), catTabs, ['switch'], () => { activateNextTab(-1); }, { shortcut: 'Ctrl+Shift+Tab', disabledReason: multipleTabs ? null : t('cmd.disabled.needMultipleTabs') }),
      cmd('settings.toggle-auto-save', autoSave ? t('cmd.settings.autoSaveOff') : t('cmd.settings.autoSaveOn'), catSettings, ['autosave', 'save'], () => setAutoSave(!autoSave)),
      cmd('editor.font-size.increase', t('cmd.editor.increaseFontSize'), catEditor, ['zoom', 'bigger'], () => setFontSize(Math.min(24, fontSize + 1)), { shortcut: 'Ctrl++' }),
      cmd('editor.font-size.decrease', t('cmd.editor.decreaseFontSize'), catEditor, ['zoom', 'smaller'], () => setFontSize(Math.max(10, fontSize - 1)), { shortcut: 'Ctrl+-' }),
      cmd('editor.font-size.reset', t('cmd.editor.resetFontSize'), catEditor, ['zoom', 'default'], () => setFontSize(14)),
      cmd('view.wysiwyg', t('cmd.view.wysiwyg'), catView, ['rich', 'wysiwyg', 'markdown', 'preview'], () => { syncActiveAdapterToStore(); setViewMode('wysiwyg'); }),
      cmd('view.source', t('cmd.view.source'), catView, ['edit', 'markdown', 'source'], () => { syncActiveAdapterToStore(); setViewMode('source'); }),
      cmd('view.toggle-mode', t('cmd.view.toggleMode'), catView, ['switch', 'wysiwyg', 'source'], () => { syncActiveAdapterToStore(); toggleViewMode(); }, { shortcut: 'Ctrl+/' }),
      cmd('view.toggle-file-tree', t('cmd.view.toggleFileTree'), catView, ['sidebar', 'explorer'], toggleFileTree),
      cmd('view.search', t('cmd.view.search'), catView, ['find', 'grep'], () => window.dispatchEvent(new CustomEvent('toggle-search-panel')), { shortcut: 'Ctrl+Shift+F' }),
      ...editorThemes.map((et) => cmd(`theme.editor.${et.id}`, t(`editorTheme.${et.id}`), t('cmd.category.editorTheme'), ['theme', et.id], () => setTheme(et.id))),
      ...editorFonts.map((f) => cmd(`font.${f.id}`, t(`editorFont.${f.id}`), t('cmd.category.font'), ['font', f.id], () => setFont(f.id))),
      ...highlightThemes.map((ht) => cmd(`theme.highlight.${ht.id}`, `${catHighlight}: ${t(`theme.${ht.id}`)}`, catHighlight, ['syntax', 'highlight', ht.id], () => setHighlightTheme(ht.id))),
      cmd('language.en', `${catLang}: ${t('language.en')}`, catLang, ['english', 'locale'], () => setLanguage('en')),
      cmd('language.zh', `${catLang}: ${t('language.zh')}`, catLang, ['chinese', 'locale'], () => setLanguage('zh')),
      ...registry.getAllCommands(),
    ]);
  }, [activeTabPath, autoSave, fontSize, language, registry, registryVersion, setAutoSave, setFont, setFontSize, setHighlightTheme, setLanguage, setTheme, setViewMode, t, tabs.length, toggleFileTree, toggleViewMode]);
}

function resolveDroppedPath(file: File | null | undefined): string {
  if (!file) return '';
  const fromBridge = window.electronAPI?.getPathForFile?.(file);
  return fromBridge || (file as unknown as { path?: string }).path || '';
}

function inferDroppedDirPath(dirName: string, files?: FileList): string {
  if (!files) return '';
  for (let j = 0; j < files.length; j++) {
    const fp = resolveDroppedPath(files[j]);
    if (!fp) continue;
    const sep = fp.includes('\\') ? '\\' : '/';
    const idx = fp.indexOf(sep + dirName + sep);
    if (idx !== -1) {
      return fp.substring(0, idx + dirName.length + 1).replace(/[\\/]$/, '');
    }
  }
  return '';
}

export function AppLayout() {
  const palette = useLazyModal();
  const pluginManager = useLazyModal();
  const settings = useLazyModal();
  const about = useLazyModal();
  const search = useLazyModal();
  const [windowWidth, setWindowWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const [sidebarTab, setSidebarTab] = useState<'files' | 'outline'>('files');
  const [tocItems, setTocItems] = useState<TocItem[]>([]);
  const [activeTocId, setActiveTocId] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [dragKind, setDragKind] = useState<'file' | 'folder' | 'mixed'>('file');

  const tabBarRef = useRef<HTMLDivElement>(null);
  const t = useT();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const tabs = useWorkspaceStore((s) => s.openTabs);
  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openFile = useWorkspaceStore((s) => s.openFile);
  const setRoot = useWorkspaceStore((s) => s.setRoot);
  const root = useWorkspaceStore((s) => s.root);

  const fontSize = useEditorStore((s) => s.fontSize);
  const saveStatus = useEditorStore((s) => s.saveStatus);
  const lastSavedAt = useEditorStore((s) => s.lastSavedAt);
  const autoSave = useEditorStore((s) => s.autoSave);
  const autoSaveDelay = useEditorStore((s) => s.autoSaveDelay);
  const setSaveStatus = useEditorStore((s) => s.setSaveStatus);
  const showToast = useToastStore((s) => s.showToast);

  const viewMode = useEditorStore((s) => s.viewMode);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const toggleViewMode = useEditorStore((s) => s.toggleViewMode);
  const showFileTree = useEditorStore((s) => s.showFileTree);
  const toggleFileTree = useEditorStore((s) => s.toggleFileTree);
  const sidebarWidth = useEditorStore((s) => s.sidebarWidth);
  const setSidebarWidth = useEditorStore((s) => s.setSidebarWidth);
  const theme = useEditorStore((s) => s.theme);
  const cycleTheme = useEditorStore((s) => s.cycleTheme);
  const themeDef = getTheme(theme) || editorThemes[0];

  const togglePalette = useCallback(() => {
    palette.setIsOpen((prev) => {
      const next = !prev;
      if (next) palette.setEverOpened(true);
      return next;
    });
  }, [palette]);

  const handleCloseTab = useCallback(async (tab: TabInfo) => {
    await closeTabWithConfirm(tab);
  }, []);

  const activeTab = tabs.find((tab) => tab.path === activeTabPath);
  const rawActiveContent = activeTab?.content ?? '';
  const deferredContent = useDeferredValue(rawActiveContent);
  const isMd = isMarkdownFile(activeTab?.path, activeTab?.isUntitled);
  const effectiveMode = isMd ? (viewMode === 'source' ? 'source' : 'wysiwyg') : 'source';

  const isNarrowViewport = windowWidth < 1024;
  const maxAllowedSidebarWidth = Math.max(
    180,
    Math.min(windowWidth / 2, windowWidth - (search.isOpen ? 280 : 0) - 280),
  );
  const effectiveSidebarWidth = Math.min(sidebarWidth, maxAllowedSidebarWidth);

  const handleSwitchViewMode = useCallback(
    (mode: 'wysiwyg' | 'source') => {
      syncActiveAdapterToStore();
      setViewMode(mode);
    },
    [setViewMode],
  );

  const handleToggleViewMode = useCallback(() => {
    if (!isMd) return;
    syncActiveAdapterToStore();
    toggleViewMode();
  }, [isMd, toggleViewMode]);

  const handleToggleFileTree = useCallback(() => {
    if (!showFileTree && isNarrowViewport) search.close();
    toggleFileTree();
  }, [isNarrowViewport, search, showFileTree, toggleFileTree]);

  const handleToggleSearchPanel = useCallback(() => {
    search.setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        search.setEverOpened(true);
        if (window.innerWidth < 1024 && useEditorStore.getState().showFileTree) {
          useEditorStore.getState().toggleFileTree();
        }
      }
      return next;
    });
  }, [search]);

  const handleTabBarWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = tabBarRef.current;
    if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  }, []);

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // 窄屏（< 1024px）统一收敛侧栏与搜索面板互斥，覆盖菜单/命令面板/窗口缩放全部路径
  const prevShowFileTreeRef = useRef(showFileTree);
  const prevShowSearchRef = useRef(search.isOpen);
  const lastOpenedSideRef = useRef<'files' | 'search'>('files');

  useEffect(() => {
    const fileTreeJustOpened = showFileTree && !prevShowFileTreeRef.current;
    const searchJustOpened = search.isOpen && !prevShowSearchRef.current;
    prevShowFileTreeRef.current = showFileTree;
    prevShowSearchRef.current = search.isOpen;

    if (searchJustOpened) lastOpenedSideRef.current = 'search';
    else if (fileTreeJustOpened) lastOpenedSideRef.current = 'files';

    if (!isNarrowViewport || !(showFileTree && search.isOpen)) return;

    const raf = requestAnimationFrame(() => {
      if (searchJustOpened || (!fileTreeJustOpened && lastOpenedSideRef.current === 'search')) {
        if (useEditorStore.getState().showFileTree) {
          useEditorStore.getState().toggleFileTree();
        }
      } else {
        search.close();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [isNarrowViewport, search, showFileTree]);

  useEffect(() => {
    if (!activeTabPath || !tabBarRef.current) return;
    tabBarRef.current
      .querySelector<HTMLElement>('[data-tab-active="true"]')
      ?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeTabPath]);

  const tocClickLockUntil = useRef(0);

  const handleTocItemClick = useCallback((id: string, index: number) => {
    setActiveTocId(id);
    tocClickLockUntil.current = Date.now() + 450;
    getActiveEditorAdapter()?.scrollToHeading?.(id, index);
  }, []);

  const handleActiveTocIdChange = useCallback((id: string | null) => {
    if (Date.now() < tocClickLockUntil.current) return;
    setActiveTocId(id);
  }, []);

  useRegisterCommands();

  // 启动参数 / 恢复上次工作区：等首帧绘制后再跑，避免挡住 Home/骨架屏
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const store = useEditorStore.getState();
      const ws = useWorkspaceStore.getState();
      const args = window.electronAPI ? await window.electronAPI.getStartupArgs() : [];
      if (cancelled) return;

      if (args.length > 0) {
        for (const arg of args) {
          if (arg.type === 'file') ws.openFile(arg.path, arg.content || '');
          else if (arg.type === 'folder') ws.setRoot(arg.path);
        }
        return;
      }

      if (store.lastRootPath) ws.setRoot(store.lastRootPath);
      const lastPath = store.lastFilePath;
      if (lastPath && window.electronAPI) {
        window.electronAPI
          .readFile(lastPath)
          .then(({ content }) => {
            if (!cancelled) ws.openFile(lastPath, content);
          })
          .catch(() => useEditorStore.getState().setLastFilePath(null));
      }
    };

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        void run();
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, []);

  // 全局快捷键（绕过 CodeMirror 的按键拦截）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      const action =
        !e.shiftKey && !e.altKey && (e.key === '/' || e.code === 'Slash') ? handleToggleViewMode
        : e.shiftKey && key === 'p' ? togglePalette
        : !e.shiftKey && key === 'o' ? () => void openFileFromDialog()
        : e.shiftKey && key === 'o' ? () => void openFolderFromDialog()
        : !e.shiftKey && key === 'n' ? () => void createNewDocument()
        : e.shiftKey && key === 'f' ? handleToggleSearchPanel
        : null;
      if (action) {
        e.preventDefault();
        action();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleSearchPanel, handleToggleViewMode, togglePalette]);

  // 侧边栏右边框拖拽调整宽度
  const sidebarRef = useRef<HTMLDivElement>(null);
  const dragState = useRef<{ startX: number; startW: number } | null>(null);
  const [isBorderHover, setIsBorderHover] = useState(false);

  const handleSidebarMouseDown = useCallback(
    (e: React.MouseEvent) => {
      const rect = sidebarRef.current?.getBoundingClientRect();
      if (!rect || e.clientX < rect.right - 6) return;
      e.preventDefault();
      dragState.current = { startX: e.clientX, startW: sidebarWidth };
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      sidebarRef.current?.classList.add('sidebar-panel-dragging');
    },
    [sidebarWidth],
  );

  const handleSidebarMouseMove = useCallback((e: React.MouseEvent) => {
    const rect = sidebarRef.current?.getBoundingClientRect();
    if (rect) setIsBorderHover(e.clientX >= rect.right - 6 && e.clientX <= rect.right);
  }, []);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!dragState.current) return;
      const dx = e.clientX - dragState.current.startX;
      setSidebarWidth(Math.max(180, Math.min(dragState.current.startW + dx, window.innerWidth / 2)));
    };
    const onMouseUp = () => {
      if (!dragState.current) return;
      dragState.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      sidebarRef.current?.classList.remove('sidebar-panel-dragging');
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }, [setSidebarWidth]);

  // 自定义窗口/面板唤起事件
  useEffect(() => {
    const listeners: Array<[string, () => void]> = [
      ['open-plugin-manager', pluginManager.open],
      ['open-about', about.open],
      ['open-settings', settings.open],
      ['toggle-search-panel', handleToggleSearchPanel],
      ['sidebar:show-files', () => setSidebarTab('files')],
    ];
    for (const [ev, handler] of listeners) window.addEventListener(ev, handler);
    return () => {
      for (const [ev, handler] of listeners) window.removeEventListener(ev, handler);
    };
  }, [about.open, handleToggleSearchPanel, pluginManager.open, settings.open]);

  // 搜索跳转：若懒加载编辑器尚未挂载完成，短重试直到适配器就绪
  useEffect(() => {
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const onGotoLine = (e: Event) => {
      const detail = (e as CustomEvent<{ line?: number; query?: string; path?: string }>).detail;
      if (!detail?.line) return;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      const resolveTarget = () => useWorkspaceStore.getState().activeTabPath ?? detail.path;
      if (getActiveEditorAdapter(resolveTarget())) return;
      let attempts = 0;
      const poll = () => {
        const adapter = getActiveEditorAdapter(resolveTarget());
        if (adapter?.scrollToLine) {
          adapter.scrollToLine(detail.line!, detail.query);
          return;
        }
        if (++attempts < 15) {
          retryTimer = setTimeout(poll, 100);
        }
      };
      retryTimer = setTimeout(poll, 100);
    };
    window.addEventListener('editor:goto-line', onGotoLine);
    return () => {
      window.removeEventListener('editor:goto-line', onGotoLine);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  // 拖拽文件/文件夹到窗口
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    let dragLeaveTimer: ReturnType<typeof setTimeout> | null = null;

    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
        const entries = Array.from(e.dataTransfer.items || [])
          .filter((item) => item.kind === 'file')
          .map((item) => item.webkitGetAsEntry?.())
          .filter(Boolean);
        const hasDirectory = entries.some((entry) => entry?.isDirectory);
        const hasFile = entries.some((entry) => entry?.isFile);
        setDragKind(hasDirectory && hasFile ? 'mixed' : hasDirectory ? 'folder' : 'file');
      }
      if (dragLeaveTimer) clearTimeout(dragLeaveTimer);
      setIsDragOver(true);
    };

    const onDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null || e.relatedTarget === document) {
        dragLeaveTimer = setTimeout(() => setIsDragOver(false), 100);
      }
    };

    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      if (dragLeaveTimer) clearTimeout(dragLeaveTimer);

      const items = e.dataTransfer?.items;
      if (!items) return;

      const filePaths: string[] = [];
      const dirPaths: string[] = [];
      const seenFiles = new Set<string>();
      const seenDirs = new Set<string>();
      const addUnique = (list: string[], seen: Set<string>, p: string) => {
        if (p && !seen.has(p)) {
          seen.add(p);
          list.push(p);
        }
      };

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind !== 'file') continue;
        const entry = item.webkitGetAsEntry?.();
        const resolved = resolveDroppedPath(item.getAsFile());

        if (entry?.isDirectory) {
          addUnique(dirPaths, seenDirs, resolved || inferDroppedDirPath(entry.name, e.dataTransfer?.files));
        } else {
          addUnique(filePaths, seenFiles, resolved);
        }
      }

      if (filePaths.length === 0 && dirPaths.length === 0 && e.dataTransfer?.files) {
        for (let j = 0; j < e.dataTransfer.files.length; j++) {
          addUnique(filePaths, seenFiles, resolveDroppedPath(e.dataTransfer.files[j]));
        }
      }

      const inEditor = Boolean((e.target as HTMLElement)?.closest('.cm-editor'));
      for (const p of filePaths) {
        if (inEditor && IMAGE_DROP_EXT_RE.test(p)) continue;
        try {
          const result = await api.readFile(p);
          if (result) openFile(result.path, result.content);
        } catch {
          // 无法读取的文件跳过
        }
      }

      for (const dir of dirPaths) {
        try {
          const trusted = await api.showConfirmDialog(
            tRef.current('drag.trust.message', { folder: dir }),
            tRef.current('drag.trust.title'),
            dir,
          );
          if (trusted) setRoot(dir);
        } catch {
          // 对话框被关闭或出错时跳过
        }
      }
    };

    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragleave', onDragLeave);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('dragleave', onDragLeave);
      document.removeEventListener('drop', onDrop);
      if (dragLeaveTimer) clearTimeout(dragLeaveTimer);
    };
  }, [openFile, setRoot]);

  // 监听 Electron 事件与关闭确认
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    const unsubFileOpened = api.onFileOpened(({ path, content }) => openFile(path, content));
    const unsubFolderOpened = api.onFolderOpened(async ({ path }) => {
      const trusted = await api.showConfirmDialog(
        tRef.current('drag.trust.message', { folder: path }),
        tRef.current('drag.trust.title'),
        path,
      );
      if (trusted) setRoot(path);
    });
    const unsubMenuSave = api.onMenuSave(() => {});

    return () => {
      unsubFileOpened?.();
      unsubFolderOpened?.();
      unsubMenuSave?.();
    };
  }, [openFile, setRoot]);

  useEffect(() => {
    if (!window.electronAPI) return;
    let running = false;
    window.electronAPI.onBeforeClose(async () => {
      if (running) return false;
      running = true;
      try {
        return await confirmCloseAllTabs();
      } finally {
        running = false;
      }
    });
  }, []);

  // 延迟计算行数与字数（基于 useDeferredValue + 单遍 countWordsFast，避免大文档输入卡顿）
  const lineCount = useMemo(
    () => (activeTabPath ? countLinesFast(deferredContent) : 0),
    [activeTabPath, deferredContent],
  );
  const wordCount = useMemo(() => countWordsFast(deferredContent), [deferredContent]);

  // 自动保存：debounce 后写盘；触发时从 store 重读 path，避免 rename 竞态
  useEffect(() => {
    if (!autoSave || !window.electronAPI) return;

    const dirtyPaths = tabs
      .filter((tab) => tab.isDirty && !tab.isUntitled && tab.path && tab.content !== undefined)
      .map((tab) => tab.path);
    if (dirtyPaths.length === 0) return;

    const timers = dirtyPaths.map((scheduledPath) =>
      setTimeout(async () => {
        const latest = useWorkspaceStore.getState().openTabs.find((item) => item.path === scheduledPath);
        if (!latest || latest.isUntitled || !latest.isDirty) return;
        try {
          const writtenContent = latest.content;
          setSaveStatus('saving');
          await window.electronAPI!.writeFile(latest.path, writtenContent);
          useWorkspaceStore.getState().markClean(latest.path, writtenContent);
          const after = useWorkspaceStore.getState().openTabs.find((item) => item.path === latest.path);
          if (after && !after.isDirty) {
            showToast({ type: 'success', message: t('toast.autoSaveSuccess'), detail: latest.path, duration: 1800 });
          }
        } catch (error) {
          setSaveStatus('error');
          showToast({
            type: 'error',
            message: t('toast.autoSaveFailed'),
            detail: error instanceof Error ? error.message : String(error),
          });
        }
      }, autoSaveDelay),
    );

    return () => timers.forEach(clearTimeout);
  }, [tabs, autoSave, autoSaveDelay, t, setSaveStatus, showToast]);

  const viewModeLabels: Record<'wysiwyg' | 'source', string> = {
    wysiwyg: t('toolbar.wysiwyg'),
    source: t('toolbar.source'),
  };
  const displayedTocItems = activeTab && isMd ? tocItems : [];
  const activeModeLabel = activeTab
    ? isMd
      ? viewModeLabels[effectiveMode]
      : t('toolbar.codeFileBadge')
    : '';

  const saveStatusLabel = useMemo(() => {
    if (!autoSave) return t('status.autoSaveOff');
    if (saveStatus === 'saving') return t('status.saving');
    if (saveStatus === 'unsaved') return t('status.unsaved');
    if (saveStatus === 'error') return t('status.saveError');
    if (lastSavedAt) return t('status.savedJustNow');
    return t('status.saved');
  }, [autoSave, saveStatus, lastSavedAt, t]);

  return (
    <>
      <Suspense fallback={null}>
        {palette.everOpened && <CommandPalette isOpen={palette.isOpen} onClose={palette.close} />}
        {pluginManager.everOpened && <PluginManager isOpen={pluginManager.isOpen} onClose={pluginManager.close} />}
        {settings.everOpened && <SettingsDialog isOpen={settings.isOpen} onClose={settings.close} />}
        {about.everOpened && <AboutDialog isOpen={about.isOpen} onClose={about.close} />}
      </Suspense>

      {isDragOver && (
        <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center ring-2 ring-[var(--accent)] ring-inset drag-over-overlay">
          <div className="rounded-2xl border px-6 py-5 text-center shadow-2xl" style={{ background: 'var(--bg-elevated)', borderColor: 'var(--accent)', color: 'var(--text-primary)' }}>
            <div className="text-sm font-medium">{dragKind === 'folder' ? t('drag.dropFolder') : dragKind === 'mixed' ? t('drag.dropMixed') : t('drag.dropFile')}</div>
            <div className="mt-1 text-xs" style={{ color: 'var(--text-dim)' }}>{t('drag.dropHint')}</div>
          </div>
        </div>
      )}

      <div
        className="h-full flex flex-col"
        style={{ backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)' }}
      >
        {/* ===== Menu Bar ===== */}
        <TitleBar onOpenPalette={palette.open} onOpenPluginManager={pluginManager.open} />

        {/* ===== Toolbar ===== */}
        <div
          className="flex items-center h-10 px-3 gap-2 sm:gap-3 border-b shrink-0 select-none min-w-0 overflow-hidden"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-app)' }}
        >
          <button
            type="button"
            aria-label={t('toolbar.toggleFileTree')}
            title={t('toolbar.toggleFileTree')}
            onClick={handleToggleFileTree}
            className={TOOLBAR_ICON_BTN_CLASS}
            style={{ color: 'var(--text-secondary)' }}
          >
            <SidebarToggleIcon open={showFileTree} />
          </button>

          {/* View mode segmented control (Markdown) / Code badge */}
          {activeTab && (
            isMd ? (
              <div
                className="flex rounded-lg overflow-hidden p-0.5 shrink-0"
                style={{ border: '1px solid var(--border)', background: 'var(--bg-base)' }}
                title={formatShortcut('Ctrl+/')}
              >
                {VIEW_MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleSwitchViewMode(mode)}
                    aria-pressed={effectiveMode === mode}
                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 text-xs rounded-md transition-all duration-150 whitespace-nowrap"
                    style={{
                      color: effectiveMode === mode ? 'var(--accent-contrast)' : 'var(--text-dim)',
                      background: effectiveMode === mode ? 'var(--accent)' : 'transparent',
                      fontWeight: effectiveMode === mode ? 600 : 500,
                    }}
                  >
                    <ViewModeIcon mode={mode} />
                    <span>{viewModeLabels[mode]}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md shrink-0"
                style={{
                  border: '1px solid var(--border)',
                  background: 'var(--bg-base)',
                  color: 'var(--text-secondary)',
                }}
              >
                <CodeIcon size={12} strokeWidth={1.5} />
                <span>{t('toolbar.codeFileBadge')}</span>
              </div>
            )
          )}

          <span
            className="micro-label min-w-0 flex-1 truncate normal-case tracking-normal max-sm:hidden"
            style={{ color: 'var(--text-dim)', fontSize: '11px', fontWeight: 500, letterSpacing: '0.02em', textTransform: 'none' }}
          >
            {root || t('toolbar.noFolderOpen')}
          </span>

          <div className="ml-auto flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label={t('search.title')}
              title={t('search.title')}
              onClick={handleToggleSearchPanel}
              className={`relative flex items-center justify-center w-7 h-7 rounded-md text-xs transition-all duration-150 ${
                search.isOpen ? '' : 'hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
              style={{
                color: search.isOpen ? 'var(--accent)' : 'var(--text-secondary)',
                background: search.isOpen ? 'var(--accent-muted)' : 'transparent',
              }}
            >
              <SearchIcon />
            </button>

            <button
              type="button"
              onClick={cycleTheme}
              className={TOOLBAR_ICON_BTN_CLASS}
              style={{ color: 'var(--text-secondary)' }}
              title={t('toolbar.themeCycleTooltip', { name: t(`editorTheme.${themeDef.id}`) })}
            >
              <Svg size={14} stroke={themeDef.iconColor}>
                <path d={themeDef.iconPath} />
              </Svg>
            </button>
          </div>
        </div>

        {/* ===== Main content area ===== */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* File Tree */}
          <div
            ref={sidebarRef}
            onMouseDown={handleSidebarMouseDown}
            onMouseMove={handleSidebarMouseMove}
            onMouseLeave={() => setIsBorderHover(false)}
            className="shrink-0 min-h-0 border-r overflow-hidden sidebar-panel"
            style={{
              width: showFileTree ? `${effectiveSidebarWidth}px` : '0px',
              borderColor: 'var(--border)',
              cursor: isBorderHover ? 'col-resize' : undefined,
            }}
          >
            {showFileTree && (
              <div className="h-full min-h-0 flex flex-col">
                <div className="flex items-stretch border-b shrink-0" style={{ borderColor: 'var(--border)' }}>
                  {(['files', 'outline'] as const).map((tabKey) => {
                    const isCurrent = sidebarTab === tabKey;
                    return (
                      <button
                        key={tabKey}
                        type="button"
                        onClick={() => setSidebarTab(tabKey)}
                        className="relative flex-1 flex items-center justify-center h-8 text-xs transition-colors"
                        style={{
                          color: isCurrent ? 'var(--text-primary)' : 'var(--text-secondary)',
                          background: isCurrent ? 'var(--bg-base)' : 'transparent',
                        }}
                      >
                        {t(tabKey === 'files' ? 'sidebar.tabFiles' : 'sidebar.tabOutline')}
                        {isCurrent && (
                          <span className="absolute inset-x-0 bottom-0 h-0.5" style={{ background: 'var(--accent)' }} />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div key={sidebarTab} className="flex-1 min-h-0 overflow-hidden animate-tab-fade-in">
                  {sidebarTab === 'files' ? (
                    <FileTree />
                  ) : (
                    <TocView items={displayedTocItems} activeId={activeTocId} onItemClick={handleTocItemClick} />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Editor area */}
          <div className="flex-1 flex flex-col min-w-0" style={{ background: 'var(--bg-base)' }}>
            {tabs.length > 0 && (
              <div
                ref={tabBarRef}
                onWheel={handleTabBarWheel}
                className="flex items-end h-10 shrink-0 overflow-x-auto px-2 gap-0.5"
                style={{ background: 'var(--bg-app)' }}
              >
                {tabs.map((tab) => {
                  const isActive = tab.path === activeTabPath;
                  return (
                    <div
                      key={tab.path}
                      data-tab-active={isActive ? 'true' : undefined}
                      onClick={() => setActiveTab(tab.path)}
                      className={`group relative flex items-center gap-2 h-9 px-3.5 text-xs cursor-pointer select-none shrink-0 transition-all duration-150 rounded-t-lg ${
                        isActive ? '' : 'hover:bg-[var(--bg-hover)]'
                      }`}
                      style={{
                        color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                        background: isActive ? 'var(--bg-elevated)' : 'transparent',
                        fontWeight: isActive ? 600 : 500,
                      }}
                    >
                      {isActive && (
                        <span className="absolute inset-x-2 top-0 h-[2px] rounded-full" style={{ background: 'var(--accent)' }} />
                      )}
                      {tab.isDirty && (
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--accent)' }} />
                      )}
                      <span className="truncate max-w-36">{tab.name}</span>
                      <button
                        type="button"
                        aria-label={`${t('menu.closeTab')}: ${tab.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleCloseTab(tab);
                        }}
                        className={`flex items-center justify-center w-4 h-4 rounded transition-all text-xs leading-none hover:bg-[var(--accent-muted)] hover:text-[var(--accent)] ${
                          isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                        }`}
                        style={{ color: 'var(--text-dim)' }}
                      >
                        <CloseIcon size={10} strokeWidth={1.5} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Editor */}
            <div
              className="flex-1 flex overflow-hidden"
              style={tabs.length > 0 ? { background: 'var(--bg-elevated)' } : undefined}
            >
              {activeTab ? (
                effectiveMode === 'wysiwyg' ? (
                  <div className="flex-1 min-w-0">
                    <Suspense fallback={<div className="h-full w-full" style={{ background: 'var(--bg-elevated)' }} />}>
                      <MarkdownRichEditor
                        key={activeTab.path}
                        docPath={activeTab.path}
                        workspaceRoot={root}
                        onTocChange={setTocItems}
                        onActiveIdChange={handleActiveTocIdChange}
                        onSwitchToSource={() => handleSwitchViewMode('source')}
                      />
                    </Suspense>
                  </div>
                ) : (
                  <div className="flex-1 min-w-0">
                    <EditorWrapper docPath={activeTab.path} />
                  </div>
                )
              ) : (
                <HomePage onOpenCommandPalette={palette.open} />
              )}
            </div>
          </div>

          {/* Search Panel (right side) */}
          <div
            className="shrink-0 self-stretch min-h-0 border-l overflow-hidden"
            aria-hidden={!search.isOpen}
            inert={!search.isOpen ? true : undefined}
            style={{
              width: search.isOpen ? '280px' : '0px',
              visibility: search.isOpen ? 'visible' : 'hidden',
              borderColor: 'var(--border)',
              transition: 'width 0.2s ease, visibility 0.2s ease',
            }}
          >
            <div className="w-[280px] h-full min-h-0 flex flex-col">
              {search.everOpened && (
                <Suspense fallback={<div className="h-full w-full" style={{ background: 'var(--bg-surface)' }} />}>
                  <SearchPanel isOpen={search.isOpen} onClose={search.close} />
                </Suspense>
              )}
            </div>
          </div>
        </div>

        {/* ===== Status Bar ===== */}
        <div
          className="flex items-center h-7 px-3 sm:px-4 gap-3 sm:gap-5 select-none shrink-0 border-t min-w-0 overflow-hidden"
          style={{
            background: 'var(--bg-app)',
            borderColor: 'var(--border)',
            color: 'var(--text-dim)',
          }}
        >
          <span className="flex items-center gap-2 min-w-0 truncate whitespace-nowrap">
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                background:
                  saveStatus === 'error'
                    ? '#e05050'
                    : saveStatus === 'saving' || saveStatus === 'unsaved'
                      ? 'var(--accent)'
                      : 'var(--text-dim)',
                opacity: saveStatus === 'error' || saveStatus === 'saving' || saveStatus === 'unsaved' ? 1 : 0.5,
              }}
            />
            <span className="micro-label shrink-0" style={{ color: 'var(--text-secondary)' }}>
              {activeTab ? t('status.lines', { n: lineCount }) : t('status.noFile')}
            </span>
            {activeTab && (
              <>
                <span className="micro-label shrink-0">{t('status.words', { n: wordCount.words })}</span>
                <span className="micro-label hidden sm:inline shrink-0">{t('status.chars', { n: wordCount.chars })}</span>
              </>
            )}
          </span>

          <span className="micro-label shrink-0 whitespace-nowrap">{saveStatusLabel}</span>

          <span className="ml-auto flex items-center gap-3 sm:gap-5 shrink-0 whitespace-nowrap">
            {activeModeLabel && <span className="micro-label">{activeModeLabel}</span>}
            <span className="micro-label hidden md:inline">{t('status.utf8')}</span>
            {isMd && <span className="micro-label hidden md:inline">{t('status.markdown')}</span>}
            <span className="micro-label" style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
              {fontSize}px
            </span>
          </span>
        </div>
      </div>
    </>
  );
}
