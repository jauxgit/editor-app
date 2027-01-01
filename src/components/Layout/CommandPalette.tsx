import { useCallback, useEffect, useRef, useState } from 'react';
import { commands, type Command } from '../../lib/commands';
import { formatShortcut, useT } from '../../lib/i18n';
import { Modal } from '../Common/Modal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export function CommandPalette({ isOpen, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  const t = useT();

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setQuery('');
      setIndex(0);
    }
  }

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const results: Command[] = commands.search(query);

  // 键盘上下移动时确保当前高亮项滚入可视区
  useEffect(() => {
    if (!isOpen) return;
    const itemEl = listRef.current?.querySelector<HTMLElement>(`[data-cmd-index="${index}"]`);
    itemEl?.scrollIntoView({ block: 'nearest' });
  }, [index, isOpen]);

  // 键盘导航
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setIndex((i) => Math.min(i + 1, Math.max(0, results.length - 1)));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setIndex((i) => Math.max(i - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (results[index] && !results[index].disabledReason) {
            results[index].action();
            onCloseRef.current();
          }
          break;
        case 'Escape':
          e.preventDefault();
          onCloseRef.current();
          break;
      }
    },
    [results, index],
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      align="top"
      ariaLabel={t('home.commandPalette')}
      initialFocusRef={inputRef}
      pingOnOpen
    >
      {/* Search input */}
      <div
        className="flex items-center px-4 py-3.5 border-b"
        style={{ borderColor: 'var(--border)' }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          style={{ color: 'var(--accent)', marginRight: 12, flexShrink: 0 }}
        >
          <line x1="12.5" y1="12.5" x2="15" y2="15" />
          <circle cx="7" cy="7" r="5.5" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder={t('cmdPalette.placeholder')}
          className="flex-1 outline-none text-[15px] bg-transparent"
          style={{ color: 'var(--text-primary)' }}
          spellCheck={false}
        />
        {query && (
          <button
            type="button"
            aria-label={t('cmdPalette.clearSearch')}
            onClick={() => {
              setQuery('');
              setIndex(0);
            }}
            className="flex items-center justify-center w-5 h-5 rounded-md text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-dim)' }}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <line x1="2" y1="2" x2="8" y2="8" />
              <line x1="8" y1="2" x2="2" y2="8" />
            </svg>
          </button>
        )}
      </div>

      {/* Results list */}
      <div ref={listRef} role="listbox" className="max-h-80 overflow-y-auto py-1.5">
        {results.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm" style={{ color: 'var(--text-dim)' }}>
            {t('cmdPalette.noResults')}
          </div>
        ) : (
          results.map((cmd, i) => {
            const isDisabled = Boolean(cmd.disabledReason);
            const isSelected = i === index;
            return (
              <div
                key={cmd.id}
                role="option"
                aria-selected={isSelected}
                aria-disabled={isDisabled || undefined}
                data-cmd-index={i}
                onClick={() => {
                  if (isDisabled) return;
                  cmd.action();
                  onClose();
                }}
                onMouseEnter={() => setIndex(i)}
                className={`flex items-center justify-between px-4 py-2 text-[13px] transition-colors duration-75 ${
                  isDisabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
                }`}
                style={{
                  background: isSelected
                    ? isDisabled
                      ? 'var(--bg-hover)'
                      : 'var(--accent)'
                    : 'transparent',
                  color: isSelected
                    ? isDisabled
                      ? 'var(--text-secondary)'
                      : 'var(--accent-contrast)'
                    : 'var(--text-primary)',
                  fontWeight: isSelected ? 500 : 400,
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate">{cmd.label}</div>
                  {isDisabled && (
                    <div
                      className="truncate text-[11px] mt-0.5"
                      style={{ color: isSelected ? 'var(--text-secondary)' : 'var(--text-dim)' }}
                    >
                      {cmd.disabledReason}
                    </div>
                  )}
                </div>
                <div className="ml-4 flex items-center gap-2 shrink-0">
                  {cmd.category && (
                    <span
                      className="micro-label"
                      style={{
                        color: isSelected && !isDisabled ? 'var(--accent-contrast)' : 'var(--text-dim)',
                        opacity: isSelected && !isDisabled ? 0.85 : 1,
                      }}
                    >
                      {cmd.category}
                    </span>
                  )}
                  {cmd.shortcut && (
                    <kbd
                      className="px-1.5 py-0.5 rounded text-[10px] font-medium font-mono"
                      style={{
                        background: isSelected && !isDisabled ? 'rgba(255,255,255,0.18)' : 'var(--bg-hover)',
                        color: isSelected && !isDisabled ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                      }}
                    >
                      {formatShortcut(cmd.shortcut)}
                    </kbd>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer hints */}
      <div
        className="flex items-center gap-4 px-4 py-2.5 border-t"
        style={{
          borderColor: 'var(--border)',
          color: 'var(--text-dim)',
          background: 'var(--bg-surface)',
        }}
      >
        <span className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ background: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>
            ↑↓
          </kbd>
          <span className="micro-label">{t('cmdPalette.navigate')}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ background: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>
            ↵
          </kbd>
          <span className="micro-label">{t('cmdPalette.execute')}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ background: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>
            Esc
          </kbd>
          <span className="micro-label">{t('cmdPalette.close')}</span>
        </span>
      </div>
    </Modal>
  );
}

export default CommandPalette;
