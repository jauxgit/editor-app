import { useState } from 'react';
import { formatShortcut, useT } from '../../lib/i18n';
import { pluginRegistry, usePlugins } from '../../lib/pluginRegistry';
import { useEditorStore } from '../../stores/editorStore';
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
      panelClassName="rounded-xl"
      backdropColor="rgba(0,0,0,0.45)"
      panelStyle={{ boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-5 py-4 border-b"
        style={{ borderColor: 'var(--border)' }}
      >
        <h2 id="plugin-manager-title" className="text-base font-medium">
          {t('plugin.title')}
        </h2>
        <ModalCloseButton onClick={onClose} ariaLabel={t('about.close')} />
      </div>

      {/* Mode compatibility notice */}
      <div
        className="px-5 py-2.5 text-xs border-b leading-relaxed"
        style={{
          borderColor: 'var(--border-light)',
          background: 'var(--bg-surface)',
          color: 'var(--text-secondary)',
        }}
      >
        {t('plugin.modeNotice', { shortcut: formatShortcut('Ctrl+/') })}
      </div>

      {/* Plugin list */}
      <div className="max-h-80 overflow-y-auto px-2 py-2">
        {plugins.length === 0 && (
          <div className="px-3 py-10 text-center text-sm" style={{ color: 'var(--text-dim)' }}>
            <svg
              width="32"
              height="32"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
              className="mx-auto mb-3"
              style={{ color: 'var(--text-dim)', opacity: 0.4 }}
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="12" y1="8" x2="12" y2="16" />
              <line x1="8" y1="12" x2="16" y2="12" />
            </svg>
            {t('plugin.noPlugins')}
            <br />
            {t('plugin.help')}
          </div>
        )}
        {plugins.map((p) => (
          <div
            key={p.id}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium truncate">{p.name}</span>
                <span className="text-[11px] shrink-0" style={{ color: 'var(--text-dim)' }}>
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
              className="relative w-10 h-5 rounded-full transition-colors shrink-0"
              style={{ background: p.active ? 'var(--accent)' : 'var(--border)' }}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-all duration-200 ${
                  p.active ? 'translate-x-5' : ''
                }`}
                style={{ boxShadow: '0 1px 3px rgba(0,0,0,0.15)' }}
              />
            </button>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div
        className="flex items-center justify-between px-5 py-3 border-t"
        style={{ borderColor: 'var(--border)', background: 'var(--bg-surface)' }}
      >
        <span className="text-xs" style={{ color: 'var(--text-dim)' }}>
          {t('plugin.pluginsCount', { n: plugins.length, m: activeCount })}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleOpenDir}
            className="px-3 py-1.5 text-xs rounded-lg transition-colors bg-[var(--bg-hover)] hover:bg-[var(--bg-active)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="flex items-center gap-1">
              <svg
                width="12"
                height="12"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
              >
                <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.5l2 2H12.5A1.5 1.5 0 0 1 14 6.5v5A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5z" />
              </svg>
              {t('plugin.openDir')}
            </span>
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="px-3 py-1.5 text-xs rounded-lg transition-all bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
            style={{ color: '#fff' }}
          >
            {refreshing ? (
              <span className="flex items-center gap-1">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  className="animate-spin"
                >
                  <circle cx="8" cy="8" r="6" opacity="0.3" />
                  <path d="M14 8a6 6 0 0 0-6-6" />
                </svg>
                ...
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                >
                  <polyline points="14,8 12,10 10,8" />
                  <path d="M12 10a6 6 0 1 1-2-5" />
                </svg>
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
