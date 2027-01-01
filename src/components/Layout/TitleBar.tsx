import { openSearchPanel } from '@codemirror/search';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getActiveEditorView } from '../../lib/commands';
import { getActiveEditorAdapter } from '../../lib/editorAdapter';
import { formatShortcut, useT } from '../../lib/i18n';
import {
  closeActiveTab,
  createNewDocument,
  openFileFromDialog,
  openFolderFromDialog,
  saveActiveTab,
} from '../../lib/workspaceActions';
import { useEditorStore } from '../../stores/editorStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { BrandMarkIcon, WindowControlIcon } from '../Common/Icons';

type MenuEntry =
  | { id: string; label: string; shortcut?: string; action: () => void; divider?: false }
  | { id: string; divider: true };

interface MenuGroup {
  id: string;
  label: string;
  items: MenuEntry[];
}

interface Props {
  onOpenPalette: () => void;
  onOpenPluginManager: () => void;
}

function flushActiveAdapter() {
  const ws = useWorkspaceStore.getState();
  const active = ws.openTabs.find((tab) => tab.path === ws.activeTabPath);
  if (!active) return;
  const adapter = getActiveEditorAdapter(active.path);
  if (!adapter) return;
  const md = adapter.getMarkdown();
  if (md !== active.content) {
    ws.updateContent(active.path, md);
  }
}

function copySelection(cut: boolean) {
  const adapter = getActiveEditorAdapter();
  if (!adapter) return;
  if (cut) adapter.focus();
  const text = adapter.getSelectedText();
  if (!text) return;
  void navigator.clipboard.writeText(text);
  if (cut) adapter.deleteSelection();
}

async function pasteClipboard() {
  const adapter = getActiveEditorAdapter();
  if (!adapter) return;
  adapter.focus();
  try {
    adapter.insertText(await navigator.clipboard.readText());
  } catch {
    document.execCommand('paste');
  }
}

export function TitleBar({ onOpenPalette, onOpenPluginManager }: Props) {
  const t = useT();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [animOpen, setAnimOpen] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [isMaximized, setIsMaximized] = useState(false);

  const setViewMode = useEditorStore((s) => s.setViewMode);
  const toggleViewMode = useEditorStore((s) => s.toggleViewMode);
  const toggleFileTree = useEditorStore((s) => s.toggleFileTree);
  const cycleTheme = useEditorStore((s) => s.cycleTheme);
  const isElectron = !!window.electronAPI;
  const platform = window.electronAPI?.platform;
  const isMac = platform === 'darwin';
  const isWindows = platform === 'win32';

  const selectMenu = useCallback((id: string | null) => {
    setAnimOpen(null);
    setOpenMenu(id);
  }, []);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    api.isWindowMaximized().then(setIsMaximized).catch(() => {});
    const unsubscribe = api.onWindowMaximizedChange?.(setIsMaximized);
    return () => {
      unsubscribe?.();
    };
  }, []);

  const syncMaximizedState = useCallback(() => {
    const api = window.electronAPI;
    if (!api || typeof api.onWindowMaximizedChange === 'function') return;
    api.isWindowMaximized().then(setIsMaximized).catch(() => {});
  }, []);

  // 下拉菜单开启帧动画 + 点击外部 / ESC 关闭
  useEffect(() => {
    if (!openMenu) return;
    const animRaf = requestAnimationFrame(() => setAnimOpen(openMenu));
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        selectMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') selectMenu(null);
    };
    const listenRaf = requestAnimationFrame(() => document.addEventListener('mousedown', onMouseDown));
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(animRaf);
      cancelAnimationFrame(listenRaf);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu, selectMenu]);

  const openFind = (replace = false) => {
    const v = getActiveEditorView();
    if (v) {
      v.focus();
      openSearchPanel(v);
      return;
    }
    const adapter = getActiveEditorAdapter();
    if (adapter?.kind === 'wysiwyg') {
      window.dispatchEvent(new CustomEvent('wysiwyg:open-find', { detail: { replace } }));
      return;
    }
    window.dispatchEvent(new CustomEvent('toggle-search-panel'));
  };

  const withAdapter = (fn: (adapter: NonNullable<ReturnType<typeof getActiveEditorAdapter>>) => void) => {
    const adapter = getActiveEditorAdapter();
    if (!adapter) return;
    adapter.focus();
    fn(adapter);
  };

  const menuGroups: MenuGroup[] = [
    {
      id: 'file',
      label: t('menu.file'),
      items: [
        { id: 'new-file', label: t('menu.newFile'), shortcut: 'Ctrl+N', action: () => void createNewDocument() },
        { id: 'sep0', divider: true },
        { id: 'open-file', label: t('menu.openFile'), shortcut: 'Ctrl+O', action: () => void openFileFromDialog() },
        { id: 'open-folder', label: t('menu.openFolder'), shortcut: 'Ctrl+Shift+O', action: () => void openFolderFromDialog() },
        { id: 'save', label: t('menu.save'), shortcut: 'Ctrl+S', action: () => void saveActiveTab() },
        { id: 'sep1', divider: true },
        { id: 'close-tab', label: t('menu.closeTab'), shortcut: 'Ctrl+W', action: () => void closeActiveTab() },
        { id: 'sep2', divider: true },
        { id: 'exit', label: t('menu.exit'), action: () => window.close() },
      ],
    },
    {
      id: 'edit',
      label: t('menu.edit'),
      items: [
        { id: 'undo', label: t('menu.undo'), shortcut: 'Ctrl+Z', action: () => withAdapter((a) => a.undo()) },
        { id: 'redo', label: t('menu.redo'), shortcut: 'Ctrl+Shift+Z', action: () => withAdapter((a) => a.redo()) },
        { id: 'sep3', divider: true },
        { id: 'cut', label: t('menu.cut'), shortcut: 'Ctrl+X', action: () => copySelection(true) },
        { id: 'copy', label: t('menu.copy'), shortcut: 'Ctrl+C', action: () => copySelection(false) },
        { id: 'paste', label: t('menu.paste'), shortcut: 'Ctrl+V', action: () => void pasteClipboard() },
        { id: 'select-all', label: t('menu.selectAll'), shortcut: 'Ctrl+A', action: () => withAdapter((a) => a.selectAll()) },
        { id: 'sep4', divider: true },
        { id: 'find', label: t('menu.find'), shortcut: 'Ctrl+F', action: () => openFind(false) },
        { id: 'replace', label: t('menu.replace'), shortcut: 'Ctrl+H', action: () => openFind(true) },
      ],
    },
    {
      id: 'view',
      label: t('menu.view'),
      items: [
        { id: 'toggle-file-tree', label: t('menu.toggleFileTree'), action: toggleFileTree },
        { id: 'sep5', divider: true },
        {
          id: 'wysiwyg-mode',
          label: t('menu.wysiwygMode'),
          action: () => {
            flushActiveAdapter();
            setViewMode('wysiwyg');
          },
        },
        {
          id: 'source-mode',
          label: t('menu.sourceMode'),
          action: () => {
            flushActiveAdapter();
            setViewMode('source');
          },
        },
        {
          id: 'toggle-view-mode',
          label: t('menu.toggleViewMode'),
          shortcut: 'Ctrl+/',
          action: () => {
            flushActiveAdapter();
            toggleViewMode();
          },
        },
        { id: 'sep6', divider: true },
        { id: 'toggle-theme', label: t('menu.toggleTheme'), action: cycleTheme },
        { id: 'sep7', divider: true },
        { id: 'command-palette', label: t('menu.commandPalette'), shortcut: 'Ctrl+Shift+P', action: onOpenPalette },
      ],
    },
    {
      id: 'help',
      label: t('menu.help'),
      items: [
        { id: 'settings', label: t('menu.settings'), action: () => window.dispatchEvent(new CustomEvent('open-settings')) },
        { id: 'sep9', divider: true },
        { id: 'plugin-manager', label: t('menu.pluginManager'), action: onOpenPluginManager },
        { id: 'sep8', divider: true },
        { id: 'about', label: t('menu.about'), action: () => window.dispatchEvent(new CustomEvent('open-about')) },
      ],
    },
  ];

  const windowControls = [
    {
      key: 'min',
      label: t('window.minimize'),
      kind: 'minimize' as const,
      onClick: () => window.electronAPI?.minimizeWindow(),
      extraClass: '',
    },
    {
      key: 'max',
      label: isMaximized ? t('window.restore') : t('window.maximize'),
      kind: isMaximized ? ('restore' as const) : ('maximize' as const),
      onClick: () => {
        void window.electronAPI?.maximizeWindow().then(syncMaximizedState);
      },
      extraClass: '',
    },
    {
      key: 'close',
      label: t('window.close'),
      kind: 'close' as const,
      onClick: () => window.electronAPI?.closeWindow(),
      extraClass: 'titlebar-win-close',
    },
  ];

  return (
    <div
      ref={menuRef}
      className="flex items-center h-9 text-xs select-none shrink-0"
      style={{
        background: 'var(--bg-app)',
        color: 'var(--text-secondary)',
        WebkitAppRegion: 'drag',
      }}
    >
      {/* Brand mark —— 与主页一致的几何 mark（macOS 为红绿灯预留左侧安全区） */}
      <div
        className={`flex items-center gap-2 pr-1 shrink-0 ${isMac ? 'pl-[76px]' : 'pl-3'}`}
        style={{ WebkitAppRegion: 'no-drag' }}
      >
        <span className="relative shrink-0" style={{ width: 18, height: 18 }}>
          <BrandMarkIcon />
        </span>
        <span
          className="text-[13px] font-semibold tracking-tight"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('brand.name')}
        </span>
      </div>

      {/* Menu items */}
      <div className="flex items-center h-full px-1 gap-0.5 shrink-0">
        {menuGroups.map((menu) => {
          const isOpen = openMenu === menu.id;
          const visible = animOpen === menu.id;
          return (
            <div key={menu.id} className="relative" style={{ WebkitAppRegion: 'no-drag' }}>
              <button
                type="button"
                data-open={isOpen ? 'true' : undefined}
                onClick={() => selectMenu(isOpen ? null : menu.id)}
                onMouseEnter={() => {
                  if (openMenu) selectMenu(menu.id);
                }}
                className="titlebar-menu-trigger px-2.5 py-1 rounded-md transition-all duration-100 text-xs whitespace-nowrap"
              >
                {menu.label}
              </button>

              {isOpen && (
                <div
                  className="absolute top-full left-0 z-50 w-56 py-1.5 rounded-xl border transition-all duration-150"
                  style={{
                    background: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                    minWidth: '220px',
                    boxShadow: '0 12px 32px rgba(0,0,0,0.2), 0 2px 8px rgba(0,0,0,0.1)',
                    transformOrigin: 'top left',
                    transform: visible ? 'translateY(0) scale(1)' : 'translateY(-6px) scale(0.96)',
                    opacity: visible ? 1 : 0,
                  }}
                >
                  {menu.items.map((item) =>
                    item.divider ? (
                      <div
                        key={item.id}
                        className="mx-2.5 my-1 border-t"
                        style={{ borderColor: 'var(--border-light)' }}
                      />
                    ) : (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          item.action();
                          selectMenu(null);
                        }}
                        className="titlebar-dropdown-item w-full flex items-center justify-between px-3 py-1.5 mx-0 text-left text-xs rounded-md transition-colors duration-75"
                      >
                        <span>{item.label}</span>
                        {item.shortcut && (
                          <span data-sc style={{ fontSize: '11px', marginLeft: '24px' }}>
                            {formatShortcut(item.shortcut)}
                          </span>
                        )}
                      </button>
                    ),
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 空白拖拽区 —— 由系统原生响应拖拽与双击最大化/还原 */}
      <div className="flex-1 h-full min-w-4" />

      {/* Window control buttons — Electron frameless (Windows only) */}
      {isElectron && isWindows && (
        <div className="flex items-center h-full shrink-0" style={{ WebkitAppRegion: 'no-drag' }}>
          {windowControls.map((ctrl) => (
            <button
              key={ctrl.key}
              type="button"
              title={ctrl.label}
              aria-label={ctrl.label}
              onClick={ctrl.onClick}
              className={`titlebar-win-btn ${ctrl.extraClass} flex items-center justify-center w-[46px] h-full transition-colors`.trim()}
            >
              <WindowControlIcon kind={ctrl.kind} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
