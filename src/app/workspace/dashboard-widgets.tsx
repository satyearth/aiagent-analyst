"use client";

import { useEffect, useState } from "react";
import type { Filter } from "@/lib/data/analytics";
import type { Dataset, Project, SavedQuery } from "@/lib/data/catalog";
import type { Board, Widget } from "@/lib/data/board-types";
import { executeWidgetQuery, type WidgetExecutionOutput } from "@/lib/data/dashboard-engine";
import { newVisualization, versionOf, type ChartKind, type Visualization, type VizFilter } from "@/lib/data/visualization-config";
import type { VizResult } from "@/lib/data/visualization-query";
import { Chart, ResultTable } from "./chart";
import { VisualizationCanvas } from "./visualization-canvas";

const legacyCharts = new Set(["bar", "line", "area", "pie", "donut", "scatter", "heatmap", "box", "treemap", "histogram", "kpi", "table"]);

function toVizRender(data: Dataset, w: Widget, out: WidgetExecutionOutput): { vizData: VizResult; vizConfig: Visualization } {
  const kind = (w.mapping.kind || "column") as ChartKind;
  const vizConfig = newVisualization(data, kind, {
    category: [{ field: out.result.columns[0] ?? w.mapping.dimension, agg: "none" }],
    value: out.result.columns[1] ? [{ field: out.result.columns[1], agg: "none" }] : [],
    ...(kind === "stacked" && out.result.columns[2] ? { series: [{ field: out.result.columns[1], agg: "none" }], value: [{ field: out.result.columns[2], agg: "none" }] } : {}),
    ...(kind === "sankey" && out.result.columns[2] ? { source: [{ field: out.result.columns[0], agg: "none" }], destination: [{ field: out.result.columns[1], agg: "none" }], value: [{ field: out.result.columns[2], agg: "none" }] } : {}),
    ...(kind === "combo" && out.result.columns[2] ? { secondary: [{ field: out.result.columns[2], agg: "none" }] } : {}),
    ...(kind === "bullet" && out.result.columns[2] ? { target: [{ field: out.result.columns[2], agg: "none" }] } : {}),
  });
  vizConfig.style = {
    ...vizConfig.style,
    colors: [w.color || "#625acb", "#168080", "#d27737", "#ac498a"],
    labels: w.labels,
    legend: Boolean(w.legend),
    variant: w.variant,
  };
  const vizData: VizResult = {
    result: out.result,
    columns: out.result.columns.map((c, idx) => ({
      zone: idx === 0 ? "category" : idx === 2 && kind === "combo" ? "secondary" : idx === 2 && kind === "bullet" ? "target" : "value",
      name: c,
      type: idx === 0 ? "VARCHAR" : "DOUBLE",
      binding: { field: c, agg: "none" },
    })),
    truncated: out.metrics.truncated,
    sampled: out.metrics.sampled,
    notes: out.notes,
    elapsed: out.metrics.queryMs,
  };
  return { vizData, vizConfig };
}

export function DashboardWidgetBody({
  board,
  widget: w,
  data,
  datasets,
  project,
  savedQueries,
  filters,
  nestedFilters,
  cross,
  drilled,
  scenarioMultipliers,
  slicerSelections,
  refreshToken,
  view,
  onPick,
  onSlicerChange,
  onNavigatePage,
  onApplyBookmark,
  onScenarioChange,
  onOutput,
}: {
  board: Board;
  widget: Widget;
  data: Dataset;
  datasets: Dataset[];
  project?: Project;
  savedQueries: SavedQuery[];
  filters: Filter[];
  nestedFilters: VizFilter[];
  cross?: Filter;
  drilled: boolean;
  scenarioMultipliers: Record<string, number>;
  slicerSelections: Record<string, string[]>;
  refreshToken: number;
  view: boolean;
  onPick: (value: string) => void;
  onSlicerChange: (field: string, values: string[], syncGroup?: string, mode?: Widget["slicerMode"]) => void;
  onNavigatePage: (pageId: string) => void;
  onApplyBookmark: (bookmarkId: string) => void;
  onScenarioChange: (measure: string, multiplier: number) => void;
  onOutput: (widgetId: string, out: WidgetExecutionOutput) => void;
}) {
  const kind = w.widgetType ?? "chart";
  const [output, setOutput] = useState<WidgetExecutionOutput>();
  const [error, setError] = useState("");
  const [hoverInfo, setHoverInfo] = useState<string>();
  const [rangeMin, setRangeMin] = useState("");
  const [rangeMax, setRangeMax] = useState("");
  const [relDays, setRelDays] = useState("30");

  useEffect(() => {
    let live = true;
    const ac = new AbortController();
    const effectiveWidget = drilled && w.drill
      ? { ...w, mapping: { ...w.mapping, dimension: w.drill } }
      : w;
    const mergedFilters = cross && cross.field !== w.mapping.dimension
      ? [...filters, cross]
      : (cross && w.interactionMode === "highlight" ? filters : (cross ? [...filters, cross] : filters));

    void executeWidgetQuery({
      data,
      datasets,
      project,
      widget: effectiveWidget,
      filters: mergedFilters,
      nestedFilters,
      savedQueries,
      scenarioMultipliers,
      signal: ac.signal,
      bypassCache: refreshToken > 0,
    })
      .then(res => {
        if (!live) return;
        setOutput(res);
        setError("");
        onOutput(w.id, res);
      })
      .catch(err => {
        if (!live || ac.signal.aborted) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => { live = false; ac.abort(); };
  }, [data, datasets, project, w, filters, nestedFilters, savedQueries, cross, drilled, scenarioMultipliers, refreshToken, onOutput]);

  if (kind === "text") {
    return (
      <div className="db-widget-body">
        <div className="db-text-card">{w.textContent || "Add dashboard notes, narrative highlights, or insights in settings."}</div>
        {w.annotationNote && <small style={{ color: "var(--soft)" }}>Note: {w.annotationNote}</small>}
      </div>
    );
  }

  if (kind === "shape") {
    return (
      <div className="db-widget-body">
        <div className="db-shape" data-shape={w.shapeKind ?? "rect"} style={{ borderColor: w.borderColor, background: w.bgColor }}>
          {w.shapeKind === "divider" ? null : (w.shapeText || w.title || "Callout")}
        </div>
      </div>
    );
  }

  if (kind === "image") {
    return (
      <div className="db-widget-body" style={{ alignItems: "center", justifyContent: "center" }}>
        {w.imageDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- Validated local data URL from safeImageDataUrlSchema
          <img src={w.imageDataUrl} alt={w.imageAlt || w.title || "Local widget visual"} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 6 }} />
        ) : (
          <p style={{ color: "var(--soft)", fontSize: ".82rem" }}>Upload a PNG, JPEG, WEBP, or GIF image in settings.</p>
        )}
      </div>
    );
  }

  if (kind === "nav") {
    return (
      <div className="db-widget-body" style={{ alignItems: "center", justifyContent: "center" }}>
        <button
          className="ws-primary"
          onClick={() => {
            if (w.targetBookmarkId) onApplyBookmark(w.targetBookmarkId);
            else if (w.targetPageId) onNavigatePage(w.targetPageId);
          }}
        >
          {w.shapeText || w.title || "Go to page"}
        </button>
      </div>
    );
  }

  if (kind === "scenario") {
    const sc = w.scenarioConfig ?? {
      paramName: "Growth multiplier",
      targetMeasure: w.mapping.measure,
      baseMultiplier: 1,
      min: -50,
      max: 100,
      step: 5,
      current: 0,
      unit: "%",
    };
    const activeVal = ((scenarioMultipliers[sc.targetMeasure] ?? 1) - 1) * 100;
    return (
      <div className="db-widget-body">
        <strong>{sc.paramName} ({sc.targetMeasure})</strong>
        <label style={{ display: "grid", gap: 6, fontSize: ".85rem" }}>
          <span>Scenario shift: <strong>{activeVal >= 0 ? `+${Math.round(activeVal)}` : Math.round(activeVal)}{sc.unit ?? "%"}</strong></span>
          <input
            type="range"
            aria-label={`What-if scenario ${sc.paramName}`}
            min={sc.min}
            max={sc.max}
            step={sc.step}
            value={Math.round(activeVal)}
            onChange={e => onScenarioChange(sc.targetMeasure, 1 + Number(e.target.value) / 100)}
          />
        </label>
        {!view && <small style={{ color: "var(--soft)" }}>Adjusts {sc.targetMeasure} widgets locally without altering source rows.</small>}
      </div>
    );
  }

  if (error) return <div className="db-widget-body"><p role="alert">{error}</p></div>;
  if (!output) return <div className="db-widget-body"><p>Loading widget…</p></div>;

  if (kind === "slicer") {
    const field = w.mapping.dimension;
    const mode = w.slicerMode ?? "list";
    const selected = slicerSelections[field] ?? [];
    return (
      <div className="db-widget-body">
        {mode === "relative" ? (
          <div className="db-group">
            <label style={{ fontSize: ".82rem" }}>Last N days
              <input type="number" min={1} max={3660} value={relDays} onChange={e => setRelDays(e.target.value)} />
            </label>
            <button className="ws-tool" onClick={() => onSlicerChange(field, [`__recent__:${relDays}`], w.slicerSyncGroup, "relative")}>Apply</button>
          </div>
        ) : mode === "range" || mode === "date" ? (
          <div className="db-group">
            <input placeholder={output.slicerBounds?.min || "Min"} aria-label={`Slicer ${field} min`} value={rangeMin} onChange={e => setRangeMin(e.target.value)} style={{ width: 92 }} />
            <input placeholder={output.slicerBounds?.max || "Max"} aria-label={`Slicer ${field} max`} value={rangeMax} onChange={e => setRangeMax(e.target.value)} style={{ width: 92 }} />
            <button className="ws-tool" onClick={() => onSlicerChange(field, [rangeMin, rangeMax], w.slicerSyncGroup, mode)}>Apply</button>
          </div>
        ) : (
          <div className="db-slicer-list" role="group" aria-label={`Slicer ${field}`}>
            {(output.slicerValues ?? []).map(val => {
              const checked = selected.includes(val);
              return (
                <label key={val}>
                  <input
                    type="checkbox"
                    aria-label={val}
                    checked={checked}
                    onChange={e => {
                      const next = e.target.checked ? [...selected, val] : selected.filter(x => x !== val);
                      onSlicerChange(field, next, w.slicerSyncGroup, "list");
                    }}
                  />
                  <span>{val}</span>
                </label>
              );
            })}
            {!output.slicerValues?.length && <small style={{ color: "var(--soft)" }}>No distinct values</small>}
          </div>
        )}
        {selected.length > 0 && (
          <button className="ws-tool" onClick={() => onSlicerChange(field, [], w.slicerSyncGroup, mode)}>Reset {field}</button>
        )}
      </div>
    );
  }

  if (kind === "insight") {
    return (
      <div className="db-widget-body">
        {(output.insights ?? []).length ? (
          output.insights!.map((ins, idx) => (
            <div key={idx} className="ws-insight" style={{ padding: 8 }}>
              <strong>{ins.title}</strong>
              <span style={{ fontSize: ".8rem", color: "var(--soft)" }}>{ins.detail}</span>
            </div>
          ))
        ) : (
          <p style={{ fontSize: ".84rem", color: "var(--soft)" }}>No notable statistical anomalies or shifts in active selection.</p>
        )}
      </div>
    );
  }

  if (kind === "kpi" || kind === "progress" || kind === "sparkline") {
    const cmp = output.comparison;
    const valStr = output.result.rows[0]?.[0] ?? "—";
    const pct = cmp?.target && cmp.target > 0 ? Math.min(100, Math.round((cmp.primary / cmp.target) * 100)) : undefined;
    const spark = cmp?.sparkline ?? [];
    const sparkMax = Math.max(1, ...spark.map(Number));
    const sparkMin = Math.min(0, ...spark.map(Number));
    const span = Math.max(1e-6, sparkMax - sparkMin);
    const points = spark.length > 1
      ? spark.map((v, i) => `${Math.round((i / (spark.length - 1)) * 180)},${Math.round(36 - ((Number(v) - sparkMin) / span) * 32)}`).join(" ")
      : "";

    return (
      <div className="db-widget-body">
        <div className="db-kpi-card">
          <strong className="ws-kpi" style={{ padding: 0 }}>{valStr}</strong>
          {cmp?.deltaPct !== undefined && (
            <span className="db-kpi-delta" data-up={cmp.deltaPct >= 0}>
              {cmp.deltaPct >= 0 ? "▲ +" : "▼ "}{cmp.deltaPct.toFixed(1)}% vs {w.comparisonField}
            </span>
          )}
          {pct !== undefined && (
            <div style={{ width: "100%", display: "grid", gap: 3 }}>
              <div className="db-progress-track"><span className="db-progress-fill" style={{ width: `${pct}%`, background: w.color }} /></div>
              <small style={{ color: "var(--soft)" }}>{pct}% of target ({cmp?.target?.toLocaleString()})</small>
            </div>
          )}
          {points && (
            <svg viewBox="0 0 180 40" style={{ width: "100%", height: 38 }} aria-label="KPI trend sparkline">
              <polyline fill="none" stroke={w.color || board.theme?.palette?.[0] || "#5b92dd"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={points} />
            </svg>
          )}
        </div>
      </div>
    );
  }

  if (kind === "pivot") {
    return (
      <div className="db-widget-body">
        <ResultTable result={output.result} />
        {output.notes.length > 0 && <small style={{ color: "var(--soft)" }}>{output.notes[0]}</small>}
      </div>
    );
  }

  // Standard Charts + All 24 Module 9 Charts + Modeled/Analysis Tables
  const useLegacy = legacyCharts.has(w.mapping.kind) && !w.variant;
  let rendered: React.ReactNode;
  if (useLegacy) {
    rendered = (
      <Chart
        kind={w.mapping.kind}
        result={output.result}
        color={w.color || board.theme?.palette?.[0] || "#625acb"}
        labels={w.labels}
        legend={w.legend}
        onPick={val => {
          if (w.tooltipConfig?.enabled) {
            const matchRow = output.result.rows.find(r => r[0] === val);
            setHoverInfo(matchRow ? output.result.columns.map((c, idx) => `${c}: ${matchRow[idx]}`).join(" · ") : val);
          }
          onPick(val);
        }}
      />
    );
  } else {
    const { vizData, vizConfig } = toVizRender(data, w, output);
    rendered = (
      <VisualizationCanvas
        data={vizData}
        config={vizConfig}
        onSelect={rows => {
          const val = output.result.rows[rows[0]]?.[0];
          if (val != null) onPick(val);
        }}
      />
    );
  }

  const stale = Boolean(
    w.visualization?.config.source.version &&
    w.visualization.config.source.datasetId === data.id &&
    w.visualization.config.source.version !== versionOf(data),
  );

  return (
    <div className="db-widget-body">
      {rendered}
      {hoverInfo && <small className="ws-badge" role="status">{hoverInfo}</small>}
      {(output.metrics.sampled || output.metrics.truncated || stale) && (
        <small style={{ color: "var(--soft)", fontSize: ".72rem" }}>
          {stale ? "Source version updated · Refresh recommended" : output.notes[0] ?? "Bounded result"}
        </small>
      )}
    </div>
  );
}
