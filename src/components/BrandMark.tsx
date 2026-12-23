interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className }: BrandMarkProps) {
  return (
    <svg className={className} viewBox="3 11 58 42" fill="none" aria-hidden="true">
      <rect
        x="5"
        y="13"
        width="54"
        height="38"
        rx="15"
        stroke="var(--border-ink)"
        strokeWidth="4"
      />
      <line x1="21" y1="15" x2="21" y2="49" stroke="var(--accent-cobalt)" strokeWidth="3" />
      <line x1="43" y1="15" x2="43" y2="49" stroke="var(--accent-cobalt)" strokeWidth="3" />
      <line x1="32" y1="15" x2="32" y2="49" stroke="var(--accent-signal)" strokeWidth="4" />
      <circle cx="32" cy="32" r="6.5" fill="var(--accent-signal)" />
    </svg>
  );
}
