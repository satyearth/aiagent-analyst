"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dataset } from "@/lib/storage/catalog";
import { editDataset } from "@/lib/storage/catalog";
import { download } from "@/lib/exports/download";
import { downloadCleanedWorkbook, downloadOriginalWorkbook } from "@/lib/exports/workbook-download";
import { emptyModel, validateModel } from "@/lib/analytics/modeling";
import {
  activeProjectTables,
  orderDashboardCharts,
  overviewChartLimit,
  computeWorkbookAnalysis,
  verifiedWorkbookFacts,
  proposeWorkbookImprovements,
  type ConnectionProposal,
  type DashboardFilters,
  type WorkbookChartCard,
} from "@/lib/analytics/workbook-analytics";
import { PendingState } from "@/components/ui/page-header";
import { shortDatasetLabel } from "@/components/ui/workbook-tabs";
import { errorText } from "@/hooks/use-async-resource";
import { Chart, ResultTable } from "@/components/ui/chart";
import { useDatasets } from "@/providers/dataset-provider";
import { Glyph } from "@/components/ui/glyph";
import { requestGroundedReportSummary, useLocalAiState } from "@/lib/intelligence/local-ai";
import { DashboardChartCard, safeName } from "./chart-card";

export function DashboardView({ data }: { data: Dataset }) {
  const { datasets, project, updateProject, refreshAll } = useDatasets();
  const aiState = useLocalAiState();

  const savedConfig = activeProjectTables(data,datasets)[0]?.beginnerDashboard ?? data.beginnerDashboard;
  const [section, setSection] = useState("Overview");
  const [search, setSearch] = useState("");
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
    filters: DashboardFilters;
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
    () => JSON.stringify(project?.model?.relationships ?? []),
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
        setAnalysisState({ result: res, dataId: data.id, tablesSignature, relKey, filters });
      },
      err => {
        if (live) setLoadError(errorText(err));
      },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.id, tablesSignature, relKey, filters, reloadTick]);

  // Surface safe optional multi-sheet connections when relevant and unconfirmed
  useEffect(() => {
    let live = true;
    if (activeTables.length < 2) {
      queueMicrotask(() => { if (live) setPendingLinks([]); });
      return;
    }
    void proposeWorkbookImprovements(activeTables, project?.model?.relationships ?? [], true)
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
    queueMicrotask(()=>{ if (live) setAiNote(undefined); });
    const facts = verifiedWorkbookFacts(analysis);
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
    const targetId = activeTables[0]?.id ?? data.id;
    try {
      await editDataset(targetId, () => ({ beginnerDashboard: next }));
      await refreshAll();
      return true;
    } catch {
      setActionError("Dashboard settings could not be saved. Check browser storage before opening the report.");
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

  async function hideChart(title: string) {
    const nextHidden = [...new Set([...hiddenCharts, title])];
    if(await persistDashboard({ filters, hiddenCharts: nextHidden, chartOrder, chartStyles }))setHiddenCharts(nextHidden);
  }

  function restoreHidden() {
    setHiddenCharts([]);
    void persistDashboard({ filters, hiddenCharts: [], chartOrder, chartStyles });
  }

  function resetDashboard() {
    setSection("Overview");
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
              fromColumns: link.leftColumns,
              toDatasetId: link.right.id,
              toColumns: link.rightColumns,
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

  const orderedCharts = orderDashboardCharts(analysis?.charts ?? [], chartOrder);

  const availableCharts = orderedCharts.filter(c => !hiddenCharts.includes(c.title));
  const sections = new Map<string,WorkbookChartCard[]>();
  if (availableCharts.length > 3 || availableCharts.some(c=>c.section)) {
    sections.set("Overview",availableCharts.slice(0, overviewChartLimit));
    for (const chart of availableCharts) {
      const group = chart.section ?? (/stock|inventory/i.test(chart.title) ? "Inventory"
        : /expense|profit|cost/i.test(chart.title) ? "Finance"
        : /customer|payment/i.test(chart.title) ? "Customers"
        : /product|category/i.test(chart.title) ? "Products"
        : chart.mapping.kind === "line" ? "Trends" : /distribution/i.test(chart.title) ? "Distributions"
        : /region|state|city|country/i.test(chart.title) ? "Locations" : analysis?.isBusinessModel ? "Sales" : "Breakdowns");
      sections.set(group,[...(sections.get(group) ?? []),chart]);
    }
    sections.set("All charts",availableCharts);
  }
  const activeSection = sections.has(section) ? section : "Overview";
  const visibleCharts = sections.get(activeSection) ?? availableCharts;

  function moveChart(title: string, dir: -1 | 1) {
    const titles = visibleCharts.map(c => c.title);
    const idx = titles.indexOf(title);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= titles.length) return;
    const swapped = [...titles];
    [swapped[idx], swapped[target]] = [swapped[target], swapped[idx]];
    let next = 0;
    const fullOrder = orderedCharts.map(c=>titles.includes(c.title) ? swapped[next++] : c.title);
    setChartOrder(fullOrder);
    void persistDashboard({ filters, hiddenCharts, chartOrder: fullOrder, chartStyles });
  }

  const bookLabel = (data.workbookName ?? shortDatasetLabel(data)).replace(/\.[^.]+$/, "");
  const isCustomized =
    Boolean(filters.tableId || filters.dateFrom || filters.dateTo || filters.categoryValue || filters.combine !== undefined || filters.dimension || filters.values?.length)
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
    return "Downloaded " + await downloadCleanedWorkbook(data,datasets) + ". Regenerated values only. Use Original file for formulas and formatting.";
  }

  async function downloadCsv() {
    const { exportRows } = await import("@/lib/exports/export");
    download(await exportRows(data, "csv", new AbortController().signal, () => {}), `${safeName(bookLabel)}-${data.parentId?'cleaned':'unchanged'}.csv`);
    return "Selected sheet downloaded as CSV.";
  }

  async function downloadOriginalFile() {
    await downloadOriginalWorkbook(data,datasets);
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
        title: { text: chart.title, left: 16, top: 12, width: 916, overflow: "truncate", textStyle: { color: paperChart.text, fontSize: 17 } },
        legend: opt.legend && !Array.isArray(opt.legend) && opt.legend.top === 0
          ? { ...opt.legend, top: 48 } : opt.legend,
        grid: { ...opt.grid, top: opt.legend ? 84 : 56 },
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
    && analysisState.relKey === relKey && analysisState.filters === filters,
  );
  const refreshing = !matchesActive && analysisState?.dataId === data.id
    && analysisState.tablesSignature === tablesSignature && analysisState.relKey === relKey && !loadError;
  if (!analysis || (!matchesActive && !refreshing)) {
    return (
      <div className="bn-page">
        <PendingState error={loadError} retry={() => { setLoadError(""); setReloadTick(t => t + 1); }} busy="Calculating totals and charts in this browser…" />
      </div>
    );
  }

  const fOpts = analysis.filterOptions;
  const hasFilters = Boolean(fOpts?.dateMin || fOpts?.categoryColumn || analysis.tables.length>1);
  const summaryChart = visibleCharts.find(c => c.mapping.kind === "bar" && c.result.rows.length > 0);
  const priority = ["Income","Expenses","Net cash flow","Budget remaining","Expense budget","Net sales","Recorded sales","Gross profit","Operating result","Orders","Units sold","Employees","Active employees","Present share","Total payroll","Hours worked","Students","Mean score","Mean score (%)","Subject pass rate","Graded results"];
  const metrics=[...analysis.kpis].sort((a,b)=>(priority.includes(a.title)?0:1)-(priority.includes(b.title)?0:1));
  const selectedGroups = filters.values?.length ? filters.values : filters.categoryValue ? [filters.categoryValue] : [];
  const activeCount = selectedGroups.length + Number(!!filters.dateFrom) + Number(!!filters.dateTo);
  const choices = fOpts?.categoryValues.filter(value => value.toLowerCase().includes(search.toLowerCase())) ?? [];

  return (
    <div className="bn-page dashboard-page">
      <header className="ss-head">
        <div className="ss-head-title">
          <h1>{filters.tableId ? shortDatasetLabel(analysis.primary) : analysis.title ?? bookLabel}</h1>
          <p className="ss-head-meta">
            {analysis.title ? bookLabel : shortDatasetLabel(analysis.primary)}
            {analysis.reportingPeriod ? ` · ${analysis.reportingPeriod.replace(/(\d{4})-(\d\d)-(\d\d)/g, "$1‑$2‑$3")}` : ""}
            {` · ${analysis.tables.length} active ${analysis.tables.length === 1 ? "table" : "tables"}`}
          </p>
        </div>

        <div className="ss-head-actions" inert={!!refreshing}>
          <Link className="ws-tool" href="/cleaned"><span className="db-book-long">{activeTables.some(t=>t.parentId) ? "Cleaned Workbook" : "Unchanged workbook"}</span><span className="db-book-short">Workbook</span></Link>
          <details className="db-actions">
            <summary className="ws-tool" aria-label="Downloads"><span className="db-book-long">Downloads</span><span className="db-book-short">Save</span></summary>
            <div>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void runAction("Preparing Excel…", downloadExcel)}>
            Download Excel
          </button>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void runAction("Preparing CSV…", downloadCsv)}>
            Download CSV
          </button>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void runAction("Fetching original…", downloadOriginalFile)}>
            Original file
          </button>
            </div>
          </details>
          <Link className="ws-primary" href="/report">
            Prepare PDF Report
          </Link>
        </div>
      </header>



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
        <section className="ss-toolbar" aria-label="Dashboard filters" aria-busy={!!refreshing}>
          {fOpts?.combineLabel && <label className="bn-check">
            <input type="checkbox" checked={!!fOpts.combined} onChange={e=>updateFilters({tableId:filters.tableId,combine:e.target.checked})} />
            Combine non-overlapping sales periods · {fOpts.combineLabel}
          </label>}
          <div className="ss-toolbar-group">
            {analysis.tables.length>1 && <label>Analysis{" "}
              <select aria-label="Analysis scope" value={filters.tableId ?? ""} onChange={e=>{setSection("Overview");updateFilters({tableId:e.target.value || undefined});}}>
                <option value="">Workbook overview</option>
                {analysis.tables.map(t=><option key={t.id} value={t.id}>{shortDatasetLabel(t)} only</option>)}
              </select>
            </label>}
            {fOpts?.dateMin && (
              <>
                <label>
                  From{" "}
                  <input
                    type="date"
                    min={fOpts.dateMin}
                    max={filters.dateTo || fOpts.dateMax}
                    value={filters.dateFrom ?? ""}
                    onChange={e => updateFilters({ ...filters, dateFrom: e.target.value || undefined })}
                  />
                </label>
                <label>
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
            {(fOpts?.dimensions?.length ?? 0) > 1 && <label>Group by{" "}
              <select value={fOpts?.categoryColumn} onChange={e=>{setSearch("");updateFilters({...filters,dimension:e.target.value,values:undefined,categoryValue:undefined});}}>
                {fOpts?.dimensions?.map(name=><option key={name}>{name}</option>)}
              </select>
            </label>}
            {fOpts?.categoryColumn && (
              <label>
                {fOpts.categoryColumn}{" "}
                <select
                  aria-label={fOpts.categoryColumn}
                  value={filters.values?.length ? "" : filters.categoryValue ?? ""}
                  onChange={e => updateFilters({ ...filters, values:undefined, categoryValue: e.target.value || undefined })}
                >
                  {filters.values?.length ? <option value="" disabled>{filters.values.length} selected</option> : <option value="">All</option>}
                  {fOpts.categoryValues.map(val => (
                    <option key={val} value={val}>{val}</option>
                  ))}
                </select>
              </label>
            )}
            {fOpts?.dimensions?.length && fOpts.categoryValues.length > 1 ? (
              <details className="db-filter-menu">
                <summary className="ws-tool">{filters.values?.length ? filters.values.length+" selected" : "Select multiple"}</summary>
                <div>
                  <input aria-label="Search groups" type="search" placeholder="Search groups" value={search} onChange={e=>setSearch(e.target.value)}/>
                  {!choices.length && <p role="status">No matching groups. Try another search.</p>}
                  {choices.map(v=>{
                    const values = filters.values ?? (filters.categoryValue?[filters.categoryValue]:[]);
                    return <label key={v}><input type="checkbox" checked={values.includes(v)} onChange={e=>updateFilters({...filters,categoryValue:undefined,values:e.target.checked?[...values,v]:values.filter(x=>x!==v)})}/>{v}</label>;
                  })}
                </div>
              </details>
            ):null}
            {activeCount > 0 ? <button type="button" className="ws-tool ws-ghost" onClick={()=>{setSearch("");updateFilters({tableId:filters.tableId, combine:filters.combine, dimension:filters.dimension});}}>Reset filters</button> : null}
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

      {activeCount > 0 && <p className="db-applied" role="status">
        {selectedGroups.length > 0 && <span>{fOpts?.categoryColumn} · {selectedGroups.join(", ")}</span>}
        {filters.dateFrom && <span>From {filters.dateFrom}</span>}
        {filters.dateTo && <span>To {filters.dateTo}</span>}
      </p>}
      {refreshing ? <PendingState retry={() => setReloadTick(t => t+1)} busy="Updating totals and charts…" /> : <>
      {analysis.tableClassifications.filter(t => t.role === "duplicate").map(t =>
        <p className="bn-soft" key={t.dataset.id}>{t.label} is excluded from totals. {t.reason}</p>
      )}
      {analysis.scopeNote && <p className="bn-soft">{analysis.scopeNote}</p>}
      {analysis.kpis.length > 0 && (
        <section className="bn-metrics db-kpis-strip" aria-label="Key numbers">
          {metrics.slice(0,5).map(k => (
            <div className="bn-metric db-kpi-cell" key={k.title}>
              <span className="db-kpi-label">{k.title}</span>
              <strong className="db-kpi-val">{k.value}</strong>
              <small>{k.note}</small>
            </div>
          ))}
        </section>
      )}

      {metrics.length>5 && <details className="db-secondary">
        <summary>More metrics ({metrics.length-5})</summary>
        {metrics.slice(5).map(k=><div key={k.title} className="db-kpi-cell"><span>{k.title}</span><strong>{k.value}</strong><small>{k.note}</small></div>)}
      </details>}
      {analysis.insights[0] && <p className="db-lead">{analysis.insights[0]}</p>}
      {sections.size > 0 && <nav aria-label="Analysis sections" className="db-sections">
        {[...sections.keys()].map(s=><button type="button" key={s} aria-pressed={s===activeSection} onClick={()=>setSection(s)}>{s}</button>)}
      </nav>}
      {visibleCharts.length > 0 && (
        <div className="bn-plots">
          {visibleCharts.map((chart, idx) => (
            <DashboardChartCard
              key={chart.title}
              chart={chart.finding===analysis.insights[0]?{...chart,finding:undefined}:chart}
              onPick={(fOpts?.dimensions?.includes(chart.mapping.dimension) || fOpts?.categoryColumn===chart.mapping.dimension) ? value => updateFilters({...filters,dimension:chart.mapping.dimension,categoryValue:value,values:undefined}) : undefined}
              featured={visibleCharts.length === 1}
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

      {analysis.supporting?.rows.length ? <details className="bn-panel">
        <summary>View supporting records · first {analysis.supporting.rows.length}</summary>
        <div className="bn-preview"><ResultTable result={analysis.supporting} nullLabel="" /></div>
      </details> : null}
      <div className="db-summary-grid">
        {summaryChart && (
          <section className="bn-panel bn-stack" aria-label="Top breakdown summary table">
            <div className="bn-line">
              <div>
                <h2>{summaryChart.title}</h2>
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
          <h2>Data details &amp; sources</h2>
          <p className="bn-soft">Row counts show the source tables before dashboard filters.</p>
          <div className="bn-preview">
            <ResultTable
              result={{
                columns: ["Table", "Role", "Version", "Rows"],
                rows: analysis.tableClassifications.map(tc => [
                  tc.label,
                  tc.role === "excluded_helper" ? "Excluded helper" : tc.role === "duplicate" ? "Duplicate · excluded" : tc.role,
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
            {aiNote ? `Enhanced by local AI (${aiNote.modelId ?? "WebLLM"})` : "Verified locally"}
          </span>
        </div>

        {aiNote && (
          <p className="db-ai-summary">
            <strong>Local AI overview:</strong> {aiNote.summary}
          </p>
        )}

        {analysis.insights.length > 1 && (
          <ul className="bn-bullets">
            {analysis.insights.slice(1).filter(line => !visibleCharts.some(c => c.finding && line.endsWith(c.finding))).map(line => <li key={line}>{line}</li>)}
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
        {(analysis.definitions.length > 0 || metrics.some(k=>k.sourceTable)) && (
          <details>
            <summary>How these numbers are calculated</summary>
            <dl className="bn-defs">
              {metrics.filter(k=>k.sourceTable).map(k=>(
                <div key={"source-"+k.title}><dt>{k.title}</dt><dd>{k.sourceTable} · {k.sourceVersion ?? "Original"} · {k.calculation ?? k.note}</dd></div>
              ))}
              {analysis.definitions.map(d => (
                <div key={d.term}><dt>{d.term}</dt><dd>{d.meaning}</dd></div>
              ))}
            </dl>
          </details>
        )}


      </section>

      </>}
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
