import { useId, type CSSProperties, type ReactNode } from 'react';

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

/** 折墨 M 品牌标：曜石超椭圆 × 折纸白 M × 主题强调色光标立柱 */
export const BrandMarkIcon = ({ size = 18 }: { size?: number }) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `bm-bg-${uid}`;
  const rimId = `bm-rim-${uid}`;
  const foldId = `bm-fold-${uid}`;
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="512" y1="64" x2="512" y2="960" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#222733" />
          <stop offset="55%" stopColor="#141821" />
          <stop offset="100%" stopColor="#0D1016" />
        </linearGradient>
        <linearGradient id={rimId} x1="512" y1="64" x2="512" y2="960" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
          <stop offset="35%" stopColor="#FFFFFF" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.35" />
        </linearGradient>
        <linearGradient id={foldId} x1="480" y1="610" x2="710" y2="290" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#AEBCD0" />
          <stop offset="50%" stopColor="#D7E0EE" />
          <stop offset="100%" stopColor="#F8FAFC" />
        </linearGradient>
      </defs>
      <rect x="64" y="64" width="896" height="896" rx="204" fill={`url(#${bgId})`} />
      <rect x="70" y="70" width="884" height="884" rx="198" stroke={`url(#${rimId})`} strokeWidth="12" />
      <path
        d="M512 630C498 630 486 623 478 611L454 574L634 290C643 276 658 268 674 268H724C748 268 768 288 768 312V412C768 432 752 448 732 448H700C680 448 664 432 664 412V410L546 611C538 623 526 630 512 630Z"
        fill={`url(#${foldId})`}
      />
      <path
        d="M256 724V312C256 288 276 268 300 268H350C366 268 381 276 390 290L554 548L522 598C512 613 490 613 480 598L360 416V724C360 742 346 756 328 756H288C270 756 256 742 256 724Z"
        fill="#FFFFFF"
      />
      <rect x="664" y="484" width="104" height="272" rx="34" fill="var(--accent)" />
    </svg>
  );
};

export const CloseIcon = ({ size = 10, strokeWidth = 1.4 }: { size?: number; strokeWidth?: number }) => (
  <Svg size={size} viewBox="0 0 10 10" strokeWidth={strokeWidth}>
    <line x1="2" y1="2" x2="8" y2="8" />
    <line x1="8" y1="2" x2="2" y2="8" />
  </Svg>
);

export function WindowControlIcon({ kind }: { kind: 'minimize' | 'maximize' | 'restore' | 'close' }) {
  if (kind === 'close') return <CloseIcon size={10} strokeWidth={1.3} />;
  return (
    <Svg size={10} viewBox="0 0 10 10" strokeWidth={1.3}>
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

export const CodeIcon = ({ size = 12, strokeWidth = 1.4, style }: { size?: number; strokeWidth?: number; style?: CSSProperties }) => (
  <Svg size={size} strokeWidth={strokeWidth} style={style}>
    <polyline points="4.5,5 1.5,8 4.5,11" />
    <polyline points="11.5,5 14.5,8 11.5,11" />
    <line x1="9" y1="4" x2="7" y2="12" />
  </Svg>
);

export const SidebarToggleIcon = ({ open }: { open: boolean }) => (
  <Svg size={14} strokeWidth={1.4}>
    <rect x="2" y="2.5" width="12" height="11" rx="2" />
    <line x1="6" y1="2.5" x2="6" y2="13.5" />
    {open && <line x1="4" y1="5.5" x2="4" y2="10.5" />}
  </Svg>
);

export function ViewModeIcon({ mode }: { mode: 'wysiwyg' | 'source' }) {
  if (mode === 'source') return <CodeIcon size={12} strokeWidth={1.4} />;
  return (
    <Svg size={12} strokeWidth={1.4}>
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
  <Svg size={size} strokeWidth={1.6}>
    <polyline points="3,8.5 6.5,12 13,4.5" />
  </Svg>
);

export const SearchIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <circle cx="7" cy="7" r="4.25" />
    <line x1="10.2" y1="10.2" x2="14" y2="14" />
  </Svg>
);

export const PlusIcon = ({ size = 12, strokeWidth = 1.4 }: { size?: number; strokeWidth?: number }) => (
  <Svg size={size} viewBox="0 0 12 12" strokeWidth={strokeWidth}>
    <line x1="6" y1="2" x2="6" y2="10" />
    <line x1="2" y1="6" x2="10" y2="6" />
  </Svg>
);

export const RefreshIcon = () => (
  <Svg size={12} strokeWidth={1.4}>
    <path d="M13 8a5 5 0 1 1-1.5-3.5" />
    <polyline points="13,2 13,6 9,6" />
  </Svg>
);

export const CollapseAllIcon = () => (
  <Svg size={12} strokeWidth={1.4}>
    <path d="M4 5.5h8M4 10.5h8" />
    <polyline points="6.5,3 8,4.5 9.5,3" />
    <polyline points="6.5,13 8,11.5 9.5,13" />
  </Svg>
);

export const SpinnerIcon = () => (
  <Svg size={10} strokeWidth={1.4} className="animate-spin">
    <circle cx="8" cy="8" r="6" opacity="0.25" />
    <path d="M14 8a6 6 0 0 0-6-6" />
  </Svg>
);

export const ChevronIcon = ({ expanded }: { expanded: boolean }) => (
  <Svg
    size={10}
    viewBox="0 0 10 10"
    strokeWidth={1.4}
    style={{ transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }}
  >
    <polyline points="3.5,2.2 6.8,5 3.5,7.8" />
  </Svg>
);

export const ChevronDownIcon = ({ size = 12, rotated = false }: { size?: number; rotated?: boolean }) => (
  <Svg
    size={size}
    strokeWidth={1.4}
    style={{ transform: rotated ? 'rotate(-90deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }}
  >
    <polyline points="4,6 8,10 12,6" />
  </Svg>
);

export const ArrowUpIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <line x1="8" y1="12.5" x2="8" y2="3.5" />
    <polyline points="4.5,7 8,3.5 11.5,7" />
  </Svg>
);

export const ArrowDownIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <line x1="8" y1="3.5" x2="8" y2="12.5" />
    <polyline points="4.5,9 8,12.5 11.5,9" />
  </Svg>
);

export const LinkIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <path d="M6.8 9.2a3 3 0 0 0 4.2.2l1.8-1.8a3 3 0 0 0-4.2-4.2L7.5 4.5" />
    <path d="M9.2 6.8a3 3 0 0 0-4.2-.2L3.2 8.4a3 3 0 0 0 4.2 4.2l1.1-1.1" />
  </Svg>
);

export const BulletListIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <circle cx="3.2" cy="4.5" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="3.2" cy="8" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="3.2" cy="11.5" r="0.8" fill="currentColor" stroke="none" />
    <line x1="6" y1="4.5" x2="13.5" y2="4.5" />
    <line x1="6" y1="8" x2="13.5" y2="8" />
    <line x1="6" y1="11.5" x2="13.5" y2="11.5" />
  </Svg>
);

export const OrderedListIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <path d="M2.5 3.8h1v3M2.5 6.8h2" />
    <path d="M2.5 9.8c0-.6.5-1 1-1s1 .4 1 1c0 .8-2 1.8-2 2.4h2" />
    <line x1="6.5" y1="5" x2="13.5" y2="5" />
    <line x1="6.5" y1="10.8" x2="13.5" y2="10.8" />
  </Svg>
);

export const TaskListIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <rect x="2.2" y="3" width="3.5" height="3.5" rx="0.9" />
    <rect x="2.2" y="9.5" width="3.5" height="3.5" rx="0.9" />
    <line x1="7.5" y1="4.75" x2="13.8" y2="4.75" />
    <line x1="7.5" y1="11.25" x2="13.8" y2="11.25" />
  </Svg>
);

export const QuoteIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <path d="M3.5 9.5h2.2a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H3.8a1 1 0 0 1-1-1V8.5c0-2.5 1.1-4 3-5" />
    <path d="M10 9.5h2.2a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-1.9a1 1 0 0 1-1-1V8.5c0-2.5 1.1-4 3-5" />
  </Svg>
);

export const TableIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
    <line x1="2" y1="6.5" x2="14" y2="6.5" />
    <line x1="8" y1="6.5" x2="8" y2="13.5" />
  </Svg>
);

export const HrIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <line x1="2" y1="8" x2="14" y2="8" />
    <line x1="4.5" y1="4.5" x2="11.5" y2="4.5" opacity="0.35" />
    <line x1="4.5" y1="11.5" x2="11.5" y2="11.5" opacity="0.35" />
  </Svg>
);

export const FolderIcon = ({ size = 14, style }: { size?: number; style?: CSSProperties }) => (
  <Svg size={size} strokeWidth={1.4} style={style}>
    <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.1l1.4 1.8h5.5A1.5 1.5 0 0 1 14 6.3v5.2A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5z" />
  </Svg>
);

export const FileDocIcon = ({ size = 14, isMarkdown = false, style }: { size?: number; isMarkdown?: boolean; style?: CSSProperties }) => (
  <Svg size={size} strokeWidth={1.4} style={style}>
    <path d="M3 2.5A1.5 1.5 0 0 1 4.5 1h5l4 4v8.5a1.5 1.5 0 0 1-1.5 1.5h-7.5A1.5 1.5 0 0 1 3 13.5z" />
    <polyline points="9.5,1 9.5,5 13.5,5" />
    {isMarkdown && (
      <>
        <line x1="5.5" y1="8.5" x2="10.5" y2="8.5" />
        <line x1="5.5" y1="10.8" x2="9" y2="10.8" />
      </>
    )}
  </Svg>
);

export const NewDocIcon = ({ size = 14, style }: { size?: number; style?: CSSProperties }) => (
  <Svg size={size} strokeWidth={1.4} style={style}>
    <path d="M3 2.5A1.5 1.5 0 0 1 4.5 1h7A1.5 1.5 0 0 1 13 2.5v11a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5z" />
    <line x1="8" y1="5.2" x2="8" y2="10.8" />
    <line x1="5.2" y1="8" x2="10.8" y2="8" />
  </Svg>
);

export const CommandIcon = ({ size = 14, style }: { size?: number; style?: CSSProperties }) => (
  <Svg size={size} strokeWidth={1.4} style={style}>
    <path d="M3 4.5 6.5 8 3 11.5" />
    <line x1="7.5" y1="11.5" x2="13" y2="11.5" />
  </Svg>
);

export const TableAddRowBeforeIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <rect x="2.5" y="7" width="11" height="6.5" rx="1.2" />
    <line x1="8" y1="2" x2="8" y2="5.5" />
    <line x1="6.2" y1="3.75" x2="9.8" y2="3.75" />
  </Svg>
);

export const TableAddRowAfterIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <rect x="2.5" y="2.5" width="11" height="6.5" rx="1.2" />
    <line x1="8" y1="10.5" x2="8" y2="14" />
    <line x1="6.2" y1="12.25" x2="9.8" y2="12.25" />
  </Svg>
);

export const TableAddColBeforeIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <rect x="7" y="2.5" width="6.5" height="11" rx="1.2" />
    <line x1="2" y1="8" x2="5.5" y2="8" />
    <line x1="3.75" y1="6.2" x2="3.75" y2="9.8" />
  </Svg>
);

export const TableAddColAfterIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <rect x="2.5" y="2.5" width="6.5" height="11" rx="1.2" />
    <line x1="10.5" y1="8" x2="14" y2="8" />
    <line x1="12.25" y1="6.2" x2="12.25" y2="9.8" />
  </Svg>
);

export const TableDeleteRowIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <rect x="2.5" y="3" width="11" height="5" rx="1.2" />
    <line x1="5.5" y1="11.5" x2="10.5" y2="11.5" />
  </Svg>
);

export const TableDeleteColIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <rect x="3" y="2.5" width="5" height="11" rx="1.2" />
    <line x1="10.5" y1="8" x2="14" y2="8" />
  </Svg>
);

export const AlignLeftIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <line x1="2.5" y1="4" x2="13.5" y2="4" />
    <line x1="2.5" y1="8" x2="10" y2="8" />
    <line x1="2.5" y1="12" x2="12" y2="12" />
  </Svg>
);

export const AlignCenterIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <line x1="2.5" y1="4" x2="13.5" y2="4" />
    <line x1="4.5" y1="8" x2="11.5" y2="8" />
    <line x1="3.5" y1="12" x2="12.5" y2="12" />
  </Svg>
);

export const AlignRightIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} strokeWidth={1.4}>
    <line x1="2.5" y1="4" x2="13.5" y2="4" />
    <line x1="6" y1="8" x2="13.5" y2="8" />
    <line x1="4" y1="12" x2="13.5" y2="12" />
  </Svg>
);

export const EmptyBookIcon = () => (
  <Svg size={22} viewBox="0 0 24 24" strokeWidth={1.3} className="mx-auto mb-2" style={{ opacity: 0.35 }}>
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    <line x1="8" y1="7" x2="16" y2="7" />
    <line x1="8" y1="11" x2="13" y2="11" />
  </Svg>
);

export function FileTypeIcon({ name, isDirectory, active = false }: { name: string; isDirectory: boolean; active?: boolean }) {
  if (isDirectory) {
    return (
      <FolderIcon
        size={14}
        style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
      />
    );
  }
  if (CODE_EXT_RE.test(name)) {
    return <CodeIcon size={14} strokeWidth={1.4} style={{ color: active ? 'var(--text-primary)' : 'var(--text-dim)' }} />;
  }
  const isMd = MD_EXT_RE.test(name);
  return (
    <FileDocIcon
      size={14}
      isMarkdown={isMd}
      style={{ color: active ? 'var(--text-primary)' : isMd ? 'var(--text-secondary)' : 'var(--text-dim)' }}
    />
  );
}
