import { useCallback } from 'react';
import { useT } from '../../lib/i18n';
import { APP_VERSION, GITHUB_RELEASES, GITHUB_URL } from '../../lib/update';
import { useUpdateStore } from '../../stores/updateStore';
import { BrandMarkIcon } from '../Common/Icons';
import { Modal, ModalCloseButton } from '../Common/Modal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const GITHUB_REPO_URL = GITHUB_URL || 'https://github.com/jauxgit/editor-app';

export function AboutDialog({ isOpen, onClose }: Props) {
  const t = useT();

  const status = useUpdateStore((s) => s.status);
  const latestVersion = useUpdateStore((s) => s.latestVersion);
  const progress = useUpdateStore((s) => s.progress);
  const assets = useUpdateStore((s) => s.assets);
  const error = useUpdateStore((s) => s.error);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const startDownload = useUpdateStore((s) => s.startDownload);
  const installAndRestart = useUpdateStore((s) => s.installAndRestart);
  const openNotesModal = useUpdateStore((s) => s.openNotesModal);

  const handleCheck = useCallback(() => {
    void checkForUpdates({ silent: false });
  }, [checkForUpdates]);

  const handleOpenNotes = useCallback(() => {
    onClose();
    openNotesModal();
  }, [onClose, openNotesModal]);

  const primaryBtnClass =
    'w-full py-2 rounded-[var(--radius-control)] text-xs font-medium transition-colors bg-[var(--accent)] hover:bg-[var(--accent-hover)]';

  const renderUpdateButton = () => {
    const baseStyle = { color: 'var(--accent-contrast)' };

    switch (status) {
      case 'idle':
        return (
          <button type="button" onClick={handleCheck} className={primaryBtnClass} style={baseStyle}>
            {t('about.checkUpdate')}
          </button>
        );
      case 'checking':
        return (
          <button
            type="button"
            className="w-full py-2 rounded-[var(--radius-control)] text-xs font-medium transition-colors bg-[var(--accent)] opacity-60"
            style={baseStyle}
            disabled
          >
            <span className="inline-flex items-center gap-2">
              <svg className="animate-spin" width="13" height="13" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.3" />
                <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
              {t('about.checking')}
            </span>
          </button>
        );
      case 'latest':
        return (
          <div className="text-center text-xs" style={{ color: 'var(--text-dim)' }}>
            {t('about.latest', { version: APP_VERSION })}
          </div>
        );
      case 'available':
        return (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => void startDownload()}
              className={`${primaryBtnClass} inline-flex items-center justify-center gap-2`}
              style={baseStyle}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              {t('about.download')} (v{latestVersion})
            </button>
            <button
              type="button"
              onClick={handleOpenNotes}
              className="w-full py-1.5 rounded-[var(--radius-control)] text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                background: 'var(--bg-base)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              {t('toast.updateDetails')}
            </button>
          </div>
        );
      case 'downloading':
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              <span className="flex-1 truncate">{t('about.downloading', { percent: progress })}</span>
              {latestVersion && (
                <button
                  type="button"
                  onClick={handleOpenNotes}
                  className="shrink-0 rounded-[var(--radius-micro)] px-2 py-0.5 text-[11px] font-medium border transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    background: 'var(--bg-base)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {t('toast.updateDetails')}
                </button>
              )}
            </div>
            <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-base)' }}>
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: progress + '%', background: 'var(--accent)' }}
              />
            </div>
          </div>
        );
      case 'ready':
        return (
          <div className="space-y-2">
            <div className="text-center text-xs" style={{ color: 'var(--text-dim)' }}>
              {t('about.downloadComplete')}
            </div>
            <button type="button" onClick={() => void installAndRestart()} className={primaryBtnClass} style={baseStyle}>
              {t('about.restartToUpdate')}
            </button>
            {latestVersion && (
              <button
                type="button"
                onClick={handleOpenNotes}
                className="w-full py-1.5 rounded-[var(--radius-control)] text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  background: 'var(--bg-base)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t('toast.updateDetails')}
              </button>
            )}
          </div>
        );
      case 'error':
        return (
          <div className="space-y-2">
            <div className="text-center text-xs" style={{ color: 'var(--text-dim)' }}>
              {t('about.checkFailed')}
            </div>
            {error && (
              <div
                className="text-center text-[11px] font-mono break-words line-clamp-2"
                style={{ color: 'var(--text-dim)' }}
                title={error}
              >
                {error}
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (assets.length > 0) void startDownload();
                  else handleCheck();
                }}
                className="flex-1 py-2 rounded-[var(--radius-control)] text-xs font-medium transition-colors bg-[var(--accent)] hover:bg-[var(--accent-hover)]"
                style={baseStyle}
              >
                {assets.length > 0 ? t('about.download') : t('about.checkUpdate')}
              </button>
              <a
                href={GITHUB_RELEASES}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-2 rounded-[var(--radius-control)] text-xs font-medium transition-colors text-center no-underline border hover:bg-[var(--bg-hover)]"
                style={{
                  background: 'var(--bg-base)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {t('about.download')}
              </a>
            </div>
          </div>
        );
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="about-dialog-title"
      maxWidthClass="max-w-sm"
    >
      {/* Header with close */}
      <div className="relative flex flex-col items-center pt-7 pb-5 px-6 border-b" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        <div className="absolute top-3 right-3">
          <ModalCloseButton onClick={onClose} ariaLabel={t('about.close')} />
        </div>
        <div className="mb-3">
          <BrandMarkIcon size={44} />
        </div>

        <h1 id="about-dialog-title" className="text-[16px] font-semibold tracking-tight">
          MarkEdit · 码记
        </h1>

        <span className="text-xs font-mono tabular-nums mt-0.5" style={{ color: 'var(--text-dim)' }}>
          v{APP_VERSION}
        </span>
      </div>

      {/* Body */}
      <div className="px-6 py-5 space-y-4">
        <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {t('about.description')}
        </p>

        <div className="flex items-center justify-between pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2.5">
            <div
              className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium shrink-0 border"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              J
            </div>
            <div>
              <div className="text-xs font-medium">JAUX</div>
              <div className="text-[11px]" style={{ color: 'var(--text-dim)' }}>
                {t('about.author')}
              </div>
            </div>
          </div>

          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-control)] text-xs border transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              background: 'var(--bg-base)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" opacity="0.8">
              <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
            </svg>
            <span>GitHub</span>
          </a>
        </div>

        <div className="pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          {renderUpdateButton()}
        </div>
      </div>

      <div className="px-6 pb-5">
        <button
          type="button"
          onClick={onClose}
          className="w-full py-2 rounded-[var(--radius-control)] text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            background: 'var(--bg-base)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          {t('about.close')}
        </button>
      </div>
    </Modal>
  );
}

export default AboutDialog;
