import { iconPaths, type IconGlyphName } from "@/lib/utils/icons";

export function Glyph({ name }: { name: IconGlyphName }) {
  const segs = iconPaths[name] ?? [];
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {segs.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}
