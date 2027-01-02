import { useState } from 'react'
import { useT } from '../../lib/i18n'
import {
  loadPdfPreferences,
  savePdfPreferences,
  type PdfExportPreferences,
  type PdfMarginPreset,
  type PdfPageSize,
} from '../../lib/export/types'
import { Modal, ModalCloseButton } from '../Common/Modal'

interface Props {
  isOpen: boolean
  onClose: () => void
  onConfirm: (prefs: PdfExportPreferences) => void
}

const PAGE_SIZES: PdfPageSize[] = ['A4', 'Letter', 'Legal', 'A3', 'A5']
const MARGIN_PRESETS: PdfMarginPreset[] = ['default', 'narrow', 'wide', 'none']

export function ExportPdfDialog({ isOpen, onClose, onConfirm }: Props) {
  const t = useT()
  const [prefs, setPrefs] = useState<PdfExportPreferences>(() => loadPdfPreferences())
  const [prevOpen, setPrevOpen] = useState(isOpen)

  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen)
    if (isOpen) {
      setPrefs(loadPdfPreferences())
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    savePdfPreferences(prefs)
    onClose()
    onConfirm(prefs)
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="export-pdf-dialog-title"
      maxWidthClass="max-w-sm"
    >
      <form onSubmit={handleSubmit}>
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h2 id="export-pdf-dialog-title" className="text-[14px] font-semibold tracking-tight">
            {t('pdfDialog.title')}
          </h2>
          <ModalCloseButton onClick={onClose} ariaLabel={t('about.close')} />
        </div>

        <div className="px-5 py-4 space-y-4 text-xs">
          {/* Page Size */}
          <div className="space-y-1.5">
            <label
              htmlFor="pdf-page-size"
              className="block font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('pdfDialog.pageSize')}
            </label>
            <select
              id="pdf-page-size"
              value={prefs.pageSize}
              onChange={(e) => setPrefs((p) => ({ ...p, pageSize: e.target.value as PdfPageSize }))}
              className="w-full rounded-[var(--radius-control)] border px-2.5 py-1.5 text-xs"
              style={{
                background: 'var(--bg-base)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>

          {/* Orientation */}
          <div className="space-y-1.5">
            <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              {t('pdfDialog.orientation')}
            </div>
            <div
              className="grid grid-cols-2 gap-1 p-0.5 rounded-[var(--radius-control)] border"
              style={{ background: 'var(--bg-base)', borderColor: 'var(--border-hairline)' }}
            >
              {[
                { label: t('pdfDialog.portrait'), landscape: false },
                { label: t('pdfDialog.landscape'), landscape: true },
              ].map((opt) => {
                const active = prefs.landscape === opt.landscape
                return (
                  <button
                    key={String(opt.landscape)}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPrefs((p) => ({ ...p, landscape: opt.landscape }))}
                    className="py-1.5 rounded-[var(--radius-micro)] text-xs transition-colors"
                    style={{
                      background: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-dim)',
                      boxShadow: active ? 'var(--shadow-xs)' : 'none',
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Margins */}
          <div className="space-y-1.5">
            <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              {t('pdfDialog.margins')}
            </div>
            <div
              className="grid grid-cols-4 gap-1 p-0.5 rounded-[var(--radius-control)] border"
              style={{ background: 'var(--bg-base)', borderColor: 'var(--border-hairline)' }}
            >
              {MARGIN_PRESETS.map((preset) => {
                const active = prefs.marginsType === preset
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPrefs((p) => ({ ...p, marginsType: preset }))}
                    className="py-1.5 rounded-[var(--radius-micro)] text-xs transition-colors"
                    style={{
                      background: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-dim)',
                      boxShadow: active ? 'var(--shadow-xs)' : 'none',
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    {t(`pdfDialog.margin.${preset}`)}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Toggles */}
          <div
            className="space-y-2.5 pt-2 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <label
              className={`flex items-center justify-between gap-3 ${
                prefs.marginsType === 'none' ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <span style={{ color: 'var(--text-primary)' }}>{t('pdfDialog.headerFooter')}</span>
              <input
                type="checkbox"
                checked={prefs.displayHeaderFooter && prefs.marginsType !== 'none'}
                disabled={prefs.marginsType === 'none'}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, displayHeaderFooter: e.target.checked }))
                }
                className="accent-[var(--accent)]"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div style={{ color: 'var(--text-primary)' }}>{t('pdfDialog.forceLightTheme')}</div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-dim)' }}>
                  {t('pdfDialog.forceLightThemeHint')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.forceLightTheme}
                onChange={(e) => setPrefs((p) => ({ ...p, forceLightTheme: e.target.checked }))}
                className="accent-[var(--accent)] shrink-0"
              />
            </label>
          </div>
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-3.5 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-[var(--radius-control)] text-xs font-medium border transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              background: 'var(--bg-base)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {t('pdfDialog.cancel')}
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 rounded-[var(--radius-control)] text-xs font-medium transition-colors bg-[var(--accent)] hover:bg-[var(--accent-hover)]"
            style={{ color: 'var(--accent-contrast)' }}
          >
            {t('pdfDialog.export')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export default ExportPdfDialog
