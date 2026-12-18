import type { TeamSlot } from '../data/schedule';

interface NationEmblemProps {
  team: TeamSlot;
}

const TEAM_PALETTES: Record<string, { a: string; b: string; c?: string; style: 'v3' | 'h3' | 'h2' | 'cross' | 'nordic' | 'stars' }> = {
  CAN: { a: '#d80621', b: '#ffffff', c: '#d80621', style: 'v3' },
  CZE: { a: '#ffffff', b: '#d7141a', c: '#11457e', style: 'h2' },
  FIN: { a: '#ffffff', b: '#003580', style: 'nordic' },
  GER: { a: '#111827', b: '#dd0000', c: '#ffce00', style: 'h3' },
  LAT: { a: '#9e3039', b: '#ffffff', c: '#9e3039', style: 'h3' },
  NOR: { a: '#ba0c2f', b: '#00205b', c: '#ffffff', style: 'nordic' },
  SVK: { a: '#ffffff', b: '#0b4ea2', c: '#ee1c25', style: 'h3' },
  SWE: { a: '#006aa7', b: '#fecc00', style: 'nordic' },
  SUI: { a: '#d52b1e', b: '#ffffff', style: 'cross' },
  USA: { a: '#b22234', b: '#ffffff', c: '#3c3b6e', style: 'stars' },
};

const TBD_CODE_LABELS: Record<string, string> = {
  L26: 'SF1 L',
  L27: 'SF2 L',
  W26: 'SF1 W',
  W27: 'SF2 W',
};

export function NationEmblem({ team }: NationEmblemProps) {
  if (team.isTbd) {
    const displayCode = TBD_CODE_LABELS[team.code] ?? team.code;
    const isWideCode = displayCode.length > 3;
    return (
      <span className="nation-emblem" aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>
        <svg width="26" height="18" viewBox="0 0 26 18" fill="none">
          <rect x="0.75" y="0.75" width="24.5" height="16.5" rx="3.5" fill="var(--surface-control)" stroke="var(--border-strong)" strokeWidth="1.5" />
          <text
            x="13"
            y={isWideCode ? '11.6' : '12'}
            textAnchor="middle"
            fontSize={isWideCode ? '7.2' : '8.5'}
            fontWeight="700"
            fontFamily="var(--font-display)"
            fill="var(--ink-secondary)"
          >
            {displayCode}
          </text>
        </svg>
      </span>
    );
  }

  const p = TEAM_PALETTES[team.code];
  if (!p) {
    return null;
  }

  return (
    <span className="nation-emblem" aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>
      <svg width="26" height="18" viewBox="0 0 26 18" fill="none">
        <defs>
          <clipPath id={`clip-${team.code}`}>
            <rect width="26" height="18" rx="3.5" />
          </clipPath>
        </defs>
        <g clipPath={`url(#clip-${team.code})`}>
          {p.style === 'v3' && (
            <>
              <rect x="0" y="0" width="7" height="18" fill={p.a} />
              <rect x="7" y="0" width="12" height="18" fill={p.b} />
              <rect x="19" y="0" width="7" height="18" fill={p.c ?? p.a} />
              {team.code === 'CAN' && (
                <path
                  d="M13 4.2L14.1 7.2L16.3 6.6L15.1 9.1L16.8 10.1L13.7 10.8L13.6 13.5H12.4L12.3 10.8L9.2 10.1L10.9 9.1L9.7 6.6L11.9 7.2L13 4.2Z"
                  fill="#d80621"
                />
              )}
            </>
          )}
          {p.style === 'h3' && (
            <>
              <rect x="0" y="0" width="26" height="6" fill={p.a} />
              <rect x="0" y="6" width="26" height="6" fill={p.b} />
              <rect x="0" y="12" width="26" height="6" fill={p.c ?? p.a} />
            </>
          )}
          {p.style === 'h2' && (
            <>
              <rect x="0" y="0" width="26" height="9" fill={p.a} />
              <rect x="0" y="9" width="26" height="9" fill={p.b} />
              <polygon points="0,0 12,9 0,18" fill={p.c ?? '#11457e'} />
            </>
          )}
          {p.style === 'nordic' && (
            <>
              <rect x="0" y="0" width="26" height="18" fill={p.a} />
              {p.c && (
                <>
                  <rect x="6.5" y="0" width="5" height="18" fill={p.c} />
                  <rect x="0" y="6.5" width="26" height="5" fill={p.c} />
                </>
              )}
              <rect x="7.5" y="0" width="3" height="18" fill={p.b} />
              <rect x="0" y="7.5" width="26" height="3" fill={p.b} />
            </>
          )}
          {p.style === 'cross' && (
            <>
              <rect x="0" y="0" width="26" height="18" fill={p.a} />
              <rect x="11.2" y="4" width="3.6" height="10" fill={p.b} />
              <rect x="8" y="7.2" width="10" height="3.6" fill={p.b} />
            </>
          )}
          {p.style === 'stars' && (
            <>
              <rect x="0" y="0" width="26" height="18" fill={p.b} />
              <rect x="0" y="0" width="26" height="2.6" fill={p.a} />
              <rect x="0" y="5.1" width="26" height="2.6" fill={p.a} />
              <rect x="0" y="10.2" width="26" height="2.6" fill={p.a} />
              <rect x="0" y="15.4" width="26" height="2.6" fill={p.a} />
              <rect x="0" y="0" width="12" height="10.2" fill={p.c ?? '#3c3b6e'} />
              <circle cx="3.2" cy="3" r="0.9" fill="#ffffff" />
              <circle cx="6.2" cy="3" r="0.9" fill="#ffffff" />
              <circle cx="9.2" cy="3" r="0.9" fill="#ffffff" />
              <circle cx="4.7" cy="5.4" r="0.9" fill="#ffffff" />
              <circle cx="7.7" cy="5.4" r="0.9" fill="#ffffff" />
              <circle cx="3.2" cy="7.8" r="0.9" fill="#ffffff" />
              <circle cx="6.2" cy="7.8" r="0.9" fill="#ffffff" />
              <circle cx="9.2" cy="7.8" r="0.9" fill="#ffffff" />
            </>
          )}
        </g>
        <rect x="0.5" y="0.5" width="25" height="17" rx="3" stroke="rgba(128,150,180,0.35)" strokeWidth="1" />
      </svg>
    </span>
  );
}
