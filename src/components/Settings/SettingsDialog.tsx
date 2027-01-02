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
        className="flex items-center justify-between px-5 py-3.5 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <h2 id="settings-dialog-title" className="text-[15px] font-semibold tracking-tight">
          {t('settings.title')}
        </h2>
        <ModalCloseButton onClick={onClose} ariaLabel={t('about.close')} />
      </div>

      {/* Segmented Tabs */}
      <div className="px-5 pt-3 pb-1 shrink-0">
        <div
          role="tablist"
          className="inline-flex p-0.5 rounded-[var(--radius-control)] border"
          style={{
            background: 'var(--bg-base)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {(['editor', 'theme', 'language'] as SettingsTab[]).map((tab) => {
            const isSelected = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab)}
                className="px-3.5 py-1.5 text-xs rounded-[var(--radius-micro)] transition-all duration-150"
                style={{
                  color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  background: isSelected ? 'var(--bg-elevated)' : 'transparent',
                  boxShadow: isSelected ? 'var(--shadow-xs)' : 'none',
                  fontWeight: isSelected ? 500 : 400,
                }}
              >
                {t(`settings.${tab}`)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className="max-h-80 overflow-y-auto px-5 py-4 space-y-5">
        {activeTab === 'editor' && (
          <>
            {/* Font size */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  {t('settings.fontSize')}
                </label>
                <span className="font-mono text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {fontSize}px
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--text-dim)' }}>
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
                    background: 'var(--bg-active)',
                    accentColor: 'var(--accent)',
                  }}
                />
                <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--text-dim)' }}>
                  24
                </span>
              </div>
            </div>

            {/* Font family */}
            <div>
              <label
                className="text-xs font-medium block mb-2"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('settings.font')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {editorFonts.map((f) => {
                  const active = font === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFont(f.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-[var(--radius-control)] transition-all border"
                      style={{
                        borderColor: active ? 'var(--border-strong)' : 'var(--border-hairline)',
                        background: active ? 'var(--bg-elevated)' : 'var(--bg-base)',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        boxShadow: active ? 'var(--shadow-xs)' : 'none',
                        fontWeight: active ? 500 : 400,
                      }}
                    >
                      {active && <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--accent)' }} />}
                      <span>{t(`editorFont.${f.id}`)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Auto save */}
            <div className="pt-1 border-t space-y-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between pt-2">
                <label
                  htmlFor="settings-autosave-switch"
                  className="text-xs font-medium cursor-pointer"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('settings.autoSave')}
                </label>
                <button
                  id="settings-autosave-switch"
                  type="button"
                  role="switch"
                  aria-checked={autoSave}
                  aria-label={t('settings.autoSave')}
                  onClick={() => useEditorStore.getState().setAutoSave(!autoSave)}
                  className="w-8 h-[18px] rounded-full transition-colors relative shrink-0 cursor-pointer"
                  style={{
                    background: autoSave ? 'var(--accent)' : 'var(--bg-active)',
                  }}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full bg-white absolute top-[2px] transition-all block"
                    style={{
                      left: autoSave ? '16px' : '2px',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
                    }}
                  />
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                    {t('settings.autoSaveDelay')}
                  </label>
                  <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {(autoSaveDelay / 1000).toFixed(1)}s
                  </span>
                </div>
                <input
                  type="range"
                  min="500"
                  max="10000"
                  step="500"
                  value={autoSaveDelay}
                  onChange={(e) => setAutoSaveDelay(Number(e.target.value))}
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
                  style={{ background: 'var(--bg-active)', accentColor: 'var(--accent)' }}
                />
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
                style={{ color: 'var(--text-primary)' }}
              >
                {t('settings.theme')}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {editorThemes.map((th) => {
                  const active = theme === th.id;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() => setTheme(th.id)}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs rounded-[var(--radius-control)] transition-all border text-left"
                      style={{
                        borderColor: active ? 'var(--border-strong)' : 'var(--border-hairline)',
                        background: active ? 'var(--bg-elevated)' : 'var(--bg-base)',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        boxShadow: active ? 'var(--shadow-xs)' : 'none',
                        fontWeight: active ? 500 : 400,
                      }}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border"
                        style={{
                          background: th.vars['--bg-elevated'],
                          borderColor: th.iconColor,
                          boxShadow: `inset 0 0 0 2px ${th.iconColor}`,
                        }}
                      />
                      <span className="truncate flex-1">{t(`editorTheme.${th.id}`)}</span>
                      {active && (
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--accent)' }} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Highlight theme */}
            <div>
              <label
                className="text-xs font-medium block mb-2"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('settings.highlightTheme')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {highlightThemes.map((ht) => {
                  const active = highlightTheme === ht.id;
                  return (
                    <button
                      key={ht.id}
                      type="button"
                      onClick={() => setHighlightTheme(ht.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-[var(--radius-control)] transition-all border"
                      style={{
                        borderColor: active ? 'var(--border-strong)' : 'var(--border-hairline)',
                        background: active ? 'var(--bg-elevated)' : 'var(--bg-base)',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        boxShadow: active ? 'var(--shadow-xs)' : 'none',
                        fontWeight: active ? 500 : 400,
                      }}
                    >
                      {active && <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--accent)' }} />}
                      <span>{ht.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {activeTab === 'language' && (
          <div>
            <label
              className="text-xs font-medium block mb-2"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('settings.language')}
            </label>
            <div className="flex gap-2">
              {(['en', 'zh'] as const).map((lang) => {
                const active = language === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setLanguage(lang)}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs rounded-[var(--radius-control)] transition-all border"
                    style={{
                      borderColor: active ? 'var(--border-strong)' : 'var(--border-hairline)',
                      background: active ? 'var(--bg-elevated)' : 'var(--bg-base)',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      boxShadow: active ? 'var(--shadow-xs)' : 'none',
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    {active && <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--accent)' }} />}
                    <span>{lang === 'en' ? 'English' : '中文'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default SettingsDialog;
