import { useState } from 'react';
import { formatShortcut, useT } from '../../lib/i18n';
import { pluginRegistry, usePlugins } from '../../lib/pluginRegistry';
import { useEditorStore } from '../../stores/editorStore';
import { FolderIcon, RefreshIcon, SpinnerIcon } from '../Common/Icons';
import { Modal, ModalCloseButton } from '../Common/Modal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export function PluginManager({ isOpen, onClose }: Props) {
  const t = useT();
  const registry = usePlugins();
  const disabledPlugins = useEditorStore((s) => s.disabledPlugins);
  const togglePlugin = useEditorStore((s) => s.togglePlugin);
  const [refreshing, setRefreshing] = useState(false);

  const plugins = registry.listAll();
  const activeCount = plugins.filter((p) => p.active).length;

  const handleToggle = (id: string) => {
    togglePlugin(id);
    if (disabledPlugins.includes(id)) {
      void pluginRegistry.activate(id);
    } else {
      void pluginRegistry.deactivate(id);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await pluginRegistry.reloadExternal();
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenDir = () => {
    window.electronAPI?.openPluginDir();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="plugin-manager-title"
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-5 py-3.5 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <h2 id="plugin-manager-title" className="text-[15px] font-semibold tracking-tight">
          {t('plugin.title')}
        </h2>
        <ModalCloseButton onClick={onClose} ariaLabel={t('about.close')} />
      </div>

      {/* Mode compatibility notice */}
      <div
        className="px-5 py-2.5 text-xs border-b leading-relaxed"
        style={{
          borderColor: 'var(--border-subtle)',
          background: 'var(--bg-base)',
          color: 'var(--text-secondary)',
        }}
      >
        {t('plugin.modeNotice', { shortcut: formatShortcut('Ctrl+/') })}
      </div>

      {/* Plugin list */}
      <div className="max-h-80 overflow-y-auto p-2 space-y-1">
        {plugins.length === 0 && (
          <div className="px-3 py-10 text-center text-sm" style={{ color: 'var(--text-dim)' }}>
            {t('plugin.noPlugins')}
            <br />
            {t('plugin.help')}
          </div>
        )}
        {plugins.map((p) => (
          <div
            key={p.id}
            className="flex items-center gap-3 px-3 py-2.5 rounded-[var(--radius-control)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                  {p.name}
                </span>
                <span className="text-[11px] font-mono tabular-nums shrink-0" style={{ color: 'var(--text-dim)' }}>
                  v{p.version}
                </span>
              </div>
              {p.description && (
                <div className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-dim)' }}>
                  {p.description}
                </div>
              )}
            </div>
            {/* Toggle switch */}
            <button
              type="button"
              role="switch"
              aria-checked={p.active}
              aria-label={p.name}
              onClick={() => handleToggle(p.id)}
              className="relative w-8 h-[18px] rounded-full transition-colors shrink-0 cursor-pointer"
              style={{ background: p.active ? 'var(--accent)' : 'var(--bg-active)' }}
            >
              <span
                className="w-3.5 h-3.5 rounded-full bg-white absolute top-[2px] transition-all block"
                style={{
                  left: p.active ? '16px' : '2px',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
                }}
              />
            </button>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div
        className="flex items-center justify-between px-5 py-3 border-t"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      >
        <span className="text-xs tabular-nums" style={{ color: 'var(--text-dim)' }}>
          {t('plugin.pluginsCount', { n: plugins.length, m: activeCount })}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleOpenDir}
            className="px-3 py-1.5 text-xs font-medium rounded-[var(--radius-control)] border transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              background: 'var(--bg-elevated)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
              boxShadow: 'var(--shadow-xs)',
            }}
          >
            <span className="flex items-center gap-1.5">
              <FolderIcon size={12} />
              {t('plugin.openDir')}
            </span>
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="px-3 py-1.5 text-xs font-medium rounded-[var(--radius-control)] transition-colors bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
            style={{ color: 'var(--accent-contrast)' }}
          >
            {refreshing ? (
              <span className="flex items-center gap-1.5">
                <SpinnerIcon />
                ...
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <RefreshIcon />
                {t('plugin.refresh')}
              </span>
            )}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default PluginManager;
