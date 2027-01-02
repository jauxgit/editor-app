import { useCallback, useEffect, useRef, useState } from 'react';
import { commands, type Command } from '../../lib/commands';
import { formatShortcut, useT } from '../../lib/i18n';
import { CloseIcon, SearchIcon } from '../Common/Icons';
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
        className="flex items-center gap-2.5 px-4 py-3 border-b transition-colors focus-within:border-[var(--accent)]"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span style={{ color: 'var(--text-dim)' }} className="shrink-0 flex items-center">
          <SearchIcon size={15} />
        </span>
        <input
          ref={inputRef}
          type="text"
          data-no-focus-ring="true"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder={t('cmdPalette.placeholder')}
          className="flex-1 outline-none text-[14px] bg-transparent"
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
            className="flex items-center justify-center w-5 h-5 rounded-[var(--radius-micro)] text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-dim)' }}
          >
            <CloseIcon size={10} />
          </button>
        )}
      </div>

      {/* Results list */}
      <div ref={listRef} role="listbox" className="max-h-80 overflow-y-auto py-1.5 space-y-px">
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
                className={`mx-1.5 flex items-center justify-between px-3 py-2 text-[13px] rounded-[var(--radius-control)] border transition-colors duration-75 ${
                  isDisabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
                }`}
                style={{
                  background: isSelected ? 'var(--bg-surface)' : 'transparent',
                  borderColor: isSelected && !isDisabled ? 'var(--border-hairline)' : 'transparent',
                  boxShadow: isSelected && !isDisabled ? 'var(--shadow-xs)' : 'none',
                  color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontWeight: isSelected ? 500 : 400,
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0 transition-opacity"
                    style={{
                      background: isSelected && !isDisabled ? 'var(--accent)' : 'transparent',
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{cmd.label}</div>
                    {isDisabled && (
                      <div
                        className="truncate text-[11px] mt-0.5"
                        style={{ color: 'var(--text-dim)' }}
                      >
                        {cmd.disabledReason}
                      </div>
                    )}
                  </div>
                </div>
                <div className="ml-4 flex items-center gap-2 shrink-0">
                  {cmd.category && (
                    <span className="text-[11px]" style={{ color: 'var(--text-dim)' }}>
                      {cmd.category}
                    </span>
                  )}
                  {cmd.shortcut && (
                    <kbd
                      className="px-1.5 py-0.5 rounded-[var(--radius-micro)] text-[10.5px] font-medium font-mono border"
                      style={{
                        background: 'var(--bg-base)',
                        borderColor: 'var(--border-hairline)',
                        color: 'var(--text-secondary)',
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
        className="flex items-center gap-4 px-4 py-2 border-t text-[11px]"
        style={{
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-dim)',
          background: 'var(--bg-surface)',
        }}
      >
        <span className="flex items-center gap-1.5">
          <kbd
            className="px-1.5 py-0.5 rounded-[var(--radius-micro)] text-[10px] font-mono border"
            style={{ background: 'var(--bg-elevated)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
          >
            ↑↓
          </kbd>
          <span>{t('cmdPalette.navigate')}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <kbd
            className="px-1.5 py-0.5 rounded-[var(--radius-micro)] text-[10px] font-mono border"
            style={{ background: 'var(--bg-elevated)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
          >
            ↵
          </kbd>
          <span>{t('cmdPalette.execute')}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <kbd
            className="px-1.5 py-0.5 rounded-[var(--radius-micro)] text-[10px] font-mono border"
            style={{ background: 'var(--bg-elevated)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
          >
            Esc
          </kbd>
          <span>{t('cmdPalette.close')}</span>
        </span>
      </div>
    </Modal>
  );
}

export default CommandPalette;
