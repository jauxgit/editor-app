import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { editorThemes, getTheme } from '../../lib/editorThemes';
import { useT } from '../../lib/i18n';
import { closeTabWithConfirm, confirmCloseAllTabs, createNewDocument, openFileFromDialog, openFolderFromDialog } from '../../lib/workspaceActions';
import { useEditorStore } from '../../stores/editorStore';
import { useToastStore } from '../../stores/toastStore';
import type { TabInfo } from '../../stores/workspaceStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { EditorWrapper } from '../Editor/EditorWrapper';
import { HomePage } from '../Home/HomePage';
import { FileTree } from '../FileTree/FileTree';
import { TocView } from '../FileTree/TocView';
import type { TocItem } from '../Preview/MarkdownPreview';
import { MarkdownPreview } from '../Preview/MarkdownPreview';
import { AboutDialog } from '../Settings/AboutDialog';
import { PluginManager } from '../Settings/PluginManager';
import { SettingsDialog } from '../Settings/SettingsDialog';
import { CommandPalette, useRegisterCommands } from './CommandPalette';
import { TitleBar } from './TitleBar';
import { SearchPanel } from '../Search/SearchPanel';

export function AppLayout() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pluginManagerOpen, setPluginManagerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [showSearchPanel, setShowSearchPanel] = useState(false);
  const [windowWidth, setWindowWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const [sidebarTab, setSidebarTab] = useState<'files' | 'outline'>('files');
  const [tocItems, setTocItems] = useState<TocItem[]>([]);
  const [activeTocId, setActiveTocId] = useState<string | null>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const editorScrollToRatioRef = useRef<((ratio: number) => void) | null>(null);
  const previewScrollToRatioRef = useRef<((ratio: number) => void) | null>(null);
  const t = useT();

  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [dragKind, setDragKind] = useState<'file' | 'folder' | 'mixed'>('file');
  const tabs = useWorkspaceStore((s) => s.openTabs);
  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const fontSize = useEditorStore((s) => s.fontSize);
  const saveStatus = useEditorStore((s) => s.saveStatus);
  const lastSavedAt = useEditorStore((s) => s.lastSavedAt);
  const autoSave = useEditorStore((s) => s.autoSave);
  const setSaveStatus = useEditorStore((s) => s.setSaveStatus);
  const showToast = useToastStore((s) => s.showToast);

  // 关闭标签确认（未保存时提示）
  const handleCloseTab = useCallback(
    async (tab: TabInfo) => {
      await closeTabWithConfirm(tab);
    },
    [],
  );
  const openFile = useWorkspaceStore((s) => s.openFile);
  const setRoot = useWorkspaceStore((s) => s.setRoot);
  const root = useWorkspaceStore((s) => s.root);

  const viewMode = useEditorStore((s) => s.viewMode);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const showFileTree = useEditorStore((s) => s.showFileTree);
  const toggleFileTree = useEditorStore((s) => s.toggleFileTree);
  const sidebarWidth = useEditorStore((s) => s.sidebarWidth);
  const setSidebarWidth = useEditorStore((s) => s.setSidebarWidth);
  const theme = useEditorStore((s) => s.theme);
  const cycleTheme = useEditorStore((s) => s.cycleTheme);
  const themeDef = getTheme(theme) || editorThemes[0];

  const activeTab = tabs.find((t) => t.path === activeTabPath);
  const activeContent = activeTab?.content;
  const isNarrowViewport = windowWidth < 1024;
  const reservedMainWidth = viewMode === 'split' ? 380 : 280;
  const maxAllowedSidebarWidth = Math.max(
    180,
    Math.min(windowWidth / 2, windowWidth - (showSearchPanel ? 280 : 0) - reservedMainWidth),
  );
  const effectiveSidebarWidth = Math.min(sidebarWidth, maxAllowedSidebarWidth);

  const handleEditorScrollChange = useCallback((ratio: number) => {
    previewScrollToRatioRef.current?.(ratio);
  }, []);

  const handlePreviewScrollChange = useCallback((ratio: number) => {
    editorScrollToRatioRef.current?.(ratio);
  }, []);

  const handleToggleFileTree = useCallback(() => {
    if (!showFileTree && isNarrowViewport) {
      setShowSearchPanel(false);
    }
    toggleFileTree();
  }, [isNarrowViewport, showFileTree, toggleFileTree]);

  const handleToggleSearchPanel = useCallback(() => {
    setShowSearchPanel((prev) => {
      const next = !prev;
      if (next && window.innerWidth < 1024 && useEditorStore.getState().showFileTree) {
        useEditorStore.getState().toggleFileTree();
      }
      return next;
    });
  }, []);

  const handleTabBarWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = tabBarRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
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
  const prevShowSearchRef = useRef(showSearchPanel);
  const lastOpenedSideRef = useRef<'files' | 'search'>('files');

  useEffect(() => {
    const fileTreeJustOpened = showFileTree && !prevShowFileTreeRef.current;
    const searchJustOpened = showSearchPanel && !prevShowSearchRef.current;
    prevShowFileTreeRef.current = showFileTree;
    prevShowSearchRef.current = showSearchPanel;

    if (searchJustOpened) lastOpenedSideRef.current = 'search';
    else if (fileTreeJustOpened) lastOpenedSideRef.current = 'files';

    if (!isNarrowViewport || !(showFileTree && showSearchPanel)) return;

    const raf = requestAnimationFrame(() => {
      if (searchJustOpened || (!fileTreeJustOpened && lastOpenedSideRef.current === 'search')) {
        if (useEditorStore.getState().showFileTree) {
          useEditorStore.getState().toggleFileTree();
        }
      } else {
        setShowSearchPanel(false);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [isNarrowViewport, showFileTree, showSearchPanel]);

  useEffect(() => {
    if (!activeTabPath || !tabBarRef.current) return;
    const activeEl = tabBarRef.current.querySelector<HTMLElement>('[data-tab-active="true"]');
    activeEl?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeTabPath]);

  const tocClickLockUntil = useRef(0);

  const handleTocItemClick = useCallback(
    (id: string) => {
      if (viewMode === 'source') return;
      // 立即高亮，并在 smooth scroll 期间锁定，避免 observer 中途覆盖
      setActiveTocId(id);
      tocClickLockUntil.current = Date.now() + 450;
      const previewEl = document.querySelector('.markdown-preview');
      const heading = previewEl?.querySelector(`#${CSS.escape(id)}`);
      if (heading) {
        heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [viewMode],
  );

  const handleActiveTocIdChange = useCallback((id: string | null) => {
    if (Date.now() < tocClickLockUntil.current) return;
    setActiveTocId(id);
  }, []);

  // Register command palette commands

  // 大纲点击 → 在预览区跳转到标题

  // 注册命令面板命令
  useRegisterCommands();

  // 启动参数 / 恢复上次工作区：等首帧绘制后再跑，避免挡住 Home/骨架屏
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const store = useEditorStore.getState();
      const ws = useWorkspaceStore.getState();

      // 优先处理启动参数（从 Explorer 双击打开的文件/文件夹）
      const args = window.electronAPI ? await window.electronAPI.getStartupArgs() : [];
      if (cancelled) return;
      if (args.length > 0) {
        for (const arg of args) {
          if (arg.type === 'file') {
            ws.openFile(arg.path, arg.content || '');
          } else if (arg.type === 'folder') {
            ws.setRoot(arg.path);
          }
        }
        return;
      }

      // 无启动参数时恢复上次记录（setRoot 会触发 FileTree listDir，放在首帧后）
      if (store.lastRootPath) {
        ws.setRoot(store.lastRootPath);
      }

      const lastPath = store.lastFilePath;
      if (lastPath && window.electronAPI) {
        window.electronAPI
          .readFile(lastPath)
          .then(({ content }) => {
            if (!cancelled) ws.openFile(lastPath, content);
          })
          .catch(() => {
            useEditorStore.getState().setLastFilePath(null);
          });
      }
    };

    // rAF 双帧 ≈ 等 React 提交 DOM 后再做 IPC/磁盘，缩短「白窗」体感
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
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void openFileFromDialog();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void openFolderFromDialog();
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void createNewDocument();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        handleToggleSearchPanel();
        return;
      }
    },
    [handleToggleSearchPanel],
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // 侧边栏右边框拖拽调整宽度
  const sidebarRef = useRef<HTMLDivElement>(null);
  const dragState = useRef<{ startX: number; startW: number } | null>(null);
  const [isBorderHover, setIsBorderHover] = useState(false);

  const handleSidebarMouseDown = useCallback(
    (e: React.MouseEvent) => {
      // 仅限右边框 6px 区域内触发拖拽
      const rect = sidebarRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (e.clientX < rect.right - 6) return;
      e.preventDefault();
      dragState.current = { startX: e.clientX, startW: sidebarWidth };
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      // 拖拽时禁用过渡，避免卡顿
      sidebarRef.current?.classList.add('sidebar-panel-dragging');
    },
    [sidebarWidth],
  );

  const handleSidebarMouseMove = useCallback((e: React.MouseEvent) => {
    const rect = sidebarRef.current?.getBoundingClientRect();
    if (!rect) return;
    const onEdge = e.clientX >= rect.right - 6 && e.clientX <= rect.right;
    setIsBorderHover(onEdge);
  }, []);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!dragState.current) return;
      const dx = e.clientX - dragState.current.startX;
      const newW = Math.max(180, Math.min(dragState.current.startW + dx, window.innerWidth / 2));
      setSidebarWidth(newW);
    };
    const onMouseUp = () => {
      if (dragState.current) {
        dragState.current = null;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        // 拖拽结束恢复过渡动画
        sidebarRef.current?.classList.remove('sidebar-panel-dragging');
      }
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }, [setSidebarWidth]);

  // 命令面板/插件管理弹窗的自定义事件
  useEffect(() => {
    const handler = () => setPluginManagerOpen(true);
    window.addEventListener('open-plugin-manager', handler);
    return () => window.removeEventListener('open-plugin-manager', handler);
  }, []);

  // About 对话框事件
  useEffect(() => {
    const handler = () => setAboutOpen(true);
    window.addEventListener('open-about', handler);
    return () => window.removeEventListener('open-about', handler);
  }, []);

  // Settings 对话框事件
  useEffect(() => {
    const handler = () => setSettingsOpen(true);
    window.addEventListener('open-settings', handler);
    return () => window.removeEventListener('open-settings', handler);
  }, []);

  // 全局搜索面板事件
  useEffect(() => {
    const handler = () => handleToggleSearchPanel();
    window.addEventListener('toggle-search-panel', handler);
    return () => window.removeEventListener('toggle-search-panel', handler);
  }, [handleToggleSearchPanel]);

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
      // 只在真正离开 document 时隐藏提示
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

      const resolveFilePath = (file: File | null | undefined): string => {
        if (!file) return '';
        const fromBridge = api.getPathForFile?.(file);
        if (fromBridge) return fromBridge;
        return (file as unknown as { path?: string }).path || '';
      };

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind !== 'file') continue;
        const entry = item.webkitGetAsEntry?.();
        const file = item.getAsFile();
        const resolved = resolveFilePath(file);

        if (entry?.isDirectory) {
          if (resolved) {
            if (!seenDirs.has(resolved)) {
              seenDirs.add(resolved);
              dirPaths.push(resolved);
            }
            continue;
          }
          // 温和兜底：当 getPathForFile 不可用时尝试从子文件路径推断目录路径
          const dirName = entry.name;
          const files = e.dataTransfer?.files;
          if (files) {
            for (let j = 0; j < files.length; j++) {
              const fp = resolveFilePath(files[j]);
              if (fp) {
                const sep = fp.includes('\\') ? '\\' : '/';
                const needle = sep + dirName + sep;
                const idx = fp.indexOf(needle);
                if (idx !== -1) {
                  const inferred = fp.substring(0, idx + dirName.length + 1).replace(/[\\/]$/, '');
                  if (!seenDirs.has(inferred)) {
                    seenDirs.add(inferred);
                    dirPaths.push(inferred);
                  }
                  break;
                }
              }
            }
          }
        } else if (resolved && !seenFiles.has(resolved)) {
          seenFiles.add(resolved);
          filePaths.push(resolved);
        }
      }

      if (filePaths.length === 0 && dirPaths.length === 0 && e.dataTransfer?.files) {
        for (let j = 0; j < e.dataTransfer.files.length; j++) {
          const fp = resolveFilePath(e.dataTransfer.files[j]);
          if (fp && !seenFiles.has(fp)) {
            seenFiles.add(fp);
            filePaths.push(fp);
          }
        }
      }

      // 检查拖放目标是否在编辑器区域内（图片由 ImageDropHandler 处理）
      const editorEl = (e.target as HTMLElement)?.closest('.cm-editor');

      // 处理文件
      for (const p of filePaths) {
        if (editorEl) {
          const ext = p.split('.').pop()?.toLowerCase();
          if (ext && ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) {
            continue; // 编辑器内的图片由 ImageDropHandler 处理
          }
        }
        try {
          const result = await api.readFile(p);
          if (result) openFile(result.path, result.content);
        } catch {
          // 无法读取的文件跳过
        }
      }

      // 处理文件夹
      for (const dir of dirPaths) {
        const msg = tRef.current('drag.trust.message', { folder: dir });
        const title = tRef.current('drag.trust.title');
        try {
          const trusted = await api.showConfirmDialog(msg, title, dir);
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

  // 监听 Electron 事件
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    const unsubFileOpened = api.onFileOpened(({ path, content }) => {
      openFile(path, content);
    });

    const unsubFolderOpened = api.onFolderOpened(async ({ path }) => {
      const msg = tRef.current('drag.trust.message', { folder: path });
      const title = tRef.current('drag.trust.title');
      const trusted = await api.showConfirmDialog(msg, title, path);
      if (trusted) setRoot(path);
    });

    const unsubMenuSave = api.onMenuSave(() => {
      // 在 EditorWrapper 中处理
    });

    return () => {
      unsubFileOpened?.();
      unsubFolderOpened?.();
      unsubMenuSave?.();
    };
  }, [openFile, setRoot]);

  // 关闭窗口前逐个确认脏标签；任一取消或保存失败都中止关闭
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

  // Search / other panels may request the Files sidebar tab so FileTree is mounted
  useEffect(() => {
    const showFiles = () => setSidebarTab('files');
    window.addEventListener('sidebar:show-files', showFiles);
    return () => window.removeEventListener('sidebar:show-files', showFiles);
  }, []);

  const lineCount = activeContent?.split('\n').length || 0;

// 字数统计：统计中文字符 + 英文单词
const wordCount = useMemo(() => {
  if (!activeContent) return { words: 0, chars: 0 };
  const text = activeContent;
  const cjkChars = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) || []).length;
  const nonCjkWords = text
    .replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  const words = cjkChars + nonCjkWords;
  return { words, chars: text.replace(/\s/g, '').length };
}, [activeContent]);

// ===== 自动保存：debounce 后写盘；触发时从 store 重读 path，避免 rename 竞态 =====
  const autoSaveDelay = useEditorStore((s) => s.autoSaveDelay);
  useEffect(() => {
    if (!autoSave || !window.electronAPI) return;

    const dirtyPaths = tabs
      .filter((tab) => tab.isDirty && !tab.isUntitled && tab.path && tab.content !== undefined)
      .map((tab) => tab.path);
    if (dirtyPaths.length === 0) return;

    const timers = dirtyPaths.map((scheduledPath) =>
      setTimeout(async () => {
        // Re-resolve tab by the path at schedule time; if renamed, this entry is gone → skip.
        const latest = useWorkspaceStore.getState().openTabs.find((item) => item.path === scheduledPath);
        if (!latest || latest.isUntitled || !latest.isDirty) return;
        try {
          const writtenContent = latest.content;
          setSaveStatus('saving');
          await window.electronAPI!.writeFile(latest.path, writtenContent);
          useWorkspaceStore.getState().markClean(latest.path, writtenContent);
          // 仅在写盘后该标签确实恢复干净（写入期间无新编辑）时弹出已自动保存提示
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

  const viewModeLabels: Record<string, string> = {
    source: t('toolbar.source'),
    preview: t('toolbar.preview'),
    split: t('toolbar.split'),
  };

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
      <CommandPalette isOpen={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <PluginManager isOpen={pluginManagerOpen} onClose={() => setPluginManagerOpen(false)} />
      <SettingsDialog isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <AboutDialog isOpen={aboutOpen} onClose={() => setAboutOpen(false)} />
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
        <TitleBar
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenPluginManager={() => setPluginManagerOpen(true)}
        />

        {/* ===== Toolbar ===== */}
        <div
          className="flex items-center h-10 px-3 gap-2 sm:gap-3 border-b shrink-0 select-none min-w-0 overflow-hidden"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-app)' }}
        >
          {/* Toggle file tree */}
          <button
            type="button"
            aria-label={t('toolbar.toggleFileTree')}
            onClick={handleToggleFileTree}
            className="flex items-center justify-center w-7 h-7 rounded-md text-xs transition-all duration-150 shrink-0"
            style={{ color: 'var(--text-secondary)' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--bg-hover)';
              e.currentTarget.style.color = 'var(--text-primary)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = 'var(--text-secondary)';
            }}
            title={t('toolbar.toggleFileTree')}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {showFileTree ? (
                <>
                  <rect x="2" y="3" width="12" height="10" rx="1.5" />
                  <line x1="6" y1="7" x2="10" y2="7" />
                </>
              ) : (
                <>
                  <rect x="2" y="3" width="12" height="10" rx="1.5" />
                  <line x1="6" y1="7" x2="10" y2="7" />
                  <line x1="8" y1="5" x2="8" y2="9" />
                </>
              )}
            </svg>
          </button>

          {/* View mode segmented control */}
          <div
            className="flex rounded-lg overflow-hidden p-0.5 shrink-0"
            style={{ border: '1px solid var(--border)', background: 'var(--bg-base)' }}
          >
            {(['source', 'preview', 'split'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 text-xs rounded-md transition-all duration-150 whitespace-nowrap"
                style={{
                  color: viewMode === mode ? 'var(--accent-contrast)' : 'var(--text-dim)',
                  background: viewMode === mode ? 'var(--accent)' : 'transparent',
                  fontWeight: viewMode === mode ? 600 : 500,
                }}
              >
                {mode === 'source' && (
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="4,5 1,8 4,11" />
                    <polyline points="12,5 15,8 12,11" />
                    <line x1="9" y1="4" x2="7" y2="12" />
                  </svg>
                )}
                {mode === 'preview' && (
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="3" width="12" height="10" rx="1.5" />
                    <circle cx="8" cy="8" r="2" />
                  </svg>
                )}
                {mode === 'split' && (
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="3" width="5.5" height="10" rx="1" />
                    <rect x="8.5" y="3" width="5.5" height="10" rx="1" />
                  </svg>
                )}
                <span>{viewModeLabels[mode]}</span>
              </button>
            ))}
          </div>

          {/* Workspace path */}
          <span className="micro-label min-w-0 flex-1 truncate normal-case tracking-normal max-sm:hidden" style={{ color: 'var(--text-dim)', fontSize: '11px', fontWeight: 500, letterSpacing: '0.02em', textTransform: 'none' }}>
            {root || t('toolbar.noFolderOpen')}
          </span>

          <div className="ml-auto flex items-center gap-1.5 shrink-0">
            {/* Global Search toggle */}
            <button
              type="button"
              aria-label={t('search.title')}
              onClick={handleToggleSearchPanel}
              className="relative flex items-center justify-center w-7 h-7 rounded-md text-xs transition-all duration-150"
              style={{
                color: showSearchPanel ? 'var(--accent)' : 'var(--text-secondary)',
                background: showSearchPanel ? 'var(--accent-muted)' : 'transparent',
              }}
              onMouseEnter={(e) => {
                if (!showSearchPanel) {
                  e.currentTarget.style.background = 'var(--bg-hover)';
                  e.currentTarget.style.color = 'var(--text-primary)';
                }
              }}
              onMouseLeave={(e) => {
                if (!showSearchPanel) {
                  e.currentTarget.style.background = 'transparent';
                  e.currentTarget.style.color = 'var(--text-secondary)';
                }
              }}
              title={t('search.title')}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
                <circle cx="7" cy="7" r="4" />
                <line x1="10" y1="10" x2="14" y2="14" />
              </svg>
            </button>

            {/* Theme toggle — cycles through available themes */}
            <button
              onClick={cycleTheme}
              className="flex items-center justify-center w-7 h-7 rounded-md text-xs transition-all duration-150"
              style={{ color: 'var(--text-secondary)' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--bg-hover)';
                e.currentTarget.style.color = 'var(--text-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
                e.currentTarget.style.color = 'var(--text-secondary)';
              }}
              title={t('toolbar.themeCycleTooltip', { name: t(`editorTheme.${themeDef.id}`) })}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke={themeDef.iconColor} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <path d={themeDef.iconPath} />
              </svg>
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
                {/* Sidebar tabs: Files / Outline */}
                <div
                  className="flex items-stretch border-b shrink-0"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <button
                    onClick={() => setSidebarTab('files')}
                    className="relative flex-1 flex items-center justify-center h-8 text-xs transition-colors"
                    style={{
                      color:
                        sidebarTab === 'files' ? 'var(--text-primary)' : 'var(--text-secondary)',
                      background: sidebarTab === 'files' ? 'var(--bg-base)' : 'transparent',
                    }}
                  >
                    {t('sidebar.tabFiles')}
                    {sidebarTab === 'files' && (
                      <span
                        className="absolute inset-x-0 bottom-0 h-0.5"
                        style={{ background: 'var(--accent)' }}
                      />
                    )}
                  </button>
                  <button
                    onClick={() => setSidebarTab('outline')}
                    className="relative flex-1 flex items-center justify-center h-8 text-xs transition-colors"
                    style={{
                      color:
                        sidebarTab === 'outline' ? 'var(--text-primary)' : 'var(--text-secondary)',
                      background: sidebarTab === 'outline' ? 'var(--bg-base)' : 'transparent',
                    }}
                  >
                    {t('sidebar.tabOutline')}
                    {sidebarTab === 'outline' && (
                      <span
                        className="absolute inset-x-0 bottom-0 h-0.5"
                        style={{ background: 'var(--accent)' }}
                      />
                    )}
                  </button>
                </div>

                {/* Tab content */}
                <div key={sidebarTab} className="flex-1 min-h-0 overflow-hidden animate-tab-fade-in">
                  {sidebarTab === 'files' ? (
                    <FileTree />
                  ) : (
                    <TocView
                      items={tocItems}
                      activeId={activeTocId}
                      onItemClick={handleTocItemClick}
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Editor area */}
          <div className="flex-1 flex flex-col min-w-0" style={{ background: 'var(--bg-base)' }}>
            {/* Tab bar —— 卡片页签：活动页签亮起于 bg-elevated，像从内容里长出来 */}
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
                      className="group relative flex items-center gap-2 h-9 px-3.5 text-xs cursor-pointer select-none shrink-0 transition-all duration-150 rounded-t-lg"
                      style={{
                        color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                        background: isActive ? 'var(--bg-elevated)' : 'transparent',
                        fontWeight: isActive ? 600 : 500,
                      }}
                      onMouseEnter={(e) => {
                        if (!isActive) e.currentTarget.style.background = 'var(--bg-hover)';
                      }}
                      onMouseLeave={(e) => {
                        if (!isActive) e.currentTarget.style.background = 'transparent';
                      }}
                    >
                      {/* Active tab accent bar */}
                      {isActive && (
                        <span
                          className="absolute inset-x-2 top-0 h-[2px] rounded-full"
                          style={{ background: 'var(--accent)' }}
                        />
                      )}
                      {/* Dirty indicator */}
                      {tab.isDirty && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ background: 'var(--accent)' }}
                        />
                      )}
                      <span className="truncate max-w-36">{tab.name}</span>
                      <button
                        type="button"
                        aria-label={`${t('menu.closeTab')}: ${tab.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCloseTab(tab);
                        }}
                        className={`flex items-center justify-center w-4 h-4 rounded transition-all text-xs leading-none ${
                          isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                        }`}
                        style={{ color: 'var(--text-dim)' }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = 'var(--accent-muted)';
                          e.currentTarget.style.color = 'var(--accent)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = 'transparent';
                          e.currentTarget.style.color = 'var(--text-dim)';
                        }}
                      >
                        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                          <line x1="2" y1="2" x2="8" y2="8" />
                          <line x1="8" y1="2" x2="2" y2="8" />
                        </svg>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Editor / Preview */}
            <div
              className="flex-1 flex overflow-hidden"
              style={tabs.length > 0 ? { background: 'var(--bg-elevated)' } : undefined}
            >
              {activeTab ? (
                <>
                  {/* Source editor */}
                  {(viewMode === 'source' || viewMode === 'split') && (
                    <div
                      className="flex-1 min-w-0"
                      style={
                        viewMode === 'split'
                          ? { borderRight: '1px solid var(--border)' }
                          : undefined
                      }
                    >
                      <EditorWrapper
                        docPath={activeTabPath!}
                        scrollToRatioRef={viewMode === 'split' ? editorScrollToRatioRef : undefined}
                        onScrollChange={viewMode === 'split' ? handleEditorScrollChange : undefined}
                      />
                    </div>
                  )}

                  {/* Preview panel */}
                  {(viewMode === 'preview' || viewMode === 'split') && (
                    <div className="flex-1 min-w-0" style={{ background: 'var(--bg-elevated)' }}>
                      <MarkdownPreview
                        content={activeTab?.content || ''}
                        workspaceRoot={root}
                        docPath={activeTab?.path ?? null}
                        scrollToRatioRef={viewMode === 'split' ? previewScrollToRatioRef : undefined}
                        onScrollChange={viewMode === 'split' ? handlePreviewScrollChange : undefined}
                        onTocChange={setTocItems}
                        onActiveIdChange={handleActiveTocIdChange}
                      />
                    </div>
                  )}
                </>
              ) : (
                <HomePage onOpenCommandPalette={() => setPaletteOpen(true)} />
              )}
            </div>
          </div>

          {/* Search Panel (right side) — min-h-0 so child overflow-y can scroll */}
          <div
            className="shrink-0 self-stretch min-h-0 border-l overflow-hidden"
            aria-hidden={!showSearchPanel}
            inert={!showSearchPanel ? true : undefined}
            style={{
              width: showSearchPanel ? '280px' : '0px',
              visibility: showSearchPanel ? 'visible' : 'hidden',
              borderColor: 'var(--border)',
              transition: 'width 0.2s ease, visibility 0.2s ease',
            }}
          >
            <div className="w-[280px] h-full min-h-0 flex flex-col">
              <SearchPanel isOpen={showSearchPanel} onClose={() => setShowSearchPanel(false)} />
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
                background: saveStatus === 'error' ? '#e05050' : saveStatus === 'saving' || saveStatus === 'unsaved' ? 'var(--accent)' : 'var(--text-dim)',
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
            <span className="micro-label">{viewModeLabels[viewMode]}</span>
            <span className="micro-label hidden md:inline">{t('status.utf8')}</span>
            <span className="micro-label hidden md:inline">{t('status.markdown')}</span>
            <span className="micro-label" style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>{fontSize}px</span>
          </span>
        </div>
      </div>
    </>
  );
}
