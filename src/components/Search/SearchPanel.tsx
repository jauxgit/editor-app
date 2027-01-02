import { useCallback, useEffect, useRef, useState } from 'react'
import { useT } from '../../lib/i18n'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import type { SearchResult } from '../../types/electron'
import { CloseIcon, SearchIcon } from '../Common/Icons'

interface Props {
  isOpen?: boolean
  onClose?: () => void
}

export function SearchPanel({ isOpen = true, onClose }: Props) {
  const t = useT()
  const root = useWorkspaceStore((s) => s.root)
  const openFile = useWorkspaceStore((s) => s.openFile)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [stateRoot, setStateRoot] = useState(root)
  const inputRef = useRef<HTMLInputElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wasOpenRef = useRef(false)
  const requestIdRef = useRef(0)

  // root 变化时同步清空旧结果（渲染期调整 state，避免 effect 内级联渲染）
  if (stateRoot !== root) {
    setStateRoot(root)
    setResults([])
    setSearched(false)
    setSearching(false)
  }

  // 仅在面板打开时聚焦输入框（避免隐藏态抢焦点）
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      })
    }
    wasOpenRef.current = isOpen
  }, [isOpen])

  const doSearch = useCallback(async (q: string) => {
    const reqId = ++requestIdRef.current
    if (!q.trim() || !root || !window.electronAPI) {
      setResults([])
      setSearched(false)
      setSearching(false)
      return
    }
    setSearching(true)
    setSearched(true)
    try {
      const res = await window.electronAPI.searchFiles(root, q.trim())
      if (reqId !== requestIdRef.current) return
      setResults(res)
    } catch {
      if (reqId !== requestIdRef.current) return
      setResults([])
    } finally {
      if (reqId === requestIdRef.current) setSearching(false)
    }
  }, [root])

  // 输入防抖搜索
  const handleChange = useCallback((value: string) => {
    // 立即失效在途请求，避免防抖窗口内旧结果覆盖新输入
    requestIdRef.current += 1
    setQuery(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => doSearch(value), 300)
  }, [doSearch])

  // 切换工作区根目录时立即失效在途搜索并取消待执行的防抖搜索
  useEffect(() => {
    requestIdRef.current += 1
    if (debounceRef.current) {
      clearTimeout(debounceRef.current)
      debounceRef.current = null
    }
  }, [root])

  // 点击结果：在当前工作区内打开，禁止改 root（避免树塌成文件父目录）
  const handleResultClick = useCallback(async (result: SearchResult) => {
    try {
      if (!window.electronAPI) return
      const data = await window.electronAPI.readFile(result.path)
      const openPath = result.path || data.path

      // 1) Files tab must be active (FileTree unmounts on Outline)
      window.dispatchEvent(new CustomEvent('sidebar:show-files'))

      // 2) Open file without re-rooting workspace
      openFile(openPath, data.content, { allowRootChange: false })

      // 3) Reveal ancestors after FileTree has mounted / received state.
      // Staggered retries cover: tab switch remount, root listDir still loading.
      const reveal = () => {
        window.dispatchEvent(new CustomEvent('filetree:reveal', { detail: { path: openPath } }))
      }
      requestAnimationFrame(reveal)
      setTimeout(reveal, 50)
      setTimeout(reveal, 200)
      setTimeout(reveal, 400)

      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('editor:goto-line', {
          detail: { line: result.line, query: query.trim(), path: openPath },
        }))
      }, 100)
    } catch {
      // 文件可能已被删除
    }
  }, [openFile, query])

  return (
    <div
      className="h-full min-h-0 w-full rounded-[var(--radius-sheet)] border overflow-hidden flex flex-col"
      style={{
        borderColor: 'var(--border-hairline)',
        background: 'var(--bg-elevated)',
        color: 'var(--text-secondary)',
        boxShadow: 'var(--shadow-xs)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3.5 py-2.5 shrink-0"
      >
        <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
          {t('search.title')}
        </span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t('find.close')}
            className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            style={{ color: 'var(--text-dim)' }}
          >
            <CloseIcon size={10} />
          </button>
        )}
      </div>

      {/* Search input */}
      <div className="px-3 pb-2.5 border-b shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
        <div
          className="flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] text-xs transition-colors"
          style={{
            background: 'var(--bg-base)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          <span style={{ color: 'var(--text-dim)' }}>
            <SearchIcon size={12} />
          </span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => handleChange(e.target.value)}
            placeholder={t('search.placeholder')}
            className="flex-1 bg-transparent outline-none text-xs"
            style={{ color: 'var(--text-primary)' }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') doSearch(query)
              if (e.key === 'Escape') onClose?.()
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                requestIdRef.current += 1
                setQuery('')
                setResults([])
                setSearched(false)
                setSearching(false)
                inputRef.current?.focus()
              }}
              aria-label={t('cmdPalette.clearSearch')}
              className="flex items-center justify-center w-4 h-4 rounded-[var(--radius-micro)] transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-dim)' }}
            >
              <CloseIcon size={8} />
            </button>
          )}
        </div>
      </div>

      {/* Results — min-h-0 is required so flex-1 can shrink and overflow-y scrolls */}
      <div
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain py-1"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {!root ? (
          <div className="px-4 py-10 text-center text-xs" style={{ color: 'var(--text-dim)' }}>
            <div>{t('search.noFolder')}</div>
          </div>
        ) : searching ? (
          <div className="px-4 py-10 text-center text-xs" style={{ color: 'var(--text-dim)' }}>
            <div className="animate-spin mb-2" style={{ width: 16, height: 16, border: '2px solid var(--border-hairline)', borderTopColor: 'var(--accent)', borderRadius: '50%', margin: '0 auto' }} />
            <div>{t('search.searching')}</div>
          </div>
        ) : searched && results.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs" style={{ color: 'var(--text-dim)' }}>
            <div>{t('search.noResults')}</div>
          </div>
        ) : (
          <div className="min-w-0">
            {results.length > 0 && (
              <div
                className="px-3.5 py-1.5 text-[11px] font-medium sticky top-0 z-[1] tabular-nums"
                style={{ color: 'var(--text-dim)', background: 'var(--bg-elevated)' }}
              >
                {t('search.resultsCount', { n: results.length })}
              </div>
            )}
            {results.map((result, i) => {
              // 提取文件名和相对路径
              const pathParts = result.path.replace(/\\/g, '/').split('/')
              const fileName = pathParts.pop() || ''
              const dirPath = pathParts.join('/')
              return (
                <div
                  key={`${result.path}:${result.line}:${i}`}
                  className="group flex flex-col gap-0.5 mx-1.5 px-2.5 py-1.5 rounded-[var(--radius-control)] cursor-pointer select-none transition-colors duration-100 text-xs min-w-0 hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-secondary)' }}
                  onClick={() => handleResultClick(result)}
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="truncate font-medium min-w-0" style={{ color: 'var(--text-primary)' }}>
                      {fileName}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-dim)' }}>
                      :{result.line}
                    </span>
                  </div>
                  <div className="truncate text-[11px] min-w-0" style={{ color: 'var(--text-dim)' }} title={result.content}>
                    <span className="truncate">{dirPath}</span>
                    <span className="mx-1 opacity-40">/</span>
                    <span className="font-mono">{result.content.slice(0, 120)}</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
