// Inline SVG icons drawn after docs/makiety/. Decorative: always aria-hidden.

interface Props {
  size?: number;
  className?: string;
}

const stroke = (size: number, width = 2.2) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: width,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export function LogoMark({ size = 36 }: Props) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="17" fill="var(--accent-light)" />
      <path d="M11 23c2-6 4-9 7-9s4 3 7-3" stroke="var(--accent)" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      <circle cx="25" cy="11" r="2.8" fill="var(--xp)" />
    </svg>
  );
}

export function FlameIcon({ size = 18 }: Props) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="var(--xp)">
      <path d="M12 2.5c1.2 4.3 5.5 5.8 5.5 10.6a5.5 5.5 0 0 1-11 0c0-2.7 1.6-3.9 2.7-5.4.5 1.6 1.6 2.2 2.7 2.2 0-2.7-1.1-4.9.1-7.4z" />
    </svg>
  );
}

export function ArrowRightIcon({ size = 18 }: Props) {
  return (
    <svg {...stroke(size, 2.4)}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export function ChevronLeftIcon({ size = 18 }: Props) {
  return (
    <svg {...stroke(size)}>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

export function CloseIcon({ size = 18 }: Props) {
  return (
    <svg {...stroke(size, 2.4)}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function PlusIcon({ size = 18 }: Props) {
  return (
    <svg {...stroke(size)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function CheckIcon({ size = 24, className }: Props) {
  return (
    <svg {...stroke(size, 2.4)} className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function AlertIcon({ size = 24, className }: Props) {
  return (
    <svg {...stroke(size, 2.4)} className={className}>
      <path d="M12 7v6M12 17h.01" />
    </svg>
  );
}

export function TildeIcon({ size = 24, className }: Props) {
  return (
    <svg {...stroke(size, 2.4)} className={className}>
      <path d="M5 13c2-3 4-3 7 0s5 3 7 0" />
    </svg>
  );
}

export function PackageUploadIcon({ size = 40 }: Props) {
  return (
    <svg {...stroke(size, 1.8)}>
      <path d="M4 7l8-4 8 4v10l-8 4-8-4z" />
      <path d="M12 11v6M9 14l3-3 3 3" />
    </svg>
  );
}

export function StarIcon({ size = 24 }: Props) {
  return (
    <svg {...stroke(size, 2)}>
      <path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" />
    </svg>
  );
}

export function CardsIcon({ size = 24 }: Props) {
  return (
    <svg {...stroke(size, 2)}>
      <rect x="4" y="5" width="13" height="15" rx="3" />
      <path d="M8 3h10a2 2 0 0 1 2 2v12" />
    </svg>
  );
}

/** Pack tile icons, picked deterministically per pack. */
export function PackIcon({ variant, size = 28 }: Props & { variant: number }) {
  switch (variant % 4) {
    case 0:
      return (
        <svg {...stroke(size, 2)}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
        </svg>
      );
    case 1:
      return (
        <svg {...stroke(size, 2)}>
          <path d="M3 12h4l2-5 4 10 2-5h6" />
        </svg>
      );
    case 2:
      return (
        <svg {...stroke(size, 2)}>
          <path d="M4 19V5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2" />
          <path d="M8 7h6M8 11h4" />
        </svg>
      );
    default:
      return (
        <svg {...stroke(size, 2)}>
          <path d="M12 3v4M12 17v4M5 12H3M21 12h-2" />
          <circle cx="12" cy="12" r="5" />
        </svg>
      );
  }
}

/** Hero illustration from the library mockup (desk, books, lamp, mug). */
export function DeskIllustration() {
  return (
    <svg
      width="220"
      height="150"
      viewBox="0 0 220 150"
      aria-hidden="true"
      fill="none"
      stroke="var(--text)"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 128h180" stroke="var(--border-strong)" />
      <path d="M40 128V92h78v36" fill="var(--accent-light)" />
      <path d="M40 104h78" stroke="var(--accent)" />
      <path d="M50 92V70l24-6 24 6v22" fill="var(--surface)" />
      <path d="M74 64v28" />
      <path d="M150 128l8-44M158 84l24-26" />
      <path d="M170 46l26 10-8 14-26-10z" fill="var(--xp-bg)" />
      <path d="M184 70c6 10 6 22-2 34" stroke="var(--xp)" strokeDasharray="3 6" />
      <circle cx="132" cy="118" r="10" fill="var(--surface)" />
      <path d="M142 114h6a4 4 0 0 1 0 8h-6" />
      <path d="M128 100c-2-5 3-6 1-11M135 100c-2-5 3-6 1-11" stroke="var(--muted)" strokeWidth="1.8" />
    </svg>
  );
}
