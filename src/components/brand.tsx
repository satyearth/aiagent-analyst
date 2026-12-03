import Link from "next/link";

export function Brand({ compact = false, subtitle }: { compact?: boolean; subtitle?: string }) {
  return (
    <Link href="/" className="brand" aria-label="Cleanlytics home">
      <span className="brand-wordmark">{compact ? "C." : "Cleanlytics"}</span>
      {subtitle && !compact && <span className="brand-sub">{subtitle}</span>}
    </Link>
  );
}
