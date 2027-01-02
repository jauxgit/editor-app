import { Fragment, useMemo } from 'react';
import { useT } from '../../lib/i18n';
import {
  GITHUB_RELEASES,
  parseReleaseNotes,
  type ReleaseNoteBlock,
  type ReleaseNoteInline,
} from '../../lib/update';
import { useEditorStore } from '../../stores/editorStore';
import { useUpdateStore } from '../../stores/updateStore';
import { BrandMarkIcon } from './Icons';
import { Modal, ModalCloseButton } from './Modal';

function formatPublishedDate(raw: string | null, lang: 'en' | 'zh'): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(parsed);
  } catch {
    return raw.slice(0, 10);
  }
}

function isDistinctReleaseName(releaseName: string, latestVersion: string): boolean {
  const trimmed = releaseName.trim();
  if (!trimmed) return false;
  const normName = trimmed.replace(/^v/i, '').toLowerCase();
  const normVer = latestVersion.replace(/^v/i, '').toLowerCase();
  return normName !== normVer && !normName.endsWith(`v${normVer}`) && normName !== `markedit v${normVer}`;
}

function renderInlines(inlines: ReleaseNoteInline[]) {
  return inlines.map((seg, idx) => {
    switch (seg.type) {
      case 'text':
        return <Fragment key={idx}>{seg.text}</Fragment>;
      case 'strong':
        return (
          <strong key={idx} className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            {seg.text}
          </strong>
        );
      case 'code':
        return (
          <code
            key={idx}
            className="px-1.5 py-0.5 rounded-[var(--radius-micro)] font-mono text-[11.5px] border"
            style={{
              background: 'var(--bg-base)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            {seg.text}
          </code>
        );
      case 'link':
        return (
          <a
            key={idx}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 decoration-1 transition-opacity hover:opacity-80"
            style={{ color: 'var(--accent-ink)' }}
          >
            {seg.text}
          </a>
        );
    }
  });
}

function renderBlock(block: ReleaseNoteBlock, idx: number) {
  switch (block.type) {
    case 'heading': {
      const cls =
        block.level === 1
          ? 'text-[15px] font-semibold mt-4 mb-2 first:mt-0'
          : block.level === 2
            ? 'text-[13.5px] font-semibold mt-4 mb-1.5 first:mt-0'
            : 'text-[12.5px] font-semibold mt-3 mb-1 first:mt-0';
      return (
        <div key={idx} role="heading" aria-level={block.level} className={cls} style={{ color: 'var(--text-primary)' }}>
          {renderInlines(block.inlines)}
        </div>
      );
    }
    case 'paragraph':
      return (
        <p key={idx} className="text-[13px] leading-relaxed my-2 first:mt-0 last:mb-0" style={{ color: 'var(--text-secondary)' }}>
          {renderInlines(block.inlines)}
        </p>
      );
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      const listCls = block.ordered
        ? 'list-decimal pl-5 my-2 space-y-1.5 text-[13px] leading-relaxed'
        : 'list-disc pl-5 my-2 space-y-1.5 text-[13px] leading-relaxed';
      return (
        <Tag key={idx} className={listCls} style={{ color: 'var(--text-secondary)' }}>
          {block.items.map((item, itemIdx) => (
            <li key={itemIdx} className="pl-0.5 marker:text-[var(--text-dim)]">
              {renderInlines(item)}
            </li>
          ))}
        </Tag>
      );
    }
    case 'code':
      return (
        <pre
          key={idx}
          className="my-2.5 p-3 rounded-[var(--radius-control)] border overflow-x-auto font-mono text-[11.5px] leading-relaxed"
          style={{
            background: 'var(--bg-base)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          <code>{block.text}</code>
        </pre>
      );
    case 'divider':
      return <hr key={idx} className="my-3 border-0 border-t" style={{ borderColor: 'var(--border-subtle)' }} />;
  }
}

export function UpdateNotesDialog() {
  const t = useT();
  const language = useEditorStore((s) => s.language);

  const showNotesModal = useUpdateStore((s) => s.showNotesModal);
  const status = useUpdateStore((s) => s.status);
  const currentVersion = useUpdateStore((s) => s.currentVersion);
  const latestVersion = useUpdateStore((s) => s.latestVersion);
  const releaseName = useUpdateStore((s) => s.releaseName);
  const releaseNotes = useUpdateStore((s) => s.releaseNotes);
  const publishedAt = useUpdateStore((s) => s.publishedAt);
  const releaseUrl = useUpdateStore((s) => s.releaseUrl);
  const progress = useUpdateStore((s) => s.progress);
  const error = useUpdateStore((s) => s.error);
  const assets = useUpdateStore((s) => s.assets);
  const closeNotesModal = useUpdateStore((s) => s.closeNotesModal);
  const startDownload = useUpdateStore((s) => s.startDownload);
  const installAndRestart = useUpdateStore((s) => s.installAndRestart);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);

  const blocks = useMemo(() => parseReleaseNotes(releaseNotes), [releaseNotes]);
  const formattedDate = useMemo(
    () => formatPublishedDate(publishedAt, language),
    [publishedAt, language],
  );
  const showSubtitleName = isDistinctReleaseName(releaseName, latestVersion);
  const targetReleaseUrl = releaseUrl || GITHUB_RELEASES;

  const secondaryBtnClass =
    'px-3 py-1.5 rounded-[var(--radius-control)] text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]';
  const primaryBtnClass =
    'px-3.5 py-1.5 rounded-[var(--radius-control)] text-xs font-medium transition-colors bg-[var(--accent)] hover:bg-[var(--accent-hover)]';

  return (
    <Modal
      isOpen={showNotesModal}
      onClose={closeNotesModal}
      ariaLabelledBy="update-notes-dialog-title"
      maxWidthClass="max-w-lg"
      zIndexClass="z-[72]"
    >
      {/* Header */}
      <div
        className="flex items-start justify-between gap-3 px-5 py-4 border-b"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] border"
            style={{
              background: 'var(--bg-elevated)',
              borderColor: 'var(--border-hairline)',
              boxShadow: 'var(--shadow-xs)',
            }}
          >
            <BrandMarkIcon size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="update-notes-dialog-title"
                className="text-[15px] font-semibold tracking-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('updateNotes.title')}
              </h2>
              {latestVersion && (
                <span
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[var(--radius-micro)] border font-mono text-[11px] tabular-nums"
                  style={{
                    background: 'var(--bg-elevated)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ background: 'var(--accent)' }}
                  />
                  {t('updateNotes.versionArrow', { from: currentVersion, to: latestVersion })}
                </span>
              )}
            </div>
            {(showSubtitleName || formattedDate) && (
              <div
                className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs"
                style={{ color: 'var(--text-dim)' }}
              >
                {showSubtitleName && (
                  <span className="truncate font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {releaseName.trim()}
                  </span>
                )}
                {formattedDate && (
                  <span className="tabular-nums">{t('updateNotes.publishedAt', { date: formattedDate })}</span>
                )}
              </div>
            )}
          </div>
        </div>
        <ModalCloseButton onClick={closeNotesModal} ariaLabel={t('about.close')} />
      </div>

      {/* Scrollable Release Notes Body */}
      <div className="max-h-[52vh] overflow-y-auto px-5 py-4">
        {blocks.length === 0 ? (
          <div
            className="py-8 text-center text-xs leading-relaxed"
            style={{ color: 'var(--text-dim)' }}
          >
            {t('updateNotes.empty')}
          </div>
        ) : (
          <div>{blocks.map((block, idx) => renderBlock(block, idx))}</div>
        )}
      </div>

      {/* Fixed Footer */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <a
          href={targetReleaseUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium no-underline transition-colors hover:underline underline-offset-2"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>{t('updateNotes.viewOnGithub')}</span>
          <svg
            width="11"
            height="11"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 3h7v7M13 3L4 12" />
          </svg>
        </a>

        <div className="flex items-center gap-2 ml-auto">
          {status === 'available' && (
            <>
              <button
                type="button"
                onClick={closeNotesModal}
                className={secondaryBtnClass}
                style={{
                  background: 'var(--bg-elevated)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t('updateNotes.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void startDownload()}
                className={primaryBtnClass}
                style={{ color: 'var(--accent-contrast)' }}
              >
                {t('updateNotes.updateNow')}
              </button>
            </>
          )}

          {status === 'downloading' && (
            <>
              <div className="flex items-center gap-2 min-w-[140px]">
                <div
                  className="h-1.5 w-20 overflow-hidden rounded-full shrink-0"
                  style={{ background: 'var(--bg-active)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${progress}%`, background: 'var(--accent)' }}
                  />
                </div>
                <span className="text-xs tabular-nums whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                  {t('updateNotes.downloading', { percent: progress })}
                </span>
              </div>
              <button
                type="button"
                onClick={closeNotesModal}
                className={secondaryBtnClass}
                style={{
                  background: 'var(--bg-elevated)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t('updateNotes.hideToCorner')}
              </button>
            </>
          )}

          {status === 'ready' && (
            <>
              <button
                type="button"
                onClick={closeNotesModal}
                className={secondaryBtnClass}
                style={{
                  background: 'var(--bg-elevated)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t('updateNotes.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void installAndRestart()}
                className={primaryBtnClass}
                style={{ color: 'var(--accent-contrast)' }}
              >
                {t('updateNotes.restartNow')}
              </button>
            </>
          )}

          {status === 'error' && (
            <>
              {error && (
                <span
                  className="max-w-[150px] truncate font-mono text-[11px]"
                  style={{ color: 'var(--status-danger)' }}
                  title={error}
                >
                  {error}
                </span>
              )}
              <button
                type="button"
                onClick={closeNotesModal}
                className={secondaryBtnClass}
                style={{
                  background: 'var(--bg-elevated)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t('updateNotes.cancel')}
              </button>
              <button
                type="button"
                onClick={() =>
                  void (assets.length > 0 ? startDownload() : checkForUpdates({ silent: false }))
                }
                className={primaryBtnClass}
                style={{ color: 'var(--accent-contrast)' }}
              >
                {t('updateNotes.retry')}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

export default UpdateNotesDialog;
