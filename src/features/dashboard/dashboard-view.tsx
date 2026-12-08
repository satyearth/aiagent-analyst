"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dataset } from "@/lib/storage/catalog";
import { editDataset, original } from "@/lib/storage/catalog";
import { download } from "@/lib/exports/download";
import { page } from "@/lib/database/engine";
import { emptyModel, validateModel } from "@/lib/analytics/modeling";
import {
  activeProjectTables,
  computeWorkbookAnalysis,
  proposeWorkbookImprovements,
  type ConnectionProposal,
  type DashboardFilters,
  type WorkbookChartCard,
} from "@/lib/analytics/workbook-analytics";
import { PendingState } from "@/components/ui/page-header";
import { WorkbookTabs, shortDatasetLabel } from "@/components/ui/workbook-tabs";
import { errorText } from "@/hooks/use-async-resource";
import { Chart, ResultTable } from "@/components/ui/chart";
import { useDatasets } from "@/providers/dataset-provider";
import { Glyph } from "@/components/ui/glyph";
import { LocalIntelligenceControl } from "@/components/ui/local-ai-toggle";
import { requestGroundedReportSummary, useLocalAiState } from "@/lib/intelligence/local-ai";
import { DashboardChartCard, safeName } from "./chart-card";

export function DashboardView({ data }: { data: Dataset }) {
  const { datasets, project, updateProject, refreshAll } = useDatasets();
  const aiState = useLocalAiState();

  const savedConfig = data.beginnerDashboard;
  const [filters, setFilters] = useState<DashboardFilters>(() => savedConfig?.filters ?? {});
  const [hiddenCharts, setHiddenCharts] = useState<string[]>(() => savedConfig?.hiddenCharts ?? []);
  const [chartOrder, setChartOrder] = useState<string[]>(() => savedConfig?.chartOrder ?? []);
  const [chartStyles, setChartStyles] = useState<Record<string, { kind: string; color: string }>>(
    () => savedConfig?.chartStyles ?? {},
  );

  const [analysisState, setAnalysisState] = useState<{
    result: Awaited<ReturnType<typeof computeWorkbookAnalysis>>;
    dataId: string;
    tablesSignature: string;
    relKey: string;
  }>();
  const analysis = analysisState?.result;
  const [pendingLinks, setPendingLinks] = useState<ConnectionProposal[]>([]);
  const [aiNote, setAiNote] = useState<{ summary: string; modelId?: string }>();
  const [loadError, setLoadError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [fullscreenChart, setFullscreenChart] = useState<WorkbookChartCard>();
  const modalRef = useRef<HTMLDialogElement>(null);

  const activeTables = useMemo(() => activeProjectTables(data, datasets), [data, datasets]);
  const tablesSignature = useMemo(
    () => activeTables.map(t => `${t.id}:${t.storageKey ?? ""}:${t.rowCount}:${t.step?.at ?? 0}`).join("|"),
    [activeTables],
  );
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
        setAnalysisState({ result: res, dataId: data.id, tablesSignature, relKey });
      },
      err => {
        if (live) setLoadError(errorText(err));
      },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.id, tablesSignature, relKey, filters.dateFrom, filters.dateTo, filters.categoryValue, reloadTick]);

  // Surface safe optional multi-sheet connections when relevant and unconfirmed
  useEffect(() => {
    let live = true;
    if (activeTables.length < 2) {
      queueMicrotask(() => { if (live) setPendingLinks([]); });
      return;
    }
    void proposeWorkbookImprovements(activeTables, project?.model?.relationships ?? [])
      .then(res => {
        if (!live) return;
        setPendingLinks(res.connections.filter(c => c.safe && !c.alreadySaved));
      })
      .catch(() => {});
    return () => { live = false; };
  }, [activeTables, project?.model?.relationships]);

  // Optional grounded narrative when Local AI is already loaded by explicit consent
  useEffect(() => {
    let live = true;
    if (aiState.status !== "ready" || !analysis?.insights.length) {
      queueMicrotask(() => { if (live) setAiNote(undefined); });
      return;
    }
    const facts = [
      ...analysis.kpis.map(k => `${k.title}: ${k.value} (${k.note})`),
      ...analysis.insights,
    ];
    void requestGroundedReportSummary(facts, analysis.insights[0] ?? "").then(res => {
      if (live && res.source === "local-model") {
        setAiNote({ summary: res.summary, modelId: res.modelId });
      }
    });
    return () => { live = false; };
  }, [aiState.status, analysis]);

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

  async function confirmConnection(link: ConnectionProposal) {
    if (busy) return;
    setBusy(`Connecting ${shortDatasetLabel(link.left)} ↔ ${shortDatasetLabel(link.right)}…`);
    setActionError("");
    try {
      await updateProject(current => {
        const base = current.model ?? emptyModel;
        const nextModel = {
          ...base,
          relationships: [
            ...base.relationships,
            {
              id: crypto.randomUUID(),
              fromDatasetId: link.left.id,
              fromColumns: [link.leftColumn],
              toDatasetId: link.right.id,
              toColumns: [link.rightColumn],
              cardinality: link.cardinality,
              direction: "single" as const,
              active: true,
            },
          ],
        };
        const errs = validateModel(nextModel, activeTables);
        if (errs.length) throw new Error(errs.join(" "));
        return { model: nextModel };
      });
      await refreshAll();
      setNotice(`Connected ${shortDatasetLabel(link.left)} ↔ ${shortDatasetLabel(link.right)}. Dashboard recalculated.`);
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy("");
    }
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

  async function downloadExcel() {
    const multi = activeTables.length > 1 && Boolean(data.workbookName);
    if (multi) {
      const totalCells = activeTables.reduce((s, d) => s + d.rowCount * d.columns.length, 0);
      if (totalCells > 200000 || activeTables.some(d => d.rowCount > 1048575 || d.columns.length > 16384)) {
        throw new Error("Workbook exceeds browser Excel export limit. Download CSV instead.");
      }
      const { multiSheetWorkbookExport } = await import("@/lib/exports/xlsx");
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
    const { exportRows } = await import("@/lib/exports/export");
    download(await exportRows(data, "xlsx", new AbortController().signal, () => {}), `${safeName(bookLabel)}-cleaned.xlsx`);
    return "Cleaned Excel file downloaded (values & headers only).";
  }

  async function downloadCsv() {
    const { exportRows } = await import("@/lib/exports/export");
    download(await exportRows(data, "csv", new AbortController().signal, () => {}), `${safeName(bookLabel)}-cleaned.csv`);
    return "Cleaned CSV downloaded.";
  }

  async function downloadOriginalFile() {
    const blob = await original(data);
    download(blob, data.workbookName ?? `${safeName(bookLabel)}-original.${data.format || "xlsx"}`);
    return "Original workbook downloaded.";
  }

  async function downloadChartPng(chart: WorkbookChartCard) {
    const st = chartStyles[chart.title] ?? { kind: chart.mapping.kind, color: "" };
    const [{ createChart }, { buildChartOption }, { paperChart }] = await Promise.all([
      import("@/lib/charts/chart-renderer"),
      import("@/lib/charts/chart-option"),
      import("@/lib/charts/chart-theme"),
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
    analysisState
    && analysisState.dataId === data.id
    && analysisState.tablesSignature === tablesSignature
    && analysisState.relKey === relKey,
  );
  if (!analysis || !matchesActive) {
    return (
      <div className="bn-page">
        <PendingState error={loadError} retry={() => { setLoadError(""); setReloadTick(t => t + 1); }} busy="Computing verified KPIs and charts locally…" />
      </div>
    );
  }

  const fOpts = analysis.filterOptions;
  const hasFilters = Boolean(fOpts?.dateMin || fOpts?.categoryColumn);
  const summaryChart = visibleCharts.find(c => c.mapping.kind === "bar" && c.result.rows.length > 0);
  const leadTrendIdx = visibleCharts.findIndex(c => c.mapping.kind === "line");

  return (
    <div className="bn-page">
      <header className="ss-head">
        <div className="ss-head-title">
          <h1>{bookLabel}</h1>
          <p className="ss-head-meta">
            Scope: {shortDatasetLabel(analysis.primary)} ({analysis.primary.step?.label ?? "Original"} · {analysis.primary.rowCount.toLocaleString()} rows)
            {analysis.reportingPeriod ? ` · ${analysis.reportingPeriod}` : ""}
            {` · ${analysis.tables.length} active ${analysis.tables.length === 1 ? "table" : "tables"} · Computed in your browser`}
          </p>
        </div>

        <div className="ss-head-actions">
          <Link className="ws-tool" href="/cleaned">Cleaned Workbook</Link>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void runAction("Preparing Excel…", downloadExcel)}>
            Download Excel
          </button>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void runAction("Preparing CSV…", downloadCsv)}>
            Download CSV
          </button>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void runAction("Fetching original…", downloadOriginalFile)}>
            Original file
          </button>
          <Link className="ws-primary" href="/report">
            Prepare PDF Report
          </Link>
        </div>
      </header>

      <WorkbookTabs data={data} />

      {pendingLinks.length > 0 && (
        <section className="db-connect-banner" aria-label="Suggested sheet connection">
          <div>
            <strong>Optional sheet connection detected:</strong>{" "}
            <span>{pendingLinks[0].explanation}</span>
          </div>
          <button
            type="button"
            className="ws-tool"
            disabled={Boolean(busy)}
            onClick={() => void confirmConnection(pendingLinks[0])}
          >
            Connect {shortDatasetLabel(pendingLinks[0].left)} ↔ {shortDatasetLabel(pendingLinks[0].right)}
          </button>
        </section>
      )}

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

      {analysis.kpis.length > 0 && (
        <section className="bn-metrics db-kpis-strip" aria-label="Key numbers">
          {analysis.kpis.map(k => (
            <div className="bn-metric db-kpi-cell" key={k.title}>
              <span className="db-kpi-label">{k.title}</span>
              <strong className="db-kpi-val">{k.value}</strong>
              <small>{k.note}</small>
              {k.sourceTable && (
                <em className="db-kpi-source">{k.sourceTable} · {k.sourceVersion ?? "Original"}</em>
              )}
            </div>
          ))}
        </section>
      )}

      {visibleCharts.length > 0 && (
        <div className="bn-plots">
          {visibleCharts.map((chart, idx) => (
            <DashboardChartCard
              key={chart.title}
              chart={chart}
              featured={idx === leadTrendIdx || (leadTrendIdx === -1 && idx === 0 && visibleCharts.length % 2 === 1)}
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

      <div className="db-summary-grid">
        {summaryChart && (
          <section className="bn-panel bn-stack" aria-label="Top breakdown summary table">
            <div className="bn-line">
              <div>
                <h2>Summary table: {summaryChart.title}</h2>
                <p className="bn-soft">
                  Top entries computed directly from {summaryChart.sourceTable ?? shortDatasetLabel(analysis.primary)}
                </p>
              </div>
            </div>
            <div className="bn-preview">
              <ResultTable
                result={{
                  columns: summaryChart.result.columns,
                  rows: summaryChart.result.rows.slice(0, 8),
                }}
                nullLabel="—"
              />
            </div>
          </section>
        )}

        <section className="bn-panel bn-stack" aria-label="Workbook tables and data scope">
          <h2>Workbook tables &amp; sources</h2>
          <div className="bn-preview">
            <ResultTable
              result={{
                columns: ["Table", "Role", "Version", "Rows"],
                rows: analysis.tableClassifications.map(tc => [
                  tc.label,
                  tc.role === "excluded_helper" ? "Excluded helper" : tc.role,
                  tc.version,
                  tc.dataset.rowCount.toLocaleString(),
                ]),
              }}
              nullLabel="—"
            />
          </div>
        </section>
      </div>

      <section className="bn-panel bn-stack" aria-label="Plain-language findings">
        <div className="bn-line">
          <h2>Key findings &amp; notes</h2>
          <span className="ws-badge">
            {aiNote ? `Enhanced by local AI (${aiNote.modelId ?? "WebLLM"})` : "Deterministic calculations"}
          </span>
        </div>

        {aiNote && (
          <p className="db-ai-summary">
            <strong>Local AI overview:</strong> {aiNote.summary}
          </p>
        )}

        {analysis.insights.length > 0 && (
          <ul className="bn-bullets">
            {analysis.insights.map(line => <li key={line}>{line}</li>)}
          </ul>
        )}
        {analysis.limitations.length > 0 && (
          <>
            <h3>Data scope &amp; quality limitations</h3>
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

        <LocalIntelligenceControl compact />
      </section>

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
