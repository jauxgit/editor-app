import { useEffect, useRef, useState } from 'react';
import { editorFonts } from '../../lib/editorFonts';
import { editorThemes } from '../../lib/editorThemes';
import { highlightThemes } from '../../lib/highlightThemes';
import { useT } from '../../lib/i18n';
import { useEditorStore } from '../../stores/editorStore';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

type SettingsTab = 'editor' | 'theme' | 'language';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="switch"]:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0 && el.getAttribute('aria-disabled') !== 'true',
  );
}

export function SettingsDialog({ isOpen, onClose }: Props) {
  const t = useT();
  const [rendered, setRendered] = useState(isOpen);
  const [visible, setVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsTab>('editor');
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  if (isOpen && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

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

  // 进退场动画：关闭时延后 200ms 卸载 DOM，快速重开自动取消旧定时器
  useEffect(() => {
    if (isOpen) {
      const raf = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(raf);
    }
    if (!rendered) return;
    const raf = requestAnimationFrame(() => setVisible(false));
    const timer = window.setTimeout(() => setRendered(false), 200);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [isOpen, rendered]);

  // 仅在弹窗打开时监听 ESC、限制 Tab 焦点陷阱并在关闭时恢复触发点焦点
  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const raf = requestAnimationFrame(() => {
      const focusables = getFocusableElements(dialogRef.current);
      (focusables[0] ?? dialogRef.current)?.focus();
    });

    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = getFocusableElements(dialogRef.current);
      if (focusables.length === 0) {
        e.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !dialogRef.current?.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialogRef.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handler);
      const prev = previousFocusRef.current;
      if (prev && prev.isConnected) {
        requestAnimationFrame(() => prev.focus());
      }
    };
  }, [isOpen]);

  if (!rendered) return null;


  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center transition-all duration-200"
      style={{
        background: visible ? 'rgba(10,8,5,0.5)' : 'rgba(10,8,5,0)',
        pointerEvents: isOpen ? 'auto' : 'none',
      }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
        tabIndex={-1}
        className={`w-full max-w-lg rounded-2xl border overflow-hidden transition-all duration-200 ${visible ? 'mark-ping' : ''}`}
        style={{
          background: 'var(--bg-elevated)',
          borderColor: 'var(--border)',
          color: 'var(--text-primary)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.35), 0 4px 16px rgba(0,0,0,0.12)',
          transform: visible ? 'translateY(0) scale(1)' : 'translateY(18px) scale(0.96)',
          opacity: visible ? 1 : 0,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          <h2 id="settings-dialog-title" className="text-[15px] font-semibold tracking-tight">{t('settings.title')}</h2>
          <button
            type="button"
            aria-label={t('about.close')}
            onClick={onClose}
            className="flex items-center justify-center w-6 h-6 rounded transition-colors"
            style={{ color: 'var(--text-dim)' }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 10 10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            >
              <line x1="2" y1="2" x2="8" y2="8" />
              <line x1="8" y1="2" x2="2" y2="8" />
            </svg>
          </button>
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
                  {highlightThemes.map((theme) => (
                    <button
                      key={theme.id}
                      onClick={() => setHighlightTheme(theme.id)}
                      className="px-2.5 py-1.5 text-xs rounded-lg transition-all border"
                      style={{
                        borderColor: highlightTheme === theme.id ? 'var(--accent)' : 'var(--border)',
                        background:
                          highlightTheme === theme.id ? 'var(--accent-muted)' : 'var(--bg-base)',
                        color: highlightTheme === theme.id ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {theme.label}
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
      </div>
    </div>
  );
}
