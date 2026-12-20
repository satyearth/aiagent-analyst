type Rows = (string | null)[][];
const format = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });

// Shares are meaningful only for nonnegative, additive groups. Never treat
// averages, balances or signed changes as parts of a whole.
export function chartFinding(rows: Rows, kind: string, measure: string, additive: boolean) {
  if (kind !== "line" && kind !== "bar") return;
  const points = rows.flatMap(([label, raw]) =>
    label?.trim() && raw?.trim() && Number.isFinite(Number(raw)) ? [{ label, value: Number(raw) }] : []);
  if (points.length !== rows.length || points.length < 2) return;
  if (kind === "line") {
    const changes = points.slice(1).map((next, i) => ({
      from: points[i], to: next, delta: next.value - points[i].value,
    }));
    const largest = changes.reduce((a, b) => Math.abs(a.delta) >= Math.abs(b.delta) ? a : b);
    if (!largest.delta || format(Math.abs(largest.delta)) === "0") return;
    const { from, to, delta } = largest;
    const direction = delta > 0 ? "rose" : "fell";
    const distance = Math.abs(delta);
    const pct = from.value > 0 && to.value >= 0 ? " (" + format(distance / from.value * 100) + "%)" : "";
    const magnitudes = changes.map(c => Math.abs(c.delta)).sort((a,b) => a-b);
    const mid = Math.floor(magnitudes.length / 2);
    const median = (magnitudes[mid] + magnitudes[magnitudes.length - 1 - mid]) / 2;
    const context = changes.length >= 4 && distance > 3 * median
      ? ` The median absolute change was ${format(median)}. Check coverage for these two dates.`
      : changes.length > 1 ? " This was the largest change between consecutive observations." : "";
    return `${measure} ${direction} by ${format(distance)}${pct} from ${from.label} to ${to.label}.${context}`;
  }
  points.sort((a,b) => b.value - a.value);
  const top = points[0], next = points[1];
  if (top.value === points.at(-1)!.value) return;
  if (additive && points.every(p => p.value >= 0)) {
    const total = points.reduce((sum, p) => sum + p.value, 0);
    if (!Number.isFinite(total) || !total) return;
    const take = points.length >= 4 ? 2 : 1;
    const group = points.slice(0, take);
    const share = group.reduce((sum, p) => sum + p.value, 0) / total;
    return `${group.map(p => p.label).join(" and ")} accounted for ${format(share * 100)}% of ${measure} across the ${points.length} groups shown.`;
  }
  const gap = top.value - next.value;
  if (gap > 0 && format(gap) !== "0") return `${measure} was ${format(gap)} higher for ${top.label} than for ${next.label}, the next group.`;
}
