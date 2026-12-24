import Link from "next/link";

export function Brand({ compact = false, subtitle }: { compact?: boolean; subtitle?: string }) {
  return (
    <Link href="/" className="brand" aria-label="Analyst home">
      <span className="brand-wordmark">{compact ? "A." : "Analyst"}</span>
      {subtitle && !compact && <span className="brand-sub">{subtitle}</span>}
    </Link>
  );
}
