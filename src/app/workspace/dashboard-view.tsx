"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dataset } from "@/lib/data/catalog";
import { editDataset, original } from "@/lib/data/catalog";
import { chartPalette } from "@/lib/data/chart-theme";
import { download } from "@/lib/data/download";
import { page } from "@/lib/data/engine";
import {
  activeProjectTables,
  buildWorkbookReport,
  computeWorkbookAnalysis,
  type DashboardFilters,
  type WorkbookChartCard,
} from "@/lib/data/workbook-analytics";
import { BeginnerPending, WorkbookTabs, errorText, shortDatasetLabel } from "./beginner-ui";
import { Chart, ResultTable } from "./chart";
import { useDatasets } from "./datasets";
import { Glyph } from "./glyph";

function safeName(name: string) {
  return name.replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").slice(0, 120) || "Cleanlytics";
}

function DashboardChartCard({
  chart,
  style,
  canMoveLeft,
  canMoveRight,
  onMove,
  onHide,
  onStyleChange,
  onFullscreen,
  onDownloadPng,
  busy,
}: {
  chart: WorkbookChartCard;
  style: { kind: string; color: string };
  canMoveLeft: boolean;
  canMoveRight: boolean;
  onMove: (dir: -1 | 1) => void;
  onHide: () => void;
  onStyleChange: (kind: string, color: string) => void;
  onFullscreen: () => void;
  onDownloadPng: () => void;
  busy: boolean;
}) {
  const kind = style.kind || chart.mapping.kind;
  const color = style.color || "";

  const showsShare = chart.mapping.kind === "bar"
    && chart.result.rows.length <= 10
    && chart.result.rows.every(row => row[1] != null && Number(row[1]) >= 0)
    && chart.result.rows.some(row => Number(row[1]) > 0);
  const available = chart.mapping.kind === "line"
    ? [["line", "Line"], ["area", "Area"], ["bar", "Columns"]]
    : chart.mapping.kind === "bar"
      ? [["bar", "Columns"], ...(showsShare ? [["donut", "Contribution"]] : [])]
      : [["histogram", "Distribution"]];

  return (
    <section className="bn-panel bn-stack">
      <div className="bn-line">
        <div>
          <h2>{chart.title}</h2>
          <p className="bn-soft">{chart.note}</p>
        </div>
        <div className="ss-toolbar-group">
          {canMoveLeft && (
            <button type="button" className="ws-tool" aria-label={`Move ${chart.title} earlier`} onClick={() => onMove(-1)}>←</button>
          )}
          {canMoveRight && (
            <button type="button" className="ws-tool" aria-label={`Move ${chart.title} later`} onClick={() => onMove(1)}>→</button>
          )}
          <button type="button" className="ws-tool" onClick={onFullscreen}>Fullscreen</button>
          <button type="button" className="ws-tool" aria-label={`Hide ${chart.title}`} onClick={onHide}>Hide</button>
        </div>
      </div>

      <Chart
        result={chart.result}
        kind={kind}
        color={color || undefined}
        integerTicks={chart.mapping.aggregation === "count"}
        smoothLines={false}
      />
      {chart.finding && <p>{chart.finding}</p>}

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

export function DashboardView({ data }: { data: Dataset }) {
  const { datasets, project, refreshAll } = useDatasets();

  const savedConfig = data.beginnerDashboard;
  const [filters, setFilters] = useState<DashboardFilters>(() => savedConfig?.filters ?? {});
  const [hiddenCharts, setHiddenCharts] = useState<string[]>(() => savedConfig?.hiddenCharts ?? []);
  const [chartOrder, setChartOrder] = useState<string[]>(() => savedConfig?.chartOrder ?? []);
  const [chartStyles, setChartStyles] = useState<Record<string, { kind: string; color: string }>>(
    () => savedConfig?.chartStyles ?? {},
  );

  const [analysis, setAnalysis] = useState<Awaited<ReturnType<typeof computeWorkbookAnalysis>>>();
  const [loadError, setLoadError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [fullscreenChart, setFullscreenChart] = useState<WorkbookChartCard>();
  const modalRef = useRef<HTMLDialogElement>(null);

  const relKey = useMemo(
    () => (project?.model?.relationships ?? []).map(r => `${r.id}:${r.active}`).join(","),
    [project?.model?.relationships],
  );

  useEffect(() => {
    let live = true;
    void computeWorkbookAnalysis(
      data,
      datasets,
      project?.model?.relationships ?? [],
      undefined,
      filters,
    ).then(
      res => {
        if (!live) return;
        setLoadError("");
        setAnalysis(res);
      },
      err => {
        if (live) setLoadError(errorText(err));
      },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.id, data.rowCount, datasets.length, relKey, filters.dateFrom, filters.dateTo, filters.categoryValue, reloadTick]);

  useEffect(() => {
    const dlg = modalRef.current;
    if (!dlg) return;
    if (fullscreenChart && !dlg.open) dlg.showModal();
    if (!fullscreenChart && dlg.open) dlg.close();
  }, [fullscreenChart]);

  async function persistDashboard(next: NonNullable<Dataset["beginnerDashboard"]>) {
    const targetId = analysis?.primary.id ?? data.id;
    try {
      await editDataset(targetId, () => ({ beginnerDashboard: next }));
      if (targetId !== data.id) {
        await editDataset(data.id, () => ({ beginnerDashboard: next }));
      }
      await refreshAll();
    } catch {
      // Non-fatal persistence safeguard
    }
  }

  function updateFilters(next: DashboardFilters) {
    setFilters(next);
    void persistDashboard({ filters: next, hiddenCharts, chartOrder, chartStyles });
  }

  function updateStyles(title: string, kind: string, color: string) {
    const nextStyles = { ...chartStyles, [title]: { kind, color } };
    setChartStyles(nextStyles);
    void persistDashboard({ filters, hiddenCharts, chartOrder, chartStyles: nextStyles });
  }

  function hideChart(title: string) {
    const nextHidden = [...new Set([...hiddenCharts, title])];
    setHiddenCharts(nextHidden);
    void persistDashboard({ filters, hiddenCharts: nextHidden, chartOrder, chartStyles });
  }

  function restoreHidden() {
    setHiddenCharts([]);
    void persistDashboard({ filters, hiddenCharts: [], chartOrder, chartStyles });
  }

  function resetDashboard() {
    setFilters({});
    setHiddenCharts([]);
    setChartOrder([]);
    setChartStyles({});
    void persistDashboard({ filters: {}, hiddenCharts: [], chartOrder: [], chartStyles: {} });
  }

  const orderedCharts = useMemo(() => {
    const raw = analysis?.charts ?? [];
    if (!chartOrder.length) return raw;
    const rank = new Map(chartOrder.map((t, i) => [t, i]));
    return [...raw].sort((a, b) => (rank.get(a.title) ?? 999) - (rank.get(b.title) ?? 999));
  }, [analysis?.charts, chartOrder]);

  const visibleCharts = orderedCharts.filter(c => !hiddenCharts.includes(c.title));

  function moveChart(title: string, dir: -1 | 1) {
    const titles = visibleCharts.map(c => c.title);
    const idx = titles.indexOf(title);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= titles.length) return;
    const swapped = [...titles];
    [swapped[idx], swapped[target]] = [swapped[target], swapped[idx]];
    const fullOrder = [...swapped, ...hiddenCharts.filter(h => !swapped.includes(h))];
    setChartOrder(fullOrder);
    void persistDashboard({ filters, hiddenCharts, chartOrder: fullOrder, chartStyles });
  }

  const activeTables = useMemo(() => activeProjectTables(data, datasets), [data, datasets]);
  const bookLabel = (data.workbookName ?? shortDatasetLabel(data)).replace(/\.[^.]+$/, "");
  const isCustomized =
    Boolean(filters.dateFrom || filters.dateTo || filters.categoryValue)
    || hiddenCharts.length > 0
    || chartOrder.length > 0
    || Object.keys(chartStyles).length > 0;

  async function runAction(label: string, fn: () => Promise<string>) {
    if (busy) return;
    setBusy(label);
    setNotice("");
    setActionError("");
    try {
      setNotice(await fn());
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function downloadPdf() {
    if (!analysis) return "";
    const report = buildWorkbookReport(analysis.primary, analysis);
    const { exportReportPdf } = await import("@/lib/data/pdf");
    download(await exportReportPdf(analysis.primary, report), `${safeName(bookLabel)}-dashboard.pdf`);
    return "Dashboard PDF downloaded.";
  }

  async function downloadExcel() {
    const multi = activeTables.length > 1 && Boolean(data.workbookName);
    if (multi) {
      const totalCells = activeTables.reduce((s, d) => s + d.rowCount * d.columns.length, 0);
      if (totalCells > 200000 || activeTables.some(d => d.rowCount > 1048575 || d.columns.length > 16384)) {
        throw new Error("Workbook exceeds browser Excel export limit. Download CSV instead.");
      }
      const { multiSheetWorkbookExport } = await import("@/lib/data/xlsx");
      const sheets = [];
      for (const ds of activeTables) {
        const res = await page(ds, { search: "", filters: [], sorting: [], offset: 0, limit: ds.rowCount });
        sheets.push({
          name: shortDatasetLabel(ds),
          columns: ds.columns.map(c => c.name),
          types: ds.columns.map(c => c.type),
          rows: res.rows,
          freezeHeader: true,
          autoFilter: true,
        });
      }
      download(multiSheetWorkbookExport(sheets), `${safeName(bookLabel)}-cleaned.xlsx`);
      return "Cleaned Excel workbook downloaded (values & headers only — formulas aren't carried over).";
    }
    const { exportRows } = await import("@/lib/data/export");
    download(await exportRows(data, "xlsx", new AbortController().signal, () => {}), `${safeName(bookLabel)}-cleaned.xlsx`);
    return "Cleaned Excel file downloaded (values & headers only).";
  }

  async function downloadCsv() {
    const { exportRows } = await import("@/lib/data/export");
    download(await exportRows(data, "csv", new AbortController().signal, () => {}), `${safeName(bookLabel)}-cleaned.csv`);
    return "Cleaned CSV downloaded.";
  }

  async function downloadOriginalFile() {
    const blob = await original(data);
    download(blob, data.workbookName ?? `${safeName(bookLabel)}-original.${data.format || "csv"}`);
    return "Original file downloaded.";
  }

  async function downloadChartPng(chart: WorkbookChartCard) {
    const st = chartStyles[chart.title] ?? { kind: chart.mapping.kind, color: "" };
    const [{ createChart }, { buildChartOption }, { paperChart }] = await Promise.all([
      import("@/lib/data/chart-renderer"),
      import("@/lib/data/chart-option"),
      import("@/lib/data/chart-theme"),
    ]);
    const el = document.createElement("div");
    const instance = await createChart(el, "canvas", 960, 520);
    try {
      const opt = buildChartOption(
        chart.result,
        st.kind || chart.mapping.kind,
        paperChart,
        st.color || undefined,
        false,
        false,
        chart.mapping.aggregation === "count",
        false,
      );
      instance.setOption({
        ...opt,
        animation: false,
        backgroundColor: paperChart.surface,
        title: { text: chart.title, left: 16, top: 12, textStyle: { color: paperChart.text, fontSize: 17 } },
        grid: { ...opt.grid, top: 54 },
      });
      const canvas = instance.renderToCanvas({ pixelRatio: 2, backgroundColor: paperChart.surface });
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(v => (v ? resolve(v) : reject(new Error("Could not encode PNG."))), "image/png"),
      );
      download(blob, `${safeName(chart.title)}.png`);
      return "Chart image downloaded.";
    } finally {
      instance.dispose();
    }
  }

  const matchesActive = Boolean(
    analysis && (analysis.primary.id === data.id || analysis.tables.some(t => t.id === data.id)),
  );
  if (!analysis || !matchesActive) {
    return (
      <div className="bn-page">
        <BeginnerPending error={loadError} retry={() => { setLoadError(""); setReloadTick(t => t + 1); }} busy="Building your dashboard locally…" />
      </div>
    );
  }

  const fOpts = analysis.filterOptions;
  const hasFilters = Boolean(fOpts?.dateMin || fOpts?.categoryColumn);

  return (
    <div className="bn-page">
      <header className="ss-head">
        <div className="ss-head-title">
          <h1>{bookLabel}</h1>
          <p className="ss-head-meta">
            {analysis.reportingPeriod ? `${analysis.reportingPeriod} · ` : ""}
            {activeTables.length} {activeTables.length === 1 ? "table" : "tables"} · Computed in your browser
          </p>
        </div>

        <div className="ss-head-actions">
          <Link className="ws-tool" href="/preview">Back to Cleaned Data</Link>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void runAction("Preparing Excel…", downloadExcel)}>
            Download Excel
          </button>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void runAction("Preparing CSV…", downloadCsv)}>
            Download CSV
          </button>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void runAction("Fetching original…", downloadOriginalFile)}>
            Original file
          </button>
          <button type="button" className="ws-primary" disabled={Boolean(busy)} onClick={() => void runAction("Generating PDF…", downloadPdf)}>
            Download PDF
          </button>
        </div>
      </header>

      <WorkbookTabs data={data} />

      {hasFilters && (
        <section className="ss-toolbar" aria-label="Dashboard filters">
          <div className="ss-toolbar-group">
            {fOpts?.dateMin && (
              <>
                <label style={{ fontSize: "0.82rem", color: "var(--soft)" }}>
                  From{" "}
                  <input
                    type="date"
                    min={fOpts.dateMin}
                    max={filters.dateTo || fOpts.dateMax}
                    value={filters.dateFrom ?? ""}
                    onChange={e => updateFilters({ ...filters, dateFrom: e.target.value || undefined })}
                  />
                </label>
                <label style={{ fontSize: "0.82rem", color: "var(--soft)" }}>
                  To{" "}
                  <input
                    type="date"
                    min={filters.dateFrom || fOpts.dateMin}
                    max={fOpts.dateMax}
                    value={filters.dateTo ?? ""}
                    onChange={e => updateFilters({ ...filters, dateTo: e.target.value || undefined })}
                  />
                </label>
              </>
            )}
            {fOpts?.categoryColumn && (
              <label style={{ fontSize: "0.82rem", color: "var(--soft)" }}>
                {fOpts.categoryColumn}{" "}
                <select
                  value={filters.categoryValue ?? ""}
                  onChange={e => updateFilters({ ...filters, categoryValue: e.target.value || undefined })}
                >
                  <option value="">All</option>
                  {fOpts.categoryValues.map(val => (
                    <option key={val} value={val}>{val}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="ss-toolbar-group">
            {hiddenCharts.length > 0 && (
              <button type="button" className="ws-tool" onClick={restoreHidden}>
                Show hidden charts ({hiddenCharts.length})
              </button>
            )}
            {isCustomized && (
              <button type="button" className="ws-tool" onClick={resetDashboard}>
                Reset dashboard
              </button>
            )}
          </div>
        </section>
      )}

      {!hasFilters && isCustomized && (
        <div className="bn-actions">
          {hiddenCharts.length > 0 && (
            <button type="button" className="ws-tool" onClick={restoreHidden}>Show hidden charts ({hiddenCharts.length})</button>
          )}
          <button type="button" className="ws-tool" onClick={resetDashboard}>Reset dashboard</button>
        </div>
      )}

      {busy && <p role="status" className="bn-message">{busy}</p>}
      {notice && <p role="status" className="bn-message">{notice}</p>}
      {(actionError || loadError) && <p role="alert" className="bn-message">{actionError || loadError}</p>}

      <section className="bn-metrics" aria-label="Key numbers">
        {analysis.kpis.map(k => (
          <div className="bn-metric" key={k.title}>
            <span>{k.title}</span>
            <strong>{k.value}</strong>
            <small>{k.note}</small>
          </div>
        ))}
      </section>

      {visibleCharts.length > 0 && (
        <div className="bn-plots">
          {visibleCharts.map((chart, idx) => (
            <DashboardChartCard
              key={chart.title}
              chart={chart}
              style={chartStyles[chart.title] ?? { kind: chart.mapping.kind, color: "" }}
              canMoveLeft={idx > 0}
              canMoveRight={idx < visibleCharts.length - 1}
              onMove={dir => moveChart(chart.title, dir)}
              onHide={() => hideChart(chart.title)}
              onStyleChange={(kind, color) => updateStyles(chart.title, kind, color)}
              onFullscreen={() => setFullscreenChart(chart)}
              onDownloadPng={() => void runAction("Exporting chart PNG…", () => downloadChartPng(chart))}
              busy={Boolean(busy)}
            />
          ))}
        </div>
      )}

      {(analysis.insights.length > 0 || analysis.limitations.length > 0 || analysis.definitions.length > 0) && (
        <section className="bn-panel bn-stack" aria-label="Plain-language findings">
          <h2>Key findings &amp; notes</h2>
          {analysis.insights.length > 0 && (
            <ul className="bn-bullets">
              {analysis.insights.map(line => <li key={line}>{line}</li>)}
            </ul>
          )}
          {analysis.limitations.length > 0 && (
            <>
              <h3>Data scope &amp; notes</h3>
              <ul className="bn-bullets">
                {analysis.limitations.map(line => <li key={line}>{line}</li>)}
              </ul>
            </>
          )}
          {analysis.definitions.length > 0 && (
            <details>
              <summary>How these numbers are calculated</summary>
              <dl className="bn-defs">
                {analysis.definitions.map(d => (
                  <div key={d.term}><dt>{d.term}</dt><dd>{d.meaning}</dd></div>
                ))}
              </dl>
            </details>
          )}
        </section>
      )}

      <dialog
        ref={modalRef}
        className="ws-confirm"
        style={{ width: "min(960px, 92vw)", maxWidth: "92vw" }}
        aria-label={fullscreenChart?.title ?? "Fullscreen chart"}
        onClose={() => setFullscreenChart(undefined)}
        onClick={e => { if (e.target === e.currentTarget) setFullscreenChart(undefined); }}
      >
        {fullscreenChart && (
          <div style={{ padding: "var(--space-4)", display: "grid", gap: "var(--space-3)" }}>
            <div className="bn-line">
              <div>
                <h2>{fullscreenChart.title}</h2>
                <p className="bn-soft">{fullscreenChart.note}</p>
              </div>
              <button type="button" className="ws-tool" aria-label="Close fullscreen chart" onClick={() => setFullscreenChart(undefined)}>
                <Glyph name="close" />
              </button>
            </div>
            <Chart
              result={fullscreenChart.result}
              kind={(chartStyles[fullscreenChart.title]?.kind) || fullscreenChart.mapping.kind}
              color={(chartStyles[fullscreenChart.title]?.color) || undefined}
              integerTicks={fullscreenChart.mapping.aggregation === "count"}
              smoothLines={false}
            />
            {fullscreenChart.finding && <p>{fullscreenChart.finding}</p>}
          </div>
        )}
      </dialog>
    </div>
  );
}
