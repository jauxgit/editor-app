import { openSearchPanel } from '@codemirror/search';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getActiveEditorView } from '../../lib/commands';
import { getActiveEditorAdapter } from '../../lib/editorAdapter';
import { editorThemes, getTheme } from '../../lib/editorThemes';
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
import type { ExportFormat } from '../../lib/export/types';
import {
  BrandMarkIcon,
  CodeIcon,
  SearchIcon,
  SidebarToggleIcon,
  Svg,
  ViewModeIcon,
  WindowControlIcon,
} from '../Common/Icons';

type MenuActionEntry = {
  id: string;
  label: string;
  shortcut?: string;
  action?: () => void;
  disabled?: boolean;
  disabledTitle?: string;
  submenu?: MenuEntry[];
  divider?: false;
};

type MenuEntry = MenuActionEntry | { id: string; divider: true };

interface MenuGroup {
  id: string;
  label: string;
  items: MenuEntry[];
}

interface Props {
  onOpenPalette: () => void;
  onOpenPluginManager: () => void;
  showFileTree: boolean;
  onToggleFileTree: () => void;
  hasActiveTab: boolean;
  isMarkdown: boolean;
  effectiveMode: 'wysiwyg' | 'source';
  onSwitchViewMode: (mode: 'wysiwyg' | 'source') => void;
  searchOpen: boolean;
  onToggleSearchPanel: () => void;
  onExport: (format: ExportFormat) => void;
}

const VIEW_MODES = ['wysiwyg', 'source'] as const;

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

export function TitleBar({
  onOpenPalette,
  onOpenPluginManager,
  showFileTree,
  onToggleFileTree,
  hasActiveTab,
  isMarkdown,
  effectiveMode,
  onSwitchViewMode,
  searchOpen,
  onToggleSearchPanel,
  onExport,
}: Props) {
  const t = useT();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [animOpen, setAnimOpen] = useState<string | null>(null);
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [isMaximized, setIsMaximized] = useState(false);

  const setViewMode = useEditorStore((s) => s.setViewMode);
  const toggleViewMode = useEditorStore((s) => s.toggleViewMode);
  const theme = useEditorStore((s) => s.theme);
  const cycleTheme = useEditorStore((s) => s.cycleTheme);
  const themeDef = getTheme(theme) || editorThemes[0];

  const isElectron = !!window.electronAPI;
  const platform = window.electronAPI?.platform;
  const isMac = platform === 'darwin';
  const isWindows = platform === 'win32';

  const selectMenu = useCallback((id: string | null) => {
    setAnimOpen(null);
    setOpenSubmenu(null);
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

  const canExport = hasActiveTab && isMarkdown;
  const exportDisabledTitle = !hasActiveTab
    ? t('cmd.disabled.noActiveFile')
    : !isMarkdown
      ? t('cmd.disabled.markdownOnly')
      : undefined;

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
        { id: 'sep-export', divider: true },
        {
          id: 'export',
          label: t('menu.export'),
          disabled: !canExport,
          disabledTitle: exportDisabledTitle,
          submenu: [
            { id: 'export-pdf', label: t('menu.exportPdf'), action: () => onExport('pdf') },
            { id: 'export-html', label: t('menu.exportHtml'), action: () => onExport('html') },
            { id: 'export-docx', label: t('menu.exportDocx'), action: () => onExport('docx') },
            { id: 'export-png', label: t('menu.exportPng'), action: () => onExport('png') },
            { id: 'export-txt', label: t('menu.exportTxt'), action: () => onExport('txt') },
          ],
        },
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
        { id: 'toggle-file-tree', label: t('menu.toggleFileTree'), action: onToggleFileTree },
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

  const viewModeLabels: Record<'wysiwyg' | 'source', string> = {
    wysiwyg: t('toolbar.wysiwyg'),
    source: t('toolbar.source'),
  };

  return (
    <div
      ref={menuRef}
      className="flex items-center h-10 text-xs select-none shrink-0"
      style={{
        background: 'var(--bg-app)',
        color: 'var(--text-secondary)',
        WebkitAppRegion: 'drag',
      }}
    >
      {/* Brand mark & sidebar toggle（macOS 为红绿灯预留左侧安全区） */}
      <div
        className={`flex items-center gap-2 pr-1.5 shrink-0 ${isMac ? 'pl-[76px]' : 'pl-2.5'}`}
        style={{ WebkitAppRegion: 'no-drag' }}
      >
        <button
          type="button"
          aria-label={t('toolbar.toggleFileTree')}
          title={t('toolbar.toggleFileTree')}
          onClick={onToggleFileTree}
          className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-control)] transition-colors duration-150 shrink-0 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          style={{
            color: showFileTree ? 'var(--text-primary)' : 'var(--text-secondary)',
            background: showFileTree ? 'var(--bg-elevated)' : 'transparent',
            border: showFileTree ? '1px solid var(--border-hairline)' : '1px solid transparent',
            boxShadow: showFileTree ? 'var(--shadow-xs)' : 'none',
          }}
        >
          <SidebarToggleIcon open={showFileTree} />
        </button>

        <div className="flex items-center gap-1.5 pl-0.5 pr-1">
          <span className="relative shrink-0 flex items-center" style={{ width: 17, height: 17 }}>
            <BrandMarkIcon size={17} />
          </span>
          <span
            className="text-[13px] font-medium tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('brand.name')}
          </span>
        </div>
      </div>

      {/* Menu items */}
      <div className="flex items-center h-full px-0.5 gap-0.5 shrink-0">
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
                className="titlebar-menu-trigger px-2 py-1 rounded-[var(--radius-control)] transition-colors duration-100 text-xs whitespace-nowrap"
              >
                {menu.label}
              </button>

              {isOpen && (
                <div
                  className="absolute top-full left-0 mt-1 z-50 w-56 p-1 rounded-[var(--radius-sheet)] border transition-all duration-150"
                  style={{
                    background: 'var(--bg-elevated)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-primary)',
                    minWidth: '220px',
                    boxShadow: 'var(--shadow-float)',
                    transformOrigin: 'top left',
                    transform: visible ? 'translateY(0) scale(1)' : 'translateY(-4px) scale(0.97)',
                    opacity: visible ? 1 : 0,
                  }}
                >
                  {menu.items.map((item) => {
                    if (item.divider) {
                      return (
                        <div
                          key={item.id}
                          className="mx-1.5 my-1 border-t"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        />
                      );
                    }
                    if (item.submenu) {
                      const subOpen = !item.disabled && openSubmenu === item.id;
                      return (
                        <div
                          key={item.id}
                          className="relative"
                          onMouseEnter={() => {
                            if (!item.disabled) setOpenSubmenu(item.id);
                          }}
                        >
                          <button
                            type="button"
                            disabled={item.disabled}
                            title={item.disabledTitle}
                            aria-haspopup="menu"
                            aria-expanded={subOpen}
                            onClick={() => {
                              if (!item.disabled) {
                                setOpenSubmenu((prev) => (prev === item.id ? null : item.id));
                              }
                            }}
                            className={`titlebar-dropdown-item w-full flex items-center justify-between px-2.5 py-1.5 text-left text-xs rounded-[var(--radius-micro)] transition-colors duration-75 ${
                              item.disabled ? 'opacity-45 cursor-not-allowed' : ''
                            }`}
                          >
                            <span>{item.label}</span>
                            <svg
                              width="10"
                              height="10"
                              viewBox="0 0 12 12"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="ml-6 opacity-70"
                            >
                              <path d="M4.5 2.5L8 6l-3.5 3.5" />
                            </svg>
                          </button>

                          {subOpen && (
                            <div
                              role="menu"
                              className="absolute top-0 left-full ml-1 z-50 w-52 p-1 rounded-[var(--radius-sheet)] border"
                              style={{
                                background: 'var(--bg-elevated)',
                                borderColor: 'var(--border-hairline)',
                                color: 'var(--text-primary)',
                                boxShadow: 'var(--shadow-float)',
                              }}
                            >
                              {item.submenu.map((sub) =>
                                sub.divider ? (
                                  <div
                                    key={sub.id}
                                    className="mx-1.5 my-1 border-t"
                                    style={{ borderColor: 'var(--border-subtle)' }}
                                  />
                                ) : (
                                  <button
                                    key={sub.id}
                                    type="button"
                                    disabled={sub.disabled}
                                    title={sub.disabledTitle}
                                    onClick={() => {
                                      if (sub.disabled) return;
                                      sub.action?.();
                                      selectMenu(null);
                                    }}
                                    className={`titlebar-dropdown-item w-full flex items-center justify-between px-2.5 py-1.5 text-left text-xs rounded-[var(--radius-micro)] transition-colors duration-75 ${
                                      sub.disabled ? 'opacity-45 cursor-not-allowed' : ''
                                    }`}
                                  >
                                    <span>{sub.label}</span>
                                    {sub.shortcut && (
                                      <span data-sc className="font-mono text-[11px] ml-4">
                                        {formatShortcut(sub.shortcut)}
                                      </span>
                                    )}
                                  </button>
                                ),
                              )}
                            </div>
                          )}
                        </div>
                      );
                    }
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={item.disabled}
                        title={item.disabledTitle}
                        onMouseEnter={() => {
                          if (openSubmenu) setOpenSubmenu(null);
                        }}
                        onClick={() => {
                          if (item.disabled) return;
                          item.action?.();
                          selectMenu(null);
                        }}
                        className={`titlebar-dropdown-item w-full flex items-center justify-between px-2.5 py-1.5 text-left text-xs rounded-[var(--radius-micro)] transition-colors duration-75 ${
                          item.disabled ? 'opacity-45 cursor-not-allowed' : ''
                        }`}
                      >
                        <span>{item.label}</span>
                        {item.shortcut && (
                          <span data-sc className="font-mono text-[11px] ml-6">
                            {formatShortcut(item.shortcut)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 空白拖拽区 —— 由系统原生响应拖拽与双击最大化/还原 */}
      <div className="flex-1 h-full min-w-4" />

      {/* Right utilities: Mode segmented switcher + Search + Theme */}
      <div
        className={`flex items-center gap-1.5 shrink-0 ${isElectron && isWindows ? 'pr-2' : 'pr-2.5'}`}
        style={{ WebkitAppRegion: 'no-drag' }}
      >
        {hasActiveTab && (
          isMarkdown ? (
            <div
              className="flex items-center p-0.5 rounded-[var(--radius-control)] shrink-0"
              style={{
                border: '1px solid var(--border-hairline)',
                background: 'var(--bg-base)',
              }}
              title={formatShortcut('Ctrl+/')}
            >
              {VIEW_MODES.map((mode) => {
                const isActive = effectiveMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onSwitchViewMode(mode)}
                    aria-pressed={isActive}
                    className="flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] rounded-[var(--radius-micro)] transition-all duration-150 whitespace-nowrap"
                    style={{
                      color: isActive ? 'var(--text-primary)' : 'var(--text-dim)',
                      background: isActive ? 'var(--bg-elevated)' : 'transparent',
                      boxShadow: isActive ? 'var(--shadow-xs)' : 'none',
                      fontWeight: isActive ? 500 : 400,
                    }}
                  >
                    <ViewModeIcon mode={mode} />
                    <span className="max-sm:hidden">{viewModeLabels[mode]}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] rounded-[var(--radius-control)] shrink-0"
              style={{
                border: '1px solid var(--border-hairline)',
                background: 'var(--bg-elevated)',
                color: 'var(--text-secondary)',
                boxShadow: 'var(--shadow-xs)',
              }}
            >
              <CodeIcon size={12} strokeWidth={1.4} />
              <span>{t('toolbar.codeFileBadge')}</span>
            </div>
          )
        )}

        <button
          type="button"
          aria-label={t('search.title')}
          title={t('search.title')}
          onClick={onToggleSearchPanel}
          className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-control)] transition-all duration-150 shrink-0 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          style={{
            color: searchOpen ? 'var(--accent)' : 'var(--text-secondary)',
            background: searchOpen ? 'var(--bg-elevated)' : 'transparent',
            border: searchOpen ? '1px solid var(--border-hairline)' : '1px solid transparent',
            boxShadow: searchOpen ? 'var(--shadow-xs)' : 'none',
          }}
        >
          <SearchIcon size={14} />
        </button>

        <button
          type="button"
          onClick={cycleTheme}
          aria-label={t('toolbar.themeCycleTooltip', { name: t(`editorTheme.${themeDef.id}`) })}
          title={t('toolbar.themeCycleTooltip', { name: t(`editorTheme.${themeDef.id}`) })}
          className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-control)] transition-colors duration-150 shrink-0 hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Svg size={14} stroke={themeDef.iconColor}>
            <path d={themeDef.iconPath} />
          </Svg>
        </button>
      </div>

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
              className={`titlebar-win-btn ${ctrl.extraClass} flex items-center justify-center w-[42px] h-full transition-colors`.trim()}
            >
              <WindowControlIcon kind={ctrl.kind} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
