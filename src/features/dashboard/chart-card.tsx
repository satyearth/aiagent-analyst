"use client";

import type { WorkbookChartCard } from "@/lib/analytics/workbook-analytics";
import { chartPalette } from "@/lib/charts/chart-theme";
import { Chart, ResultTable } from "@/components/ui/chart";

export function safeName(name: string) {
  return name.replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").slice(0, 120) || "Cleanlytics";
}

export function DashboardChartCard({
  chart,
  featured = false,
  style,
  canMoveLeft,
  canMoveRight,
  onMove,
  onHide,
  onPick,
  onStyleChange,
  onFullscreen,
  onDownloadPng,
  busy,
}: {
  chart: WorkbookChartCard;
  featured?: boolean;
  style: { kind: string; color: string };
  canMoveLeft: boolean;
  canMoveRight: boolean;
  onMove: (dir: -1 | 1) => void;
  onHide: () => void;
  onPick?: (value:string)=>void;
  onStyleChange: (kind: string, color: string) => void;
  onFullscreen: () => void;
  onDownloadPng: () => void;
  busy: boolean;
}) {
  const requested = style.kind || chart.mapping.kind;
  const color = style.color || "";

  const showsShare = chart.mapping.kind === "bar"
    && ["sum", "count"].includes(chart.mapping.aggregation)
    && chart.result.rows.length >= 2 && chart.result.rows.length <= 10
    && chart.result.rows.every(row => row[1] != null && Number(row[1]) >= 0)
    && chart.result.rows.some(row => Number(row[1]) > 0);
  const available = chart.mapping.kind === "line"
    ? [["line", "Line"], ["area", "Area"], ["bar", "Columns"]]
    : chart.mapping.kind === "bar"
      ? [["bar", "Columns"], ...(showsShare ? [["donut", "Contribution"]] : [])]
      : [[chart.mapping.kind, "Distribution"]];

  const kind = available.some(([value]) => value === requested) ? requested : chart.mapping.kind;
  return (
    <section data-rows={chart.result.rows.length} className={featured ? "bn-panel bn-stack db-card-featured" : "bn-panel bn-stack"}>
      <div className="bn-line">
        <div>
          <h2>{chart.title}</h2>
          {chart.note && chart.note !== chart.title && <p className="bn-soft">{chart.note}</p>}
        </div>
        <details className="db-actions"><summary className="ws-tool" aria-label={chart.title+" actions"}>Actions</summary><div>
          {canMoveLeft && (
            <button type="button" className="ws-tool" aria-label={`Move ${chart.title} earlier`} onClick={() => onMove(-1)}>←</button>
          )}
          {canMoveRight && (
            <button type="button" className="ws-tool" aria-label={`Move ${chart.title} later`} onClick={() => onMove(1)}>→</button>
          )}
          <button type="button" className="ws-tool" onClick={onFullscreen}>Fullscreen</button>
          <button type="button" className="ws-tool" aria-label={`Hide ${chart.title}`} onClick={onHide}>Hide</button>
        </div></details>
      </div>

      <Chart
        result={chart.result}
        kind={kind}
        color={color || undefined}
        integerTicks={chart.mapping.aggregation === "count"}
        onPick={onPick}
        smoothLines={false}
      />
      {chart.finding && <p className="db-card-finding">{chart.finding}</p>}

      {chart.details && <details>
        <summary>View details</summary>
        <div className="bn-preview"><ResultTable result={chart.details} nullLabel="" /></div>
        {onPick && <label>Filter dashboard by {chart.mapping.dimension}{" "}
          <select value="" onChange={e=>onPick(e.target.value)}>
            <option value="" disabled>Choose a group</option>
            {chart.result.rows.map(([value])=>value && <option key={value}>{value}</option>)}
          </select>
        </label>}
      </details>}
      <details>
        <summary>Customize style &amp; inspect values</summary>
        <div className="bn-stack" style={{ marginTop: "var(--space-2)" }}>
          <div className="bn-actions">
            {available.length > 1 && (
              <label>
                Chart type{" "}
                <select value={kind} onChange={e => onStyleChange(e.target.value, color)}>
                  {available.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
              </label>
            )}
            <label>
              Color{" "}
              <select value={color} onChange={e => onStyleChange(kind, e.target.value)}>
                <option value="">Default</option>
                {["Blue", "Orange", "Teal", "Purple", "Gold", "Green"].map((name, idx) => (
                  <option key={name} value={chartPalette[idx]}>{name}</option>
                ))}
              </select>
            </label>
            <button type="button" className="ws-tool" disabled={busy} onClick={onDownloadPng}>
              Download PNG
            </button>
          </div>
          <div className="bn-preview">
            <ResultTable result={chart.result} nullLabel="" />
          </div>
        </div>
      </details>
    </section>
  );
}
