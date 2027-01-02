import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isCaseInsensitivePlatform, namesCollide } from '../../lib/commands'
import { useT } from '../../lib/i18n'
import { normalizePath } from '../../lib/pathUtils'
import { createNamedFileInDir, renameEntry, saveTab } from '../../lib/workspaceActions'
import { useToastStore } from '../../stores/toastStore'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import type { FileEntry } from '../../types/electron'
import {
  ChevronIcon,
  CollapseAllIcon,
  EmptyBookIcon,
  FileTypeIcon,
  PlusIcon,
  RefreshIcon,
  SpinnerIcon,
} from '../Common/Icons'
import { ContextMenu, type ContextMenuItem } from '../ContextMenu/index'

const TEXT_EXT_RE = /\.(md|markdown|txt)$/i
const HEADER_BTN_CLASS =
  'flex h-6 w-6 items-center justify-center rounded-[var(--radius-micro)] transition-colors enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--text-primary)] disabled:opacity-35 disabled:cursor-not-allowed'

function basename(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).pop() || path
}

function pathKey(path: string): string {
  const normalized = normalizePath(path)
  const platform = typeof window !== 'undefined' ? window.electronAPI?.platform : undefined
  return isCaseInsensitivePlatform(platform) ? normalized.toLowerCase() : normalized
}

function pathKeyEq(a: string, b: string): boolean {
  return pathKey(a) === pathKey(b)
}

/** 判断 tabPath 是否等于 entryPath 或位于其目录内（按平台大小写规则） */
function isPathUnderEntry(tabPath: string, entryPath: string, isDirectory: boolean): boolean {
  const tabN = pathKey(tabPath)
  const entryN = pathKey(entryPath)
  return tabN === entryN || (isDirectory && tabN.startsWith(entryN + '/'))
}

function getBaseName(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

function InlineNameInput({
  value,
  onChange,
  onConfirm,
  onCancel,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  onConfirm: () => void
  onCancel: () => void
  placeholder?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const doneRef = useRef(false)

  useEffect(() => {
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [])

  const finish = (mode: 'confirm' | 'cancel') => {
    if (doneRef.current) return
    doneRef.current = true
    if (mode === 'confirm') onConfirm()
    else onCancel()
  }

  return (
    <input
      ref={inputRef}
      value={value}
      onChange={e => onChange(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault()
          finish('confirm')
        } else if (e.key === 'Escape') {
          e.preventDefault()
          finish('cancel')
        }
      }}
      onBlur={() => finish('confirm')}
      onClick={e => e.stopPropagation()}
      className="flex-1 min-w-0 px-1 py-0 text-xs rounded outline-none border"
      style={{
        background: 'var(--bg-base)',
        color: 'var(--text-primary)',
        borderColor: 'var(--accent)',
      }}
      placeholder={placeholder}
    />
  )
}

function TreeIndentGuides({ guides }: { guides: boolean[] }) {
  if (guides.length === 0) return null
  return (
    <>
      {guides.map((hasNext, idx) => {
        const isSelfLevel = idx === guides.length - 1
        return (
          <span key={idx} className="relative shrink-0 w-3.5 self-stretch">
            {isSelfLevel ? (
              hasNext ? (
                <>
                  <span
                    className="absolute left-[7px] top-0 bottom-0 w-px"
                    style={{ background: 'var(--border-subtle)' }}
                  />
                  <span
                    className="absolute left-[8px] top-[13px] w-[7px] h-px"
                    style={{ background: 'var(--border-subtle)' }}
                  />
                </>
              ) : (
                <span
                  className="absolute left-[7px] top-0 w-2 h-[14px] rounded-bl-[5px] border-l border-b"
                  style={{ borderColor: 'var(--border-subtle)' }}
                />
              )
            ) : (
              hasNext && (
                <span
                  className="absolute left-[7px] top-0 bottom-0 w-px"
                  style={{ background: 'var(--border-subtle)' }}
                />
              )
            )}
          </span>
        )
      })}
    </>
  )
}

function CreateFileInput({
  guides,
  value,
  onChange,
  onConfirm,
  onCancel,
  placeholder,
}: {
  guides: boolean[]
  value: string
  onChange: (v: string) => void
  onConfirm: () => void
  onCancel: () => void
  placeholder: string
}) {
  return (
    <div
      className="flex items-center gap-1.5 mx-1.5 px-2 h-7"
      onClick={e => e.stopPropagation()}
    >
      <TreeIndentGuides guides={guides} />
      <span className="shrink-0 w-3.5" />
      <FileTypeIcon name="new.md" isDirectory={false} />
      <InlineNameInput
        value={value}
        onChange={onChange}
        onConfirm={onConfirm}
        onCancel={onCancel}
        placeholder={placeholder}
      />
    </div>
  )
}

interface TreeActions {
  onClick: (entry: FileEntry) => void
  onExpand: (entry: FileEntry) => void
  onEnsureChildren: (entry: FileEntry) => void
  onAddFile: (entry: FileEntry) => void
  onRename: (entry: FileEntry, newName: string) => Promise<boolean>
  onContextMenu: (e: React.MouseEvent, entry: FileEntry) => void
  onRenameTriggered: () => void
  onCreateValueChange: (value: string) => void
  onConfirmCreate: () => void
  onCancelCreate: () => void
  addFileLabel: string
  newFilePlaceholder: string
}

interface TreeState {
  activeTabPath: string | null
  expandedDirs: Set<string>
  childrenMap: Record<string, FileEntry[]>
  loadingDirs: Set<string>
  creatingIn: string | null
  createValue: string
  renamingPath: string | null
}

interface TreeNodeRowProps {
  entry: FileEntry
  guides: boolean[]
  isActive: boolean
  isExpanded: boolean
  isLoading: boolean
  isRenamingTrigger: boolean
  actions: TreeActions
}

/** 单行文件树节点，使用 React.memo 隔离无关节点重渲染 */
const TreeNodeRow = memo(function TreeNodeRow({
  entry,
  guides,
  isActive,
  isExpanded,
  isLoading,
  isRenamingTrigger,
  actions,
}: TreeNodeRowProps) {
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [prevTrigger, setPrevTrigger] = useState(false)

  if (isRenamingTrigger !== prevTrigger) {
    setPrevTrigger(isRenamingTrigger)
    if (isRenamingTrigger && !renaming) {
      setRenameValue(getBaseName(entry.name))
      setRenaming(true)
    }
  }

  const startRename = () => {
    setRenameValue(getBaseName(entry.name))
    setRenaming(true)
  }

  const confirmRename = async () => {
    if (!renaming) return
    setRenaming(false)
    actions.onRenameTriggered()
    const trimmed = renameValue.trim()
    if (!trimmed || trimmed === entry.name) return

    const dot = entry.name.lastIndexOf('.')
    const ext = !entry.isDirectory && dot > 0 ? entry.name.slice(dot) : ''
    const newName = !entry.isDirectory && ext && !trimmed.includes('.') ? trimmed + ext : trimmed
    await actions.onRename(entry, newName)
  }

  const cancelRename = () => {
    setRenaming(false)
    actions.onRenameTriggered()
  }

  return (
    <div
      className={`group flex items-center gap-1.5 mx-1.5 px-2 h-7 rounded-[var(--radius-control)] cursor-pointer select-none transition-all duration-100 border ${
        isActive ? '' : 'border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
      }`}
      data-tree-active={isActive ? 'true' : undefined}
      style={{
        background: isActive ? 'var(--bg-elevated)' : 'transparent',
        color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
        borderColor: isActive ? 'var(--border-hairline)' : 'transparent',
        boxShadow: isActive ? 'var(--shadow-xs)' : 'none',
        fontWeight: isActive ? 500 : 400,
      }}
      onDoubleClick={entry.isDirectory ? undefined : startRename}
      onClick={() => {
        if (renaming) return
        if (entry.isDirectory) actions.onExpand(entry)
        else actions.onClick(entry)
      }}
      onContextMenu={e => actions.onContextMenu(e, entry)}
    >
      <TreeIndentGuides guides={guides} />

      <span className="shrink-0 w-3.5 flex justify-center" style={{ color: 'var(--text-dim)' }}>
        {entry.isDirectory && (isLoading ? <SpinnerIcon /> : <ChevronIcon expanded={isExpanded} />)}
      </span>

      <FileTypeIcon name={entry.name} isDirectory={entry.isDirectory} active={isActive} />

      {renaming ? (
        <InlineNameInput
          value={renameValue}
          onChange={setRenameValue}
          onConfirm={() => { void confirmRename() }}
          onCancel={cancelRename}
        />
      ) : (
        <span className={`truncate flex-1 min-w-0 text-xs ${!entry.isDirectory && !TEXT_EXT_RE.test(entry.name) ? 'opacity-50' : ''}`}>
          {entry.name}
        </span>
      )}

      {entry.isDirectory && !renaming && (
        <button
          type="button"
          className="ml-auto flex h-5 w-5 items-center justify-center rounded-[var(--radius-micro)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          style={{ color: 'var(--text-dim)' }}
          onClick={e => {
            e.stopPropagation()
            actions.onAddFile(entry)
          }}
          title={actions.addFileLabel}
          aria-label={actions.addFileLabel}
        >
          <PlusIcon />
        </button>
      )}
    </div>
  )
})

function TreeNode({
  entry,
  guides,
  state,
  actions,
}: {
  entry: FileEntry
  guides: boolean[]
  state: TreeState
  actions: TreeActions
}) {
  const key = pathKey(entry.path)
  const isExpanded = state.expandedDirs.has(key)
  const isLoading = state.loadingDirs.has(key)
  const children = state.childrenMap[key]
  const isActive = !!state.activeTabPath && pathKeyEq(entry.path, state.activeTabPath)
  const isCreatingHere = !!state.creatingIn && pathKeyEq(state.creatingIn, entry.path)

  useEffect(() => {
    if (!entry.isDirectory || !isExpanded) return
    if (children !== undefined || isLoading) return
    actions.onEnsureChildren(entry)
  }, [entry, isExpanded, children, isLoading, actions])

  return (
    <>
      <TreeNodeRow
        entry={entry}
        guides={guides}
        isActive={isActive}
        isExpanded={isExpanded}
        isLoading={isLoading}
        isRenamingTrigger={state.renamingPath === entry.path}
        actions={actions}
      />

      {entry.isDirectory && isExpanded && (
        <div>
          {isCreatingHere && (
            <CreateFileInput
              guides={[...guides, Boolean(children && children.length > 0)]}
              value={state.createValue}
              onChange={actions.onCreateValueChange}
              onConfirm={actions.onConfirmCreate}
              onCancel={actions.onCancelCreate}
              placeholder={actions.newFilePlaceholder}
            />
          )}
          {children === undefined || isLoading ? (
            <div
              className="flex items-center gap-1.5 mx-1.5 px-2 h-6 text-[11px]"
              style={{ color: 'var(--text-dim)' }}
            >
              <TreeIndentGuides guides={[...guides, false]} />
              <span className="pl-5">…</span>
            </div>
          ) : (
            children.map((child, idx) => (
              <TreeNode
                key={child.path}
                entry={child}
                guides={[...guides, idx < children.length - 1]}
                state={state}
                actions={actions}
              />
            ))
          )}
        </div>
      )}
    </>
  )
}

export function FileTree() {
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set())
  const [childrenMap, setChildrenMap] = useState<Record<string, FileEntry[]>>({})
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(new Set())
  const [creatingIn, setCreatingIn] = useState<string | null>(null)
  const [createValue, setCreateValue] = useState('untitled')
  const [renamingPath, setRenamingPath] = useState<string | null>(null)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; entry: FileEntry } | null>(null)

  const createBusyRef = useRef(false)
  const childrenMapRef = useRef(childrenMap)
  const entriesRef = useRef(entries)
  const expandedDirsRef = useRef(expandedDirs)

  useEffect(() => { childrenMapRef.current = childrenMap }, [childrenMap])
  useEffect(() => { entriesRef.current = entries }, [entries])
  useEffect(() => { expandedDirsRef.current = expandedDirs }, [expandedDirs])

  const root = useWorkspaceStore(s => s.root)
  const refreshSignal = useWorkspaceStore(s => s.refreshSignal)
  const openFile = useWorkspaceStore(s => s.openFile)
  const activeTabPath = useWorkspaceStore(s => s.activeTabPath)
  const t = useT()
  const showToast = useToastStore(s => s.showToast)
  const tRef = useRef(t)
  useEffect(() => { tRef.current = t }, [t])

  useEffect(() => {
    let cancelled = false

    const loadRoot = async () => {
      const api = window.electronAPI
      if (!root || !api) {
        if (!cancelled) {
          setEntries([])
          setChildrenMap({})
          setLoadingDirs(new Set())
        }
        return
      }

      try {
        const keyRoot = pathKey(root)
        const saved =
          localStorage.getItem(`markedit-expanded-dirs:${keyRoot}`)
          ?? localStorage.getItem(`markedit-expanded-dirs:${root}`)
        const raw: string[] = saved ? JSON.parse(saved) as string[] : []
        const nextExpanded = new Set(raw.map(pathKey))
        for (const p of expandedDirsRef.current) nextExpanded.add(pathKey(p))

        const nextEntries = await api.listDir(root)
        if (cancelled) return

        // 刷新/切换根目录：清理旧 childrenMap 缓存，仅并发重载当前展开的可见子目录
        const nextMap: Record<string, FileEntry[]> = {}
        let level = nextEntries.filter(e => e.isDirectory && nextExpanded.has(pathKey(e.path)))
        while (level.length > 0) {
          const batch = await Promise.all(
            level.map(async (dir) => {
              try {
                return [pathKey(dir.path), await api.listDir(dir.path)] as const
              } catch {
                return [pathKey(dir.path), [] as FileEntry[]] as const
              }
            }),
          )
          if (cancelled) return
          const nextLevel: FileEntry[] = []
          for (const [key, kids] of batch) {
            nextMap[key] = kids
            for (const child of kids) {
              if (child.isDirectory && nextExpanded.has(pathKey(child.path))) {
                nextLevel.push(child)
              }
            }
          }
          level = nextLevel
        }
        if (cancelled) return

        childrenMapRef.current = nextMap
        setChildrenMap(nextMap)
        setLoadingDirs(new Set())
        setExpandedDirs(nextExpanded)
        setEntries(nextEntries)
      } catch (error) {
        if (cancelled) return
        setEntries([])
        useToastStore.getState().showToast({
          type: 'error',
          message: tRef.current('toast.folderOpenFailed'),
          detail: error instanceof Error ? error.message : String(error),
        })
      }
    }

    void loadRoot()
    return () => { cancelled = true }
  }, [root, refreshSignal])

  useEffect(() => {
    if (!root) return
    localStorage.setItem(
      `markedit-expanded-dirs:${pathKey(root)}`,
      JSON.stringify([...expandedDirs].map(pathKey)),
    )
  }, [expandedDirs, root])

  const loadDirChildren = useCallback(async (entry: FileEntry) => {
    if (!entry.isDirectory || !window.electronAPI) return
    const key = pathKey(entry.path)
    if (childrenMapRef.current[key]) {
      setExpandedDirs(prev => (prev.has(key) ? prev : new Set(prev).add(key)))
      return
    }

    setLoadingDirs(prev => (prev.has(key) ? prev : new Set(prev).add(key)))
    try {
      const children = await window.electronAPI.listDir(entry.path)
      setChildrenMap(prev => ({ ...prev, [key]: children }))
      setExpandedDirs(prev => new Set(prev).add(key))
    } catch {
      // leave collapsed on failure
    } finally {
      setLoadingDirs(prev => {
        const next = new Set(prev)
        next.delete(key)
        return next
      })
    }
  }, [])

  const handleExpand = useCallback(async (entry: FileEntry) => {
    if (!entry.isDirectory || !window.electronAPI) return
    const key = pathKey(entry.path)
    if (expandedDirsRef.current.has(key)) {
      setExpandedDirs(prev => {
        const next = new Set(prev)
        next.delete(key)
        return next
      })
      return
    }
    await loadDirChildren(entry)
  }, [loadDirChildren])

  const revealChainRef = useRef(Promise.resolve())
  const revealLatestRef = useRef(0)

  const revealPath = useCallback((targetPath: string) => {
    if (!targetPath || !root || !window.electronAPI) return

    const ticket = ++revealLatestRef.current
    const rootSnapshot = root
    const api = window.electronAPI

    revealChainRef.current = revealChainRef.current
      .catch(() => {})
      .then(async () => {
        if (ticket !== revealLatestRef.current) return

        const nRoot = pathKey(rootSnapshot)
        const nPath = pathKey(targetPath)
        if (nPath !== nRoot && !nPath.startsWith(nRoot + '/')) return

        const dirParts = nPath.slice(nRoot.length).replace(/^\//, '').split('/').filter(Boolean).slice(0, -1)
        if (dirParts.length === 0) return

        const ancestorKeys: string[] = []
        let acc = nRoot
        for (const part of dirParts) {
          acc = `${acc}/${part}`
          ancestorKeys.push(acc)
        }

        const childrenUpdates: Record<string, FileEntry[]> = {}
        try {
          let listing = entriesRef.current.length > 0 ? entriesRef.current : await api.listDir(rootSnapshot)
          if (ticket !== revealLatestRef.current) return

          if (entriesRef.current.length === 0) {
            setEntries(listing)
            entriesRef.current = listing
          }

          for (const part of dirParts) {
            if (ticket !== revealLatestRef.current) return
            const child = listing.find((c) => c.isDirectory && namesCollide(c.name, part, api.platform))
            if (!child) break

            const childKey = pathKey(child.path)
            const kids = childrenMapRef.current[childKey] ?? await api.listDir(child.path)
            if (ticket !== revealLatestRef.current) return
            childrenUpdates[childKey] = kids
            childrenMapRef.current = { ...childrenMapRef.current, [childKey]: kids }
            listing = kids
          }
        } catch {
          // still apply ancestorKeys expand below
        }

        if (ticket !== revealLatestRef.current) return

        if (Object.keys(childrenUpdates).length > 0) {
          setChildrenMap((prev) => ({ ...prev, ...childrenUpdates }))
        }
        setExpandedDirs((prev) => {
          const next = new Set(prev)
          for (const k of ancestorKeys) next.add(k)
          for (const k of Object.keys(childrenUpdates)) next.add(k)
          return next
        })

        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            document.querySelector('[data-tree-active="true"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
          })
        })
      })
  }, [root])

  useEffect(() => {
    if (activeTabPath) revealPath(activeTabPath)
  }, [activeTabPath, root, entries, revealPath])

  useEffect(() => {
    const onReveal = (e: Event) => {
      const path = (e as CustomEvent<{ path?: string }>).detail?.path
      if (path) revealPath(path)
    }
    window.addEventListener('filetree:reveal', onReveal)
    return () => window.removeEventListener('filetree:reveal', onReveal)
  }, [revealPath])

  const handleClick = useCallback(async (entry: FileEntry) => {
    if (!window.electronAPI) return
    const { content } = await window.electronAPI.readFile(entry.path)
    openFile(entry.path, content, { allowRootChange: false })
  }, [openFile])

  const beginCreateIn = useCallback((dirPath: string) => {
    setCreatingIn(dirPath)
    setCreateValue('untitled')
    setExpandedDirs(prev => new Set(prev).add(pathKey(dirPath)))
  }, [])

  const handleAddFile = useCallback((entry: FileEntry) => beginCreateIn(entry.path), [beginCreateIn])

  const cancelCreate = useCallback(() => {
    setCreatingIn(null)
    setCreateValue('untitled')
    createBusyRef.current = false
  }, [])

  const confirmCreate = useCallback(async () => {
    if (!creatingIn || createBusyRef.current) return
    const raw = createValue.trim()
    if (!raw) {
      cancelCreate()
      return
    }
    createBusyRef.current = true
    const path = await createNamedFileInDir(creatingIn, raw)
    createBusyRef.current = false
    if (!path) return

    if (window.electronAPI) {
      try {
        if (root && pathKeyEq(creatingIn, root)) {
          setEntries(await window.electronAPI.listDir(root))
        } else {
          const children = await window.electronAPI.listDir(creatingIn)
          setChildrenMap(prev => ({ ...prev, [pathKey(creatingIn)]: children }))
        }
      } catch {
        // refreshSignal handles full reload
      }
    }
    setCreatingIn(null)
    setCreateValue('untitled')
  }, [cancelCreate, createValue, creatingIn, root])

  const handleRefresh = useCallback(() => {
    if (!root) return
    useWorkspaceStore.getState().triggerRefresh()
    showToast({ type: 'info', message: t('toast.fileTreeRefreshed'), duration: 1600 })
  }, [root, showToast, t])

  const handleCollapseAll = useCallback(() => setExpandedDirs(new Set()), [])

  const handleContextMenu = useCallback((e: React.MouseEvent, entry: FileEntry) => {
    e.preventDefault()
    e.stopPropagation()
    setCtxMenu({ x: e.clientX, y: e.clientY, entry })
  }, [])

  const handleDelete = useCallback(async (entry: FileEntry) => {
    const api = window.electronAPI
    if (!api) return
    setCtxMenu(null)
    const confirmed = window.confirm(t(entry.isDirectory ? 'confirm.deleteFolder' : 'confirm.deleteFile', { name: entry.name }))
    if (!confirmed) return

    const matchesEntry = (tabPath: string) => isPathUnderEntry(tabPath, entry.path, entry.isDirectory)
    const affectedTabs = useWorkspaceStore.getState().openTabs.filter(tab => matchesEntry(tab.path))

    for (const tab of affectedTabs) {
      if (!tab.isDirty) continue
      const action = await api.confirmUnsaved(
        t('confirm.unsavedMessage', { name: tab.name }),
        t('confirm.unsavedTitle'),
      )
      if (action === 'cancel') return
      if (action === 'save' && !(await saveTab(tab))) return
    }

    try {
      const ok = entry.isDirectory ? await api.deleteDir(entry.path) : await api.deleteFile(entry.path)
      if (!ok) throw new Error(entry.path)
      const store = useWorkspaceStore.getState()
      for (const tab of store.openTabs) {
        if (matchesEntry(tab.path)) store.closeTab(tab.path)
      }
      if (entry.isDirectory) {
        const entryKey = pathKey(entry.path)
        setExpandedDirs(prev => {
          const next = new Set(prev)
          for (const k of next) {
            if (k === entryKey || k.startsWith(entryKey + '/')) next.delete(k)
          }
          return next
        })
      }
      store.triggerRefresh()
      showToast({ type: 'success', message: t(entry.isDirectory ? 'toast.folderDeleted' : 'toast.fileDeleted'), detail: entry.path })
    } catch (error) {
      showToast({ type: 'error', message: t('toast.deleteFailed'), detail: error instanceof Error ? error.message : String(error) })
    }
  }, [showToast, t])

  const handleRename = useCallback(async (entry: FileEntry, newName: string): Promise<boolean> => {
    return (await renameEntry(entry.path, newName)) !== null
  }, [])

  const clearRenaming = useCallback(() => setRenamingPath(null), [])
  const handleConfirmCreate = useCallback(() => { void confirmCreate() }, [confirmCreate])

  const addFileLabel = t('fileTree.addFile')
  const newFilePlaceholder = t('fileTree.newFilePlaceholder')

  const treeActions: TreeActions = useMemo(() => ({
    onClick: handleClick,
    onExpand: handleExpand,
    onEnsureChildren: loadDirChildren,
    onAddFile: handleAddFile,
    onRename: handleRename,
    onContextMenu: handleContextMenu,
    onRenameTriggered: clearRenaming,
    onCreateValueChange: setCreateValue,
    onConfirmCreate: handleConfirmCreate,
    onCancelCreate: cancelCreate,
    addFileLabel,
    newFilePlaceholder,
  }), [
    addFileLabel,
    cancelCreate,
    clearRenaming,
    handleAddFile,
    handleClick,
    handleConfirmCreate,
    handleContextMenu,
    handleExpand,
    handleRename,
    loadDirChildren,
    newFilePlaceholder,
  ])

  const treeState: TreeState = {
    activeTabPath,
    expandedDirs,
    childrenMap,
    loadingDirs,
    creatingIn,
    createValue,
    renamingPath,
  }

  const ctxMenuItems: ContextMenuItem[] = ctxMenu ? [
    { id: 'rename', label: t('fileTree.rename'), action: () => { setCtxMenu(null); setRenamingPath(ctxMenu.entry.path) } },
    ...(ctxMenu.entry.isDirectory
      ? [{ id: 'new-file', label: addFileLabel, action: () => { setCtxMenu(null); handleAddFile(ctxMenu.entry) } }]
      : []),
    { id: 'div1', label: '', divider: true, action: () => {} },
    { id: 'delete', label: ctxMenu.entry.isDirectory ? t('fileTree.deleteFolder') : t('fileTree.delete'), action: () => handleDelete(ctxMenu.entry) },
  ] : []

  const headerActions = [
    { key: 'add', label: addFileLabel, onClick: () => { if (root) beginCreateIn(root) }, icon: <PlusIcon /> },
    { key: 'refresh', label: t('fileTree.refresh'), onClick: handleRefresh, icon: <RefreshIcon /> },
    { key: 'collapse', label: t('fileTree.collapseAll'), onClick: handleCollapseAll, icon: <CollapseAllIcon /> },
  ]

  return (
    <div className="h-full min-h-0 flex flex-col text-sm" style={{ background: 'transparent', color: 'var(--text-secondary)' }}>
      <div className="flex items-center justify-between px-3 py-1.5 select-none shrink-0">
        <span
          className="text-[11.5px] font-medium truncate min-w-0"
          style={{ color: root ? 'var(--text-secondary)' : 'var(--text-dim)' }}
          title={root || undefined}
        >
          {root ? basename(root) : t('fileTree.title')}
        </span>
        <div className="flex items-center gap-0.5 shrink-0">
          {headerActions.map((btn) => (
            <button
              key={btn.key}
              type="button"
              disabled={!root}
              title={btn.label}
              aria-label={btn.label}
              onClick={btn.onClick}
              className={HEADER_BTN_CLASS}
              style={{ color: 'var(--text-dim)' }}
            >
              {btn.icon}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-0.5 space-y-px">
        {entries.length === 0 && !(creatingIn && root && pathKeyEq(creatingIn, root)) && (
          <div className="px-4 py-10 text-center" style={{ color: 'var(--text-dim)' }}>
            <EmptyBookIcon />
            <div className="text-xs">{root ? t('fileTree.empty') : t('fileTree.hint')}</div>
          </div>
        )}
        {creatingIn && root && pathKeyEq(creatingIn, root) && (
          <CreateFileInput
            guides={[]}
            value={createValue}
            onChange={setCreateValue}
            onConfirm={handleConfirmCreate}
            onCancel={cancelCreate}
            placeholder={newFilePlaceholder}
          />
        )}
        {entries.map(entry => (
          <TreeNode key={entry.path} entry={entry} guides={[]} state={treeState} actions={treeActions} />
        ))}
        {ctxMenu && (
          <ContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            items={ctxMenuItems}
            onClose={() => setCtxMenu(null)}
          />
        )}
      </div>
    </div>
  )
}
