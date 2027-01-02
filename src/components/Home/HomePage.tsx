import type { ReactNode } from 'react'
import { formatShortcut, useT } from '../../lib/i18n'
import { createNewDocument, openFileFromDialog, openFolderFromDialog, openRecentFile, openRecentFolder } from '../../lib/workspaceActions'
import { useEditorStore } from '../../stores/editorStore'
import { BrandMarkIcon, CommandIcon, FileDocIcon, FolderIcon, NewDocIcon } from '../Common/Icons'

interface Props {
  onOpenCommandPalette: () => void
}

function basename(path: string) {
  return path.split(/[/\\]/).filter(Boolean).pop() || path
}

function QuickAction({
  title,
  description,
  shortcut,
  onClick,
  children,
}: {
  title: string
  description: string
  shortcut?: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center gap-3.5 rounded-[var(--radius-control)] px-3 py-2.5 text-left transition-colors duration-150 w-full hover:bg-[var(--bg-hover)]"
      style={{ color: 'var(--text-primary)' }}
    >
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] border transition-colors duration-150"
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-secondary)',
          boxShadow: 'var(--shadow-xs)',
        }}
      >
        {children}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium leading-5">{title}</span>
        <span className="block text-xs leading-4" style={{ color: 'var(--text-dim)' }}>{description}</span>
      </span>
      {shortcut && (
        <kbd
          className="shrink-0 rounded-[var(--radius-micro)] px-1.5 py-0.5 text-[10.5px] font-mono font-medium"
          style={{
            background: 'var(--bg-base)',
            color: 'var(--text-dim)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {shortcut}
        </kbd>
      )}
    </button>
  )
}

function RecentList({
  title,
  items,
  emptyText,
  kind,
  onOpen,
}: {
  title: string
  items: string[]
  emptyText: string
  kind: 'file' | 'folder'
  onOpen: (path: string) => void
}) {
  return (
    <section className="min-w-0">
      <h3 className="text-xs font-medium mb-2 px-2.5" style={{ color: 'var(--text-dim)' }}>
        {title}
      </h3>
      <div className="space-y-0.5">
        {items.length === 0 ? (
          <div className="px-2.5 py-2 text-xs" style={{ color: 'var(--text-dim)' }}>{emptyText}</div>
        ) : items.map((path) => (
          <button
            key={path}
            type="button"
            onClick={() => onOpen(path)}
            className="group flex items-start gap-2.5 w-full rounded-[var(--radius-control)] px-2.5 py-2 text-left transition-colors duration-100 hover:bg-[var(--bg-hover)]"
          >
            <span className="mt-0.5 shrink-0" style={{ color: 'var(--text-dim)' }}>
              {kind === 'folder' ? <FolderIcon size={14} /> : <FileDocIcon size={14} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium leading-5" style={{ color: 'var(--text-primary)' }}>
                {basename(path)}
              </span>
              <span className="block truncate text-[11px] leading-4" style={{ color: 'var(--text-dim)' }}>
                {path}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

export function HomePage({ onOpenCommandPalette }: Props) {
  const t = useT()
  const recentFiles = useEditorStore((s) => s.recentFiles)
  const recentFolders = useEditorStore((s) => s.recentFolders)

  return (
    <div className="flex-1 overflow-y-auto" style={{ background: 'var(--bg-elevated)' }}>
      <div className="mx-auto grid min-h-full max-w-5xl grid-cols-1 gap-10 px-8 py-12 md:grid-cols-[1.1fr_1fr] md:gap-14 md:px-12">
        {/* ——— 左列：品牌与快速操作 ——— */}
        <div className="flex flex-col justify-center">
          <div className="mb-3 flex items-center gap-3">
            <span className="shrink-0 flex items-center justify-center">
              <BrandMarkIcon size={34} />
            </span>
            <div className="flex items-baseline gap-2.5">
              <h1
                className="text-[26px] font-semibold tracking-tight leading-none"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('brand.name')}
              </h1>
            </div>
          </div>
          <p className="mb-8 mt-1.5 max-w-md text-[14px] leading-6" style={{ color: 'var(--text-secondary)' }}>
            {t('home.subtitle')}
          </p>

          <div className="space-y-1">
            <QuickAction
              title={t('home.openFolder')}
              description={t('home.openFolderDesc')}
              shortcut={formatShortcut('Ctrl+Shift+O')}
              onClick={() => { void openFolderFromDialog() }}
            >
              <FolderIcon size={15} />
            </QuickAction>
            <QuickAction
              title={t('home.openFile')}
              description={t('home.openFileDesc')}
              shortcut={formatShortcut('Ctrl+O')}
              onClick={() => { void openFileFromDialog() }}
            >
              <FileDocIcon size={15} />
            </QuickAction>
            <QuickAction
              title={t('home.newDocument')}
              description={t('home.newDocumentDesc')}
              shortcut={formatShortcut('Ctrl+N')}
              onClick={() => { void createNewDocument() }}
            >
              <NewDocIcon size={15} />
            </QuickAction>
            <QuickAction
              title={t('home.commandPalette')}
              description={t('home.commandPaletteDesc')}
              shortcut={formatShortcut('Ctrl+Shift+P')}
              onClick={onOpenCommandPalette}
            >
              <CommandIcon size={15} />
            </QuickAction>
          </div>
        </div>

        {/* ——— 右列：最近记录 ——— */}
        <div
          className="flex flex-col justify-center border-t pt-8 md:border-t-0 md:pt-0 md:border-l md:pl-10"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="space-y-7">
            <RecentList
              title={t('home.recentFiles')}
              emptyText={t('home.noRecentFiles')}
              kind="file"
              items={recentFiles.slice(0, 5)}
              onOpen={(path) => { void openRecentFile(path) }}
            />
            <RecentList
              title={t('home.recentFolders')}
              emptyText={t('home.noRecentFolders')}
              kind="folder"
              items={recentFolders.slice(0, 5)}
              onOpen={openRecentFolder}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
