const paths: Record<string, string[]> = {
  clean: [
    "M4 6h16",
    "M4 12h16",
    "M4 18h16",
    "M8 4v4",
    "M15 10v4",
    "M10 16v4",
  ],
  dashboard: [
    "M4 4h6v7H4z",
    "M14 4h6v5h-6z",
    "M14 13h6v7h-6z",
    "M4 15h6v5H4z",
  ],
  ai: [
    "M12 3l2.1 5.9L20 11l-5.9 2.1L12 19l-2.1-5.9L4 11l5.9-2.1z",
    "M19 3v3",
    "M17.5 4.5h3",
  ],
  shield: [
    "M12 3l7.5 3v5.5c0 4.8-3.4 8-7.5 9.5-4.1-1.5-7.5-4.7-7.5-9.5V6z",
    "M9 12l2 2 4-4",
  ],
  lock: [
    "M5 11h14v9H5z",
    "M8 11V7.5a4 4 0 0 1 8 0V11",
    "M12 15v2",
  ],
  calendar: [
    "M4 5h16v15H4z",
    "M8 3v4",
    "M16 3v4",
    "M4 10h16",
  ],
};

export type IconName = "clean" | "dashboard" | "ai" | "shield" | "lock" | "calendar";

export function Icon({ name }: { name: IconName }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(paths[name] ?? []).map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}
