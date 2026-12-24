import { memo, useMemo, useState } from "react";
import { Chart, ResultTable } from "@/components/ui/chart";
import type { Result } from "@/lib/analytics/analytics";
import { download } from "@/lib/exports/download";
import { resultCsv } from "@/lib/exports/export";

function chartTypes(result: Result) {
  const { columns, rows } = result;
  function numeric(i: number) {
    return (
      rows.some((row) => row[i] != null) &&
      rows.every((row) => row[i] == null || (row[i].trim() !== "" && Number.isFinite(Number(row[i]))))
    );
  }
  if (!rows.length || columns.length < 2) return [];
  const types: string[] = [];
  const longitude = columns.findIndex((name) => /^(lon|lng|longitude)$/i.test(name));
  const latitude = columns.findIndex((name) => /^(lat|latitude)$/i.test(name));
  if (
    longitude >= 0 &&
    latitude >= 0 &&
    numeric(longitude) &&
    numeric(latitude) &&
    rows.every(
      (row) =>
        row[longitude] != null &&
        row[latitude] != null &&
        Math.abs(Number(row[longitude])) <= 180 &&
        Math.abs(Number(row[latitude])) <= 90,
    )
  )
    types.push("map");
  if (columns.length === 3 && numeric(2)) types.push("heatmap");
  if (!numeric(1)) return types;
  types.push("bar", "line", "area", "waterfall");
  if (columns.join(",") === "bin_start,frequency") types.push("histogram");
  if (columns.join(",") === "category,low,q1,median,q3,high") types.push("box");
  if (numeric(0)) {
    types.push("scatter");
    if (columns.length === 3 && numeric(2) && rows.every((r) => Number(r[2]) > 0)) types.push("bubble");
  }
  if (columns.length > 2 && columns.slice(1).every((_, i) => numeric(i + 1)))
    types.push("grouped", "stacked");
  if (
    rows.every((row) => row[1] !== null && Number(row[1]) >= 0) &&
    rows.some((row) => Number(row[1]) > 0) &&
    rows.length <= 20
  ) {
    types.push("treemap", "pie", "donut", "funnel");
  }
  return types;
}

type Props = {
  result: Result;
  kind?: string;
  disabled: boolean;
  change: (kind: string) => void;
  onError: (message: string) => void;
};

const StableTable = memo(ResultTable);

export function ChatResult({ result, kind, disabled, change, onError }: Props) {
  const [filter, setFilter] = useState("");
  const [labels, setLabels] = useState(false);
  const types = useMemo(() => chartTypes(result), [result]);
  const chart = kind && types.includes(kind) ? kind : "";
  const visible = useMemo(() => filter
    ? {
        ...result,
        rows: result.rows.filter((row) => row.some((v) => v?.toLowerCase().includes(filter.toLowerCase()))),
      }
    : result, [filter, result]);
  async function save(format: string) {
    try {
      if (format === "csv") return download(resultCsv(visible), "Analyst.csv");
      if (format === "json")
        return download(new Blob([JSON.stringify(visible)], { type: "application/json" }), "Analyst.json");
      if (format === "xlsx") {
        const { multiSheetWorkbookExport } = await import("@/lib/exports/xlsx");
        return download(multiSheetWorkbookExport([{ name: "Result", ...visible }]), "Analyst.xlsx");
      }
      const [{ createChart }, { buildChartOption }, { paperChart }] = await Promise.all([
        import("@/lib/charts/chart-renderer"),
        import("@/lib/charts/chart-option"),
        import("@/lib/charts/chart-theme"),
      ]);
      const instance = await createChart(document.createElement("div"), "canvas", 960, 520, undefined, chart);
      try {
        instance.setOption({
          ...buildChartOption(visible, chart, paperChart, undefined, labels, true, false, false),
          animation: false,
        });
        const canvas = instance.renderToCanvas({ pixelRatio: 2, backgroundColor: paperChart.surface });
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("Image unavailable");
        download(blob, "Analyst.png");
      } finally {
        instance.dispose();
      }
    } catch {
      onError("Could not generate " + format.toUpperCase() + " for this result.");
    }
  }
  return (
    <>
      <div className="chat-row">
        {types.length > 0 && (
          <select
            disabled={disabled}
            aria-label="Chart type"
            value={chart}
            onChange={(e) => change(e.target.value)}
          >
            <option value="">Table only</option>
            {types.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        )}
        {chart && ["bar", "line", "area", "pie", "donut"].includes(chart) && (
          <label>
            <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> Labels
          </label>
        )}
        {result.rows.length > 5 && (
          <input
            type="search"
            placeholder="Filter result"
            aria-label="Filter result"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        )}
        <select disabled={!visible.rows.length} aria-label="Export result" value="" onChange={(e) => save(e.target.value)}>
          <option value="" disabled>
            Export
          </option>
          {["csv", "json", "xlsx", ...(chart ? ["png"] : [])].map((f) => (
            <option value={f} key={f}>
              {f.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
      {chart === "waterfall" && <small>Final row represents the total.</small>}
      {chart && visible.rows.length > 0 && (
        <Chart result={visible} kind={chart} labels={labels} legend smoothLines={false} />
      )}
      {visible.rows.length ? <StableTable result={visible} /> :
        <p role="status">{filter ? "No matching rows. Clear the filter to see all rows." : "No rows returned."}</p>}
    </>
  );
}
