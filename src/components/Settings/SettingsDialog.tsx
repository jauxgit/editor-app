import { useState } from 'react';
import { editorFonts } from '../../lib/editorFonts';
import { editorThemes } from '../../lib/editorThemes';
import { highlightThemes } from '../../lib/highlightThemes';
import { useT } from '../../lib/i18n';
import { useEditorStore } from '../../stores/editorStore';
import { Modal, ModalCloseButton } from '../Common/Modal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

type SettingsTab = 'editor' | 'theme' | 'language';

export function SettingsDialog({ isOpen, onClose }: Props) {
  const t = useT();
  const [activeTab, setActiveTab] = useState<SettingsTab>('editor');

  const theme = useEditorStore((s) => s.theme);
  const setTheme = useEditorStore((s) => s.setTheme);
  const highlightTheme = useEditorStore((s) => s.highlightTheme);
  const setHighlightTheme = useEditorStore((s) => s.setHighlightTheme);
  const language = useEditorStore((s) => s.language);
  const setLanguage = useEditorStore((s) => s.setLanguage);
  const font = useEditorStore((s) => s.font);
  const setFont = useEditorStore((s) => s.setFont);
  const fontSize = useEditorStore((s) => s.fontSize);
  const setFontSize = useEditorStore((s) => s.setFontSize);
  const autoSave = useEditorStore((s) => s.autoSave);
  const autoSaveDelay = useEditorStore((s) => s.autoSaveDelay);
  const setAutoSaveDelay = useEditorStore((s) => s.setAutoSaveDelay);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="settings-dialog-title"
      pingOnOpen
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-5 py-4 border-b"
        style={{ borderColor: 'var(--border)' }}
      >
        <h2 id="settings-dialog-title" className="text-[15px] font-semibold tracking-tight">
          {t('settings.title')}
        </h2>
        <ModalCloseButton onClick={onClose} ariaLabel={t('about.close')} />
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        className="flex items-stretch border-b shrink-0 px-4"
        style={{ borderColor: 'var(--border)' }}
      >
        {(['editor', 'theme', 'language'] as SettingsTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            onClick={() => setActiveTab(tab)}
            className="relative px-4 py-2.5 text-xs font-medium transition-colors"
            style={{
              color: activeTab === tab ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            {t(`settings.${tab}`)}
            {activeTab === tab && (
              <span
                className="absolute inset-x-0 bottom-0 h-0.5"
                style={{ background: 'var(--accent)' }}
              />
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="max-h-80 overflow-y-auto px-5 py-4 space-y-4">
        {activeTab === 'editor' && (
          <>
            {/* Font size */}
            <div>
              <label
                className="text-xs font-medium block mb-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('settings.fontSize')}: <span className="font-mono">{fontSize}px</span>
              </label>
              <div className="flex items-center gap-3">
                <span className="text-xs" style={{ color: 'var(--text-dim)' }}>
                  10
                </span>
                <input
                  type="range"
                  min="10"
                  max="24"
                  step="1"
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="flex-1 h-1.5 rounded-full appearance-none cursor-pointer"
                  style={{
                    background: 'var(--border)',
                    accentColor: 'var(--accent)',
                  }}
                />
                <span className="text-xs" style={{ color: 'var(--text-dim)' }}>
                  24
                </span>
              </div>
            </div>

            {/* Font family */}
            <div>
              <label
                className="text-xs font-medium block mb-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('settings.font')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {editorFonts.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFont(f.id)}
                    className="px-2.5 py-1.5 text-xs rounded-lg transition-all border"
                    style={{
                      borderColor: font === f.id ? 'var(--accent)' : 'var(--border)',
                      background: font === f.id ? 'var(--accent-muted)' : 'var(--bg-base)',
                      color: font === f.id ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {t(`editorFont.${f.id}`)}
                  </button>
                ))}
              </div>
            </div>

            {/* Auto save */}
            <div className="flex items-center gap-2.5">
              <button
                id="settings-autosave-switch"
                type="button"
                role="switch"
                aria-checked={autoSave}
                aria-label={t('settings.autoSave')}
                onClick={() => useEditorStore.getState().setAutoSave(!autoSave)}
                className="w-8 h-4 rounded-full transition-colors relative shrink-0 cursor-pointer"
                style={{
                  background: autoSave ? 'var(--accent)' : 'var(--border)',
                }}
              >
                <span
                  className="w-3 h-3 rounded-full bg-white absolute top-0.5 transition-all block"
                  style={{ left: autoSave ? '18px' : '2px' }}
                />
              </button>
              <label
                htmlFor="settings-autosave-switch"
                className="text-xs font-medium cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('settings.autoSave')}
              </label>
            </div>

            <div>
              <label className="text-xs font-medium block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('settings.autoSaveDelay')}
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min="500"
                  max="10000"
                  step="500"
                  value={autoSaveDelay}
                  onChange={(e) => setAutoSaveDelay(Number(e.target.value))}
                  className="flex-1 h-1.5 rounded-full appearance-none cursor-pointer"
                  style={{ background: 'var(--border)', accentColor: 'var(--accent)' }}
                />
                <span className="w-14 text-right text-xs" style={{ color: 'var(--text-dim)' }}>
                  {(autoSaveDelay / 1000).toFixed(1)}s
                </span>
              </div>
            </div>
          </>
        )}

        {activeTab === 'theme' && (
          <>
            {/* Editor theme */}
            <div>
              <label
                className="text-xs font-medium block mb-2"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('settings.theme')}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {editorThemes.map((th) => (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => setTheme(th.id)}
                    className="flex items-center gap-2 px-3 py-2.5 text-xs rounded-lg transition-all border text-left"
                    style={{
                      borderColor: theme === th.id ? 'var(--accent)' : 'var(--border)',
                      background: theme === th.id ? 'var(--accent-muted)' : 'var(--bg-base)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke={th.iconColor}
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    >
                      <path d={th.iconPath} />
                    </svg>
                    <span className="truncate">{t(`editorTheme.${th.id}`)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Highlight theme */}
            <div>
              <label
                className="text-xs font-medium block mb-2"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('settings.highlightTheme')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {highlightThemes.map((ht) => (
                  <button
                    key={ht.id}
                    type="button"
                    onClick={() => setHighlightTheme(ht.id)}
                    className="px-2.5 py-1.5 text-xs rounded-lg transition-all border"
                    style={{
                      borderColor: highlightTheme === ht.id ? 'var(--accent)' : 'var(--border)',
                      background:
                        highlightTheme === ht.id ? 'var(--accent-muted)' : 'var(--bg-base)',
                      color: highlightTheme === ht.id ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {ht.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {activeTab === 'language' && (
          <div>
            <label
              className="text-xs font-medium block mb-2"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('settings.language')}
            </label>
            <div className="flex gap-2">
              {(['en', 'zh'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguage(lang)}
                  className="flex-1 px-4 py-3 text-sm rounded-lg transition-all border text-center"
                  style={{
                    borderColor: language === lang ? 'var(--accent)' : 'var(--border)',
                    background: language === lang ? 'var(--accent-muted)' : 'var(--bg-base)',
                    color: language === lang ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {lang === 'en' ? 'English' : '中文'}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default SettingsDialog;
