import type { CSSProperties, ReactNode } from 'react';

const CODE_EXT_RE =
  /\.(ts|tsx|js|jsx|py|rs|go|java|cs|c|cpp|h|hpp|css|scss|json|yaml|yml|toml|xml|sql|rb|php|sh)$/i;
const MD_EXT_RE = /\.(md|markdown)$/i;

interface SvgProps {
  size?: number;
  viewBox?: string;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
  stroke?: string;
  children: ReactNode;
}

export function Svg({
  size = 14,
  viewBox = '0 0 16 16',
  strokeWidth = 1.4,
  className,
  style,
  stroke = 'currentColor',
  children,
}: SvgProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={viewBox}
      fill="none"
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
    >
      {children}
    </svg>
  );
}

export const BrandMarkIcon = () => (
  <svg width="18" height="18" viewBox="0 0 46 46" fill="none">
    <path d="M7 11a6 6 0 0 1 6-6h14L39 17v18a6 6 0 0 1-6 6H13a6 6 0 0 1-6-6V11z" fill="var(--bg-elevated)" stroke="var(--border)" strokeWidth="2" />
    <path d="M27 5l12 12h-9a3 3 0 0 1-3-3V5z" fill="var(--accent)" />
    <line x1="14" y1="24" x2="32" y2="24" stroke="var(--text-dim)" strokeWidth="2.5" strokeLinecap="round" />
    <line x1="14" y1="30" x2="27" y2="30" stroke="var(--text-dim)" strokeWidth="2.5" strokeLinecap="round" opacity="0.6" />
  </svg>
);

export const CloseIcon = ({ size = 10, strokeWidth = 1.5 }: { size?: number; strokeWidth?: number }) => (
  <Svg size={size} viewBox="0 0 10 10" strokeWidth={strokeWidth}>
    <line x1="2" y1="2" x2="8" y2="8" /><line x1="8" y1="2" x2="2" y2="8" />
  </Svg>
);

export function WindowControlIcon({ kind }: { kind: 'minimize' | 'maximize' | 'restore' | 'close' }) {
  if (kind === 'close') return <CloseIcon size={10} strokeWidth={1.2} />;
  return (
    <Svg size={10} viewBox="0 0 10 10" strokeWidth={1.2}>
      {kind === 'minimize' && <line x1="2" y1="5" x2="8" y2="5" />}
      {kind === 'maximize' && <rect x="2" y="2" width="6" height="6" rx="1" />}
      {kind === 'restore' && (
        <>
          <rect x="1.5" y="3.5" width="5" height="5" rx="1" />
          <path d="M3.5 3.5V2a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1H6.5" />
        </>
      )}
    </Svg>
  );
}

export const CodeIcon = ({ size = 12, strokeWidth = 1.5, style }: { size?: number; strokeWidth?: number; style?: CSSProperties }) => (
  <Svg size={size} strokeWidth={strokeWidth} style={style}>
    <polyline points="4,5 1,8 4,11" /><polyline points="12,5 15,8 12,11" /><line x1="9" y1="4" x2="7" y2="12" />
  </Svg>
);

export const SidebarToggleIcon = ({ open }: { open: boolean }) => (
  <Svg size={14} strokeWidth={1.5}>
    <rect x="2" y="3" width="12" height="10" rx="1.5" /><line x1="6" y1="7" x2="10" y2="7" />
    {!open && <line x1="8" y1="5" x2="8" y2="9" />}
  </Svg>
);

export function ViewModeIcon({ mode }: { mode: 'wysiwyg' | 'source' }) {
  if (mode === 'source') return <CodeIcon size={12} strokeWidth={1.5} />;
  return (
    <Svg size={12} strokeWidth={1.5}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
      <line x1="5" y1="6" x2="11" y2="6" />
      <line x1="5" y1="8.5" x2="11" y2="8.5" />
      <line x1="5" y1="11" x2="8.5" y2="11" />
    </Svg>
  );
}

export const CopyIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" />
    <path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" />
  </Svg>
);

export const CheckIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.8}>
    <polyline points="3,8.5 6.5,12 13,4.5" />
  </Svg>
);

export const SearchIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size}><circle cx="7" cy="7" r="4" /><line x1="10" y1="10" x2="14" y2="14" /></Svg>
);

export const PlusIcon = ({ size = 12, strokeWidth = 1.5 }: { size?: number; strokeWidth?: number }) => (
  <Svg size={size} viewBox="0 0 12 12" strokeWidth={strokeWidth}>
    <line x1="6" y1="2" x2="6" y2="10" /><line x1="2" y1="6" x2="10" y2="6" />
  </Svg>
);

export const RefreshIcon = () => (
  <Svg size={12}><path d="M13 8a5 5 0 1 1-1.5-3.5" /><polyline points="13,2 13,6 9,6" /></Svg>
);

export const CollapseAllIcon = () => (
  <Svg size={12}><path d="M4 6h8M4 10h8" /></Svg>
);

export const SpinnerIcon = () => (
  <Svg size={10} strokeWidth={1.5} className="animate-spin">
    <circle cx="8" cy="8" r="6" opacity="0.3" /><path d="M14 8a6 6 0 0 0-6-6" />
  </Svg>
);

export const ChevronIcon = ({ expanded }: { expanded: boolean }) => (
  <Svg size={10} viewBox="0 0 10 10" strokeWidth={1.5} style={{ transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }}>
    <polyline points="3,2 7,5 3,8" />
  </Svg>
);

export const EmptyBookIcon = () => (
  <Svg size={24} viewBox="0 0 24 24" strokeWidth={1.2} className="mx-auto mb-2" style={{ opacity: 0.3 }}>
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    <line x1="8" y1="7" x2="16" y2="7" /><line x1="8" y1="11" x2="13" y2="11" />
  </Svg>
);

export function FileTypeIcon({ name, isDirectory }: { name: string; isDirectory: boolean }) {
  if (isDirectory) {
    return (
      <Svg size={14} strokeWidth={1.3} style={{ color: 'var(--accent)', opacity: 0.7 }}>
        <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2l1.5 2H12.5A1.5 1.5 0 0 1 14 6.5v5A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5z" />
      </Svg>
    );
  }
  if (CODE_EXT_RE.test(name)) {
    return <CodeIcon size={14} strokeWidth={1.3} style={{ color: 'var(--text-dim)' }} />;
  }
  const isMd = MD_EXT_RE.test(name);
  return (
    <Svg size={14} strokeWidth={1.3} style={{ color: isMd ? 'var(--accent)' : 'var(--text-dim)' }}>
      <path d="M3 2.5A1.5 1.5 0 0 1 4.5 1h5l4 4v8.5a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 3 14.5z" />
      <polyline points="9.5,1 9.5,5 13.5,5" />
      {isMd && <><line x1="5.5" y1="8.5" x2="10.5" y2="8.5" /><line x1="5.5" y1="10.5" x2="9" y2="10.5" /></>}
    </Svg>
  );
}
