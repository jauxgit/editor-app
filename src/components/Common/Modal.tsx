import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="switch"]:not([disabled]), [tabindex]:not([tabindex="-1"])';

// 模块级模态打开栈：仅栈顶实例响应全局 Escape 与 Tab 焦点陷阱，避免叠加弹窗冲突
const openModalStack: symbol[] = [];

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0 && el.getAttribute('aria-disabled') !== 'true',
  );
}

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
  ariaLabelledBy?: string;
  ariaLabel?: string;
  align?: 'center' | 'top';
  maxWidthClass?: string;
  panelClassName?: string;
  backdropColor?: string;
  panelStyle?: CSSProperties;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onKeyDown?: (e: ReactKeyboardEvent<HTMLDivElement>) => void;
  pingOnOpen?: boolean;
  zIndexClass?: string;
}

/**
 * 统一模态对话框壳组件：
 * 封装 200ms 延后卸载退场过渡、Focus Trap、Escape 关闭、遮罩关闭、打开聚焦与关闭焦点恢复。
 */
export function Modal({
  isOpen,
  onClose,
  children,
  ariaLabelledBy,
  ariaLabel,
  align = 'center',
  maxWidthClass = 'max-w-lg',
  panelClassName = 'rounded-[var(--radius-modal)]',
  backdropColor = 'var(--backdrop)',
  panelStyle,
  initialFocusRef,
  onKeyDown,
  pingOnOpen = false,
  zIndexClass = 'z-50',
}: ModalProps) {
  const [rendered, setRendered] = useState(isOpen);
  const [visible, setVisible] = useState(false);
  const [modalId] = useState(() => Symbol('modal'));
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  if (isOpen && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // 维护模态栈：仅当前打开（isOpen）的实例压栈，关闭或卸载时移除
  useEffect(() => {
    if (!isOpen) return;
    openModalStack.push(modalId);
    return () => {
      const index = openModalStack.lastIndexOf(modalId);
      if (index !== -1) openModalStack.splice(index, 1);
    };
  }, [isOpen, modalId]);

  // 进退场动画：关闭时延后 200ms 卸载 DOM，快速重开自动取消旧定时器
  useEffect(() => {
    if (isOpen) {
      const raf = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(raf);
    }
    if (!rendered) return;
    const raf = requestAnimationFrame(() => setVisible(false));
    const timer = window.setTimeout(() => setRendered(false), 200);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [isOpen, rendered]);

  // Focus Trap + Escape 监听 + 打开聚焦 + 关闭恢复原焦点（仅随 isOpen 启停，不依赖易变 onClose）
  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const raf = requestAnimationFrame(() => {
      if (initialFocusRef?.current) {
        initialFocusRef.current.focus();
        return;
      }
      const focusables = getFocusableElements(dialogRef.current);
      (focusables[0] ?? dialogRef.current)?.focus();
    });

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (openModalStack[openModalStack.length - 1] !== modalId) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = getFocusableElements(dialogRef.current);
      if (focusables.length === 0) {
        e.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !dialogRef.current?.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialogRef.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleWindowKeyDown);
      const prev = previousFocusRef.current;
      if (prev && prev.isConnected) {
        requestAnimationFrame(() => prev.focus());
      }
    };
  }, [isOpen, initialFocusRef, modalId]);

  if (!rendered) return null;

  const hiddenTransform = align === 'top' ? 'translateY(-14px) scale(0.96)' : 'translateY(18px) scale(0.96)';

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex ${
        align === 'top' ? 'items-start justify-center pt-[14vh]' : 'items-center justify-center'
      } transition-all duration-200`}
      style={{
        background: visible ? backdropColor : 'rgba(0,0,0,0)',
        pointerEvents: isOpen ? 'auto' : 'none',
      }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabel}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`w-full ${maxWidthClass} ${panelClassName} border overflow-hidden transition-all duration-200 ${
          pingOnOpen && visible ? 'mark-ping' : ''
        }`}
        style={{
          background: 'var(--bg-elevated)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-primary)',
          boxShadow: 'var(--shadow-modal)',
          transform: visible ? 'translateY(0) scale(1)' : hiddenTransform,
          opacity: visible ? 1 : 0,
          ...panelStyle,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

/** 共用弹窗右上角关闭按钮 */
export function ModalCloseButton({ onClick, ariaLabel }: { onClick: () => void; ariaLabel: string }) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className="flex items-center justify-center w-6 h-6 rounded-[var(--radius-micro)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      style={{ color: 'var(--text-dim)' }}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 10 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      >
        <line x1="2" y1="2" x2="8" y2="8" />
        <line x1="8" y1="2" x2="2" y2="8" />
      </svg>
    </button>
  );
}
