import { useUpdateStore } from '../../stores/updateStore'
import { useT } from '../../lib/i18n'

export function UpdateToast() {
  const t = useT()
  const showPrompt = useUpdateStore((s) => s.showPrompt)
  const status = useUpdateStore((s) => s.status)
  const latestVersion = useUpdateStore((s) => s.latestVersion)
  const progress = useUpdateStore((s) => s.progress)
  const assets = useUpdateStore((s) => s.assets)
  const error = useUpdateStore((s) => s.error)
  const startDownload = useUpdateStore((s) => s.startDownload)
  const installAndRestart = useUpdateStore((s) => s.installAndRestart)
  const dismissPrompt = useUpdateStore((s) => s.dismissPrompt)
  const openNotesModal = useUpdateStore((s) => s.openNotesModal)
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates)

  if (!showPrompt) return null
  // Don't show toast for "already latest" — About dialog handles that
  if (status === 'idle' || status === 'latest' || status === 'checking') return null

  const accent =
    status === 'error' ? 'var(--status-danger)' : status === 'ready' ? 'var(--status-success)' : 'var(--accent)'

  return (
    <div
      data-update-toast
      className="fixed right-4 bottom-8 z-[71] w-[min(360px,calc(100vw-2rem))] pointer-events-none"
    >
      <div
        className="pointer-events-auto rounded-[var(--radius-sheet)] border px-3.5 py-3 transition-all"
        style={{
          background: 'var(--bg-elevated)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-primary)',
          boxShadow: 'var(--shadow-float)',
        }}
      >
        <div className="flex items-start gap-2.5">
          <span
            className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
            style={{ color: accent, background: 'var(--bg-base)' }}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {status === 'error' ? (
                <path d="M4 4l8 8M12 4l-8 8" />
              ) : status === 'ready' ? (
                <path d="M3 8.5 6.5 12 13 4.5" />
              ) : (
                <>
                  <path d="M8 2v8" />
                  <path d="M5 7l3 3 3-3" />
                  <path d="M3 13h10" />
                </>
              )}
            </svg>
          </span>

          <div className="min-w-0 flex-1">
            {status === 'available' && (
              <>
                <div className="text-sm font-medium leading-5">
                  {t('toast.updateAvailable', { version: latestVersion })}
                </div>
                <div className="mt-0.5 text-xs leading-4" style={{ color: 'var(--text-dim)' }}>
                  {t('toast.updateAvailableDetail')}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <button
                    onClick={() => void startDownload()}
                    className="rounded-[var(--radius-micro)] px-2.5 py-1 text-xs font-medium transition-colors"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--accent-hover)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--accent)')}
                  >
                    {t('toast.updateDownload')}
                  </button>
                  {latestVersion && (
                    <button
                      onClick={openNotesModal}
                      className="rounded-[var(--radius-micro)] px-2.5 py-1 text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ background: 'var(--bg-base)', borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }}
                    >
                      {t('toast.updateDetails')}
                    </button>
                  )}
                  <button
                    onClick={dismissPrompt}
                    className="rounded-[var(--radius-micro)] px-2.5 py-1 text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ background: 'var(--bg-base)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                  >
                    {t('toast.updateLater')}
                  </button>
                </div>
              </>
            )}

            {status === 'downloading' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-medium leading-5 truncate">
                    {t('toast.updateDownloading', { percent: progress })}
                  </div>
                  {latestVersion && (
                    <button
                      onClick={openNotesModal}
                      className="shrink-0 rounded-[var(--radius-micro)] px-2 py-0.5 text-[11px] font-medium border transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ background: 'var(--bg-base)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                    >
                      {t('toast.updateDetails')}
                    </button>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <div
                    className="h-1.5 flex-1 overflow-hidden rounded-full"
                    style={{ background: 'var(--bg-hover)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${progress}%`, background: 'var(--accent)' }}
                    />
                  </div>
                  <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-dim)' }}>
                    {progress}%
                  </span>
                </div>
              </>
            )}

            {status === 'ready' && (
              <>
                <div className="text-sm font-medium leading-5">{t('toast.updateReady')}</div>
                <div className="mt-0.5 text-xs leading-4" style={{ color: 'var(--text-dim)' }}>
                  {t('toast.updateReadyDetail', { version: latestVersion })}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <button
                    onClick={() => void installAndRestart()}
                    className="rounded-[var(--radius-micro)] px-2.5 py-1 text-xs font-medium transition-colors"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--accent-hover)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--accent)')}
                  >
                    {t('toast.updateRestart')}
                  </button>
                  {latestVersion && (
                    <button
                      onClick={openNotesModal}
                      className="rounded-[var(--radius-micro)] px-2.5 py-1 text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ background: 'var(--bg-base)', borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }}
                    >
                      {t('toast.updateDetails')}
                    </button>
                  )}
                  <button
                    onClick={dismissPrompt}
                    className="rounded-[var(--radius-micro)] px-2.5 py-1 text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ background: 'var(--bg-base)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                  >
                    {t('toast.updateLater')}
                  </button>
                </div>
              </>
            )}

            {status === 'error' && (
              <>
                <div className="text-sm font-medium leading-5">{t('toast.updateFailed')}</div>
                <div className="mt-0.5 text-xs leading-4" style={{ color: 'var(--text-dim)' }}>
                  {t('toast.updateFailedDetail')}
                </div>
                {error && (
                  <div
                    className="mt-1 text-[11px] font-mono leading-4 break-words line-clamp-2"
                    style={{ color: 'var(--text-dim)' }}
                    title={error}
                  >
                    {error}
                  </div>
                )}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <button
                    onClick={() =>
                      void (assets.length > 0 ? startDownload() : checkForUpdates({ silent: false }))
                    }
                    className="rounded-[var(--radius-micro)] px-2.5 py-1 text-xs font-medium transition-colors"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    {assets.length > 0 ? t('toast.updateDownload') : t('about.checkUpdate')}
                  </button>
                  {latestVersion && (
                    <button
                      onClick={openNotesModal}
                      className="rounded-[var(--radius-micro)] px-2.5 py-1 text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ background: 'var(--bg-base)', borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }}
                    >
                      {t('toast.updateDetails')}
                    </button>
                  )}
                  <button
                    onClick={dismissPrompt}
                    className="rounded-[var(--radius-micro)] px-2.5 py-1 text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ background: 'var(--bg-base)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                  >
                    {t('toast.updateLater')}
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            onClick={dismissPrompt}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-micro)] transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-dim)' }}
            aria-label={t('toast.dismiss')}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <line x1="2" y1="2" x2="8" y2="8" />
              <line x1="8" y1="2" x2="2" y2="8" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}
