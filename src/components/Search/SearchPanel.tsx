import { useCallback, useEffect, useRef, useState } from 'react'
import { useT } from '../../lib/i18n'
import { useEditorStore } from '../../stores/editorStore'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import type { SearchResult } from '../../types/electron'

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
          detail: { line: result.line },
        }))
      }, 100)
    } catch {
      // 文件可能已被删除
    }
  }, [openFile])

  return (
    <div
      className="h-full min-h-0 w-full border-l overflow-hidden flex flex-col"
      style={{
        borderColor: 'var(--border)',
        background: 'var(--bg-surface)',
        color: 'var(--text-secondary)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-3 border-b shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="flex items-center gap-2">
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            style={{ color: 'var(--accent)' }}
          >
            <circle cx="7" cy="7" r="4" />
            <line x1="10" y1="10" x2="14" y2="14" />
          </svg>
          <span className="micro-label">{t('search.title')}</span>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="flex items-center justify-center w-5 h-5 rounded transition-colors"
            style={{ color: 'var(--text-dim)' }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <line x1="2" y1="2" x2="8" y2="8" />
              <line x1="8" y1="2" x2="2" y2="8" />
            </svg>
          </button>
        )}
      </div>

      {/* Search input */}
      <div className="px-3 py-2.5 border-b shrink-0" style={{ borderColor: 'var(--border)' }}>
        <div
          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors"
          style={{
            background: 'var(--bg-base)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            style={{ color: 'var(--text-dim)', opacity: 0.6 }}
          >
            <circle cx="7" cy="7" r="4" />
            <line x1="10" y1="10" x2="14" y2="14" />
          </svg>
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
              onClick={() => {
                requestIdRef.current += 1
                setQuery('')
                setResults([])
                setSearched(false)
                setSearching(false)
                inputRef.current?.focus()
              }}
              className="flex items-center justify-center w-4 h-4 rounded transition-colors"
              style={{ color: 'var(--text-dim)' }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <line x1="2" y1="2" x2="8" y2="8" />
                <line x1="8" y1="2" x2="2" y2="8" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Results — min-h-0 is required so flex-1 can shrink and overflow-y scrolls */}
      <div
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain py-0.5"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {!root ? (
          <div className="px-4 py-10 text-center text-xs" style={{ color: 'var(--text-dim)' }}>
            <svg
              width="20" height="20" viewBox="0 0 16 16" fill="none"
              stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"
              className="mx-auto mb-2" style={{ opacity: 0.3 }}
            >
              <path d="M14 8v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h4" />
              <polyline points="10,2 14,2 14,6" />
              <line x1="8" y1="8" x2="14" y2="2" />
            </svg>
            <div>{t('search.noFolder')}</div>
          </div>
        ) : searching ? (
          <div className="px-4 py-10 text-center text-xs" style={{ color: 'var(--text-dim)' }}>
            <div className="animate-spin mb-2" style={{ width: 16, height: 16, border: '2px solid var(--border)', borderTopColor: 'var(--accent)', borderRadius: '50%', margin: '0 auto' }} />
            <div>{t('search.searching')}</div>
          </div>
        ) : searched && results.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs" style={{ color: 'var(--text-dim)' }}>
            <svg
              width="20" height="20" viewBox="0 0 16 16" fill="none"
              stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"
              className="mx-auto mb-2" style={{ opacity: 0.3 }}
            >
              <circle cx="7" cy="7" r="4" />
              <line x1="10" y1="10" x2="14" y2="14" />
              <line x1="4" y1="7" x2="10" y2="7" />
            </svg>
            <div>{t('search.noResults')}</div>
          </div>
        ) : (
          <div className="min-w-0">
            {results.length > 0 && (
              <div
                className="px-4 py-1.5 text-[10px] font-medium uppercase tracking-wider sticky top-0 z-[1]"
                style={{ color: 'var(--text-dim)', background: 'var(--bg-surface)' }}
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
                  className="group flex flex-col gap-0.5 px-4 py-1.5 cursor-pointer select-none transition-all duration-100 text-xs min-w-0"
                  style={{ color: 'var(--text-secondary)' }}
                  onClick={() => handleResultClick(result)}
                  onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)' }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0 font-mono text-[10px] px-1.5 py-px rounded font-medium"
                      style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}>
                      {result.line}
                    </span>
                    <span className="truncate font-medium min-w-0" style={{ color: 'var(--text-primary)' }}>
                      {fileName}
                    </span>
                  </div>
                  <div className="truncate pl-7 text-[11px] min-w-0" style={{ color: 'var(--text-dim)' }} title={result.content}>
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
