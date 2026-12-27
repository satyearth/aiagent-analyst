import Link from "next/link";

export function BrandMark({ className = "brand-mark" }: { className?: string }) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
    >
      <rect x="1" y="14" width="6" height="12" rx="3" fill="var(--brand-pale, #89a894)" />
      <rect x="11" y="2" width="6" height="24" rx="3" fill="var(--brand, #416b59)" />
      <rect x="21" y="8" width="6" height="18" rx="3" fill="var(--brand-mid, #608873)" />
    </svg>
  );
}

export function BrandWaveform({ className = "brand-waveform" }: { className?: string }) {
  return (
    <svg
      className={className}
      width="96"
      height="60"
      viewBox="0 0 96 60"
      fill="none"
      aria-hidden="true"
    >
      <rect x="0" y="26" width="6" height="8" rx="3" fill="var(--brand-pale, #89a894)" />
      <rect x="10" y="22" width="6" height="16" rx="3" fill="var(--brand-pale, #89a894)" />
      <rect x="20" y="16" width="6" height="28" rx="3" fill="var(--data-series, #447862)" />
      <rect x="30" y="8" width="6" height="44" rx="3" fill="var(--brand, #416b59)" />
      <rect x="40" y="2" width="6" height="56" rx="3" fill="var(--brand, #416b59)" />
      <rect x="50" y="6" width="6" height="48" rx="3" fill="var(--brand, #416b59)" />
      <rect x="60" y="14" width="6" height="32" rx="3" fill="var(--data-series, #447862)" />
      <rect x="70" y="20" width="6" height="20" rx="3" fill="var(--brand-pale, #89a894)" />
      <rect x="80" y="24" width="6" height="12" rx="3" fill="var(--brand-pale, #89a894)" />
      <rect x="90" y="26" width="6" height="8" rx="3" fill="var(--brand-pale, #89a894)" />
    </svg>
  );
}

export function Brand({ compact = false, subtitle, showMark = true }: { compact?: boolean; subtitle?: string; showMark?: boolean }) {
  return (
    <Link href="/" className="brand" aria-label="Analyst home">
      {showMark && <BrandMark />}
      {!compact && <span className="brand-wordmark">Analyst</span>}
      {subtitle && !compact && <span className="brand-sub">{subtitle}</span>}
    </Link>
  );
}
