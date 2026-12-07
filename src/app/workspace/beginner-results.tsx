"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { rowPage, checkQuality } from "@/lib/data/beginner-analysis";
import { analyzeBeginner } from "@/lib/data/beginner-analysis";
import { beginnerDomains, words } from "@/lib/data/beginner-semantics";
import { editDataset, updateBoards, type Dataset } from "@/lib/data/catalog";
import { newWidget } from "@/lib/data/boards";
import type { Board } from "@/lib/data/board-types";
import type { Filter } from "@/lib/data/analytics";
import { chartPalette } from "@/lib/data/chart-theme";
import { download } from "@/lib/data/download";
import { page } from "@/lib/data/engine";
import {
  buildWorkbookBoard,
  buildWorkbookReport,
  computeWorkbookAnalysis,
  type WorkbookChartCard,
} from "@/lib/data/workbook-analytics";
import { beginnerUrl } from "./beginner-pages";
import { BeginnerHeader, BeginnerLink, BeginnerPending, errorText, shortDatasetLabel, useBeginnerResource } from "./beginner-ui";
import { Chart, ResultTable } from "./chart";
import { useDatasets } from "./datasets";
import type { Report } from "@/lib/data/report-schema";

export type ResultsTab = "overview" | "data" | "dashboard" | "report";

function useAction() {
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function run(label: string, action: () => Promise<string | void>) {
    if (busy) return;
    setBusy(label);
    setNotice("");
    setError("");
    try {
      const message = await action();
      if (message) setNotice(message);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(""); }
  }

  const feedback = <>
    {busy && <p role="status" className="bn-message">{busy}</p>}
    {notice && <p role="status" className="bn-message">{notice}</p>}
    {error && <p role="alert" className="bn-message">{error}</p>}
  </>;
  return { busy: Boolean(busy), run, feedback };
}

function safeName(name: string) {
  return name.replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").slice(0, 120) || "Cleanlytics";
}

function formatCellValue(value: string | null, type: string, colName: string, rawMode: boolean) {
  if (value === null || value === "") return null;
  if (rawMode) return value;
  const isoMidnight = value.match(/^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.\d+)?Z?$/);
  if (isoMidnight) return isoMidnight[1];
  if (/\b(id|code|zip|postal|year|phone|no|number)\b/i.test(colName)) return value;
  if (/INT|DOUBLE|FLOAT|DECIMAL|REAL/i.test(type) && /^-?\d+(?:\.\d+)?$/.test(value)) {
    const n = Number(value);
    if (Number.isFinite(n)) return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
  }
  return value;
}

function ChartCard({ data, chart, customizable, hidden, onToggleHide, onStyleChange }: {
  data: Dataset;
  chart: WorkbookChartCard;
  customizable?: boolean;
  hidden?: boolean;
  onToggleHide?: () => void;
  onStyleChange?: (nextKind: string, nextColor: string) => void;
}) {
  const { refreshAll } = useDatasets();
  const [kind, setKind] = useState(chart.mapping.kind);
  const [color, setColor] = useState("");
  const action = useAction();

  if (hidden) {
    return <section className="bn-panel bn-line">
      <p className="bn-soft">{chart.title} hidden.</p>
      {onToggleHide && <button type="button" className="ws-tool" onClick={onToggleHide}>Show visual</button>}
    </section>;
  }

  const showsShare = chart.mapping.kind === "bar" && chart.result.rows.length <= 10
    && chart.result.rows.every(row => row[1] != null && Number(row[1]) >= 0)
    && chart.result.rows.some(row => Number(row[1]) > 0);
  const available = chart.mapping.kind === "line" ? [["line", "Line"], ["area", "Area"]]
    : chart.mapping.kind === "bar" ? [["bar", "Columns"], ...(showsShare ? [["donut", "Contribution"]] : [])]
      : [["histogram", "Distribution"]];

  return (
    <section className="bn-panel bn-stack">
      <div className="bn-line">
        <div><h2>{chart.title}</h2><p className="bn-soft">{chart.note}</p></div>
        {customizable && onToggleHide && (
          <button type="button" className="ws-tool" aria-label={`Hide ${chart.title}`} onClick={onToggleHide}>Hide</button>
        )}
      </div>
      <Chart result={chart.result} kind={kind} color={color || undefined} integerTicks={chart.mapping.aggregation === "count"} smoothLines={false} />
      {chart.finding && <p>{chart.finding}</p>}
      <details>
        <summary>Customize & view values</summary>
        <div className="bn-stack" style={{ marginTop: "var(--space-2)" }}>
          <div className="bn-actions">
            {available.length > 1 && (
              <label>Style <select value={kind} onChange={e => { setKind(e.target.value); onStyleChange?.(e.target.value, color); }}>
                {available.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select></label>
            )}
            <label>Color <select value={color} onChange={e => { setColor(e.target.value); onStyleChange?.(kind, e.target.value); }}>
              <option value="">Theme default</option>
              {["Blue", "Orange", "Teal", "Purple", "Gold", "Green"].map((name, idx) => <option key={name} value={chartPalette[idx]}>{name}</option>)}
            </select></label>
            <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Adding chart…", async () => {
              await updateBoards(data.id, previous => {
                const active = previous.items.find(board => board.id === previous.active);
                const board = active ?? { id: crypto.randomUUID(), name: "My dashboard", filters: [], widgets: [] };
                const initial = newWidget(data, Math.max(0, ...board.widgets.map(w => w.y + w.h)));
                const widget = { ...initial, title: chart.title.slice(0, 240), mapping: { ...chart.mapping, kind }, color: color || chartPalette[0] };
                const next = { ...board, widgets: [...board.widgets, widget] };
                return { ...previous, active: board.id, items: active ? previous.items.map(i => i.id === board.id ? next : i) : [...previous.items, next] };
              });
              await refreshAll();
              return "Chart added to dashboard.";
            })}>Add to dashboard</button>
            <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Downloading image…", async () => {
              const [{ createChart }, { buildChartOption }, { paperChart }] = await Promise.all([
                import("@/lib/data/chart-renderer"), import("@/lib/data/chart-option"), import("@/lib/data/chart-theme"),
              ]);
              const element = document.createElement("div");
              const instance = await createChart(element, "canvas", 960, 520);
              try {
                const options = buildChartOption(chart.result, kind, paperChart, color || undefined, false, false, chart.mapping.aggregation === "count", false);
                instance.setOption({
                  ...options,
                  animation: false,
                  backgroundColor: paperChart.surface,
                  title: { text: chart.title, left: 16, top: 12, textStyle: { color: paperChart.text, fontSize: 17 } },
                  grid: { ...options.grid, top: 54 },
                });
                const canvas = instance.renderToCanvas({ pixelRatio: 2, backgroundColor: paperChart.surface });
                const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
                  val => val ? resolve(val) : reject(new Error("Could not encode image.")), "image/png"));
                download(blob, `${safeName(chart.title)}.png`);
                return "Chart downloaded.";
              } finally { instance.dispose(); }
            })}>Download image</button>
          </div>
          <div className="bn-preview"><ResultTable result={chart.result} nullLabel="—" /></div>
        </div>
      </details>
      {action.feedback}
    </section>
  );
}

async function fetchSampleRows(data: Dataset) {
  const result = await page(data, { ...rowPage, limit: 20 });
  return { columns: data.columns.map(c => c.name), types: data.columns.map(c => c.type), rows: result.rows };
}

function CleanedDataTab({ data }: { data: Dataset }) {
  const { datasets, select } = useDatasets();
  const sample = useBeginnerResource(data, fetchSampleRows);
  const [rawValues, setRawValues] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const rootId = data.rootOriginalId ?? data.id;
  const latestCleaned = datasets
    .filter(d => d.parentId && (d.rootOriginalId === rootId || d.parentId === data.id))
    .sort((a, b) => (b.step?.at ?? 0) - (a.step?.at ?? 0))[0];

  async function downloadSource() {
    setBusy(true);
    setFailure("");
    try {
      const { original } = await import("@/lib/data/catalog");
      download(await original(data), data.workbookName ?? (data.sheet ? data.name.split(" · ")[0] : data.name));
    } catch (err) { setFailure(errorText(err)); }
    finally { setBusy(false); }
  }

  return (
    <section className="bn-panel bn-stack" aria-label="Cleaned data">
      <div className="bn-line">
        <div>
          <h2>{shortDatasetLabel(data)}{data.parentId ? " · Cleaned" : " · Original"}</h2>
          <p className="bn-soft">
            {data.rowCount.toLocaleString()} records · {data.columns.length} columns
            {data.workbookSummaryNote ? ` · ${data.workbookSummaryNote}` : ""}
          </p>
        </div>
        <div className="bn-actions">
          {data.parentId && (
            <button className="ws-tool" onClick={() => void select(data.parentId!)}>View original table</button>
          )}
          {!data.parentId && latestCleaned && (
            <button className="ws-tool" onClick={() => void select(latestCleaned.id)}>View cleaned version</button>
          )}
          <label className="bn-check" style={{ paddingInline: "var(--space-1)" }}>
            <input type="checkbox" checked={rawValues} onChange={e => setRawValues(e.target.checked)} />
            <span>Show raw values</span>
          </label>
          <button className="ws-tool" disabled={busy} onClick={() => void downloadSource()}>
            {busy ? "Preparing…" : data.parentId ? "Download saved data" : "Download original file"}
          </button>
          <Link className="ws-tool" href="/workspace/data-preview">Full grid</Link>
        </div>
      </div>
      {failure && <p role="alert" className="bn-message">{failure}</p>}
      {sample.data ? (
        <div className="bn-preview bn-sheet-grid">
          <table>
            <thead>
              <tr>{sample.data.columns.map(col => <th key={col}>{col}</th>)}</tr>
            </thead>
            <tbody>
              {sample.data.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => {
                    const colName = sample.data!.columns[cIdx] ?? "";
                    const formatted = formatCellValue(cell, sample.data!.types[cIdx] ?? "VARCHAR", colName, rawValues);
                    return formatted === null
                      ? <td key={cIdx} className="bn-null-cell" title="Blank value">—</td>
                      : <td key={cIdx}>{formatted}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <BeginnerPending error={sample.error} retry={sample.retry} busy="Loading table records…" />}
    </section>
  );
}

function workbookSelection(data: Dataset, datasets: Dataset[]) {
  const root = datasets.find(item => item.id === data.rootOriginalId) ?? data;
  if (!root.workbookName || !root.fingerprint || !root.sheet || (data.dependsOn && data.dependsOn.length > 1)) return [];
  const seen = new Set<string>();
  return datasets
    .filter(item => !item.parentId && item.sheet && item.workbookName === root.workbookName && item.fingerprint === root.fingerprint)
    .filter(item => {
      const key = `${item.sheet ?? ""}::${item.workbookRange ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((left, right) => (left.workbookSheetIndex ?? Infinity) - (right.workbookSheetIndex ?? Infinity) || left.name.localeCompare(right.name))
    .map(item => {
      const versions = datasets
        .filter(d => d.id === item.id || d.rootOriginalId === item.id || d.parentId === item.id)
        .sort((a, b) => (b.step?.at ?? 0) - (a.step?.at ?? 0));
      return { label: item.workbookTableName ?? item.sheet!, data: versions[0] ?? item };
    });
}

export function BeginnerResultsWorkspace({ data, initialTab = "overview" }: { data: Dataset; initialTab?: ResultsTab }) {
  const router = useRouter();
  const { datasets, project, refreshAll } = useDatasets();
  const [tab, setTab] = useState<ResultsTab>(initialTab);
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [hiddenPlots, setHiddenPlots] = useState<Record<string, boolean>>({});
  const [plotStyles, setPlotStyles] = useState<Record<string, { kind: string; color: string }>>({});
  const [activeReport, setActiveReport] = useState<string>();
  const action = useAction();

  const relKey = useMemo(
    () => (project?.model?.relationships ?? []).map(r => `${r.id}:${r.active}`).join(","),
    [project?.model?.relationships],
  );
  const loadAnalysis = useCallback(
    (target: Dataset) => computeWorkbookAnalysis(
      target,
      datasets,
      project?.model?.relationships ?? [],
      beginnerDomains.includes(target.beginnerDomain ?? "") ? target.beginnerDomain : undefined,
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datasets.length, relKey],
  );
  const resource = useBeginnerResource(data, loadAnalysis);
  const analysis = resource.data;

  const bookLabel = data.workbookName?.replace(/\.[^.]+$/, "") ?? shortDatasetLabel(data);
  const boards = (analysis?.primary ?? data).boards?.items ?? data.boards?.items ?? [];
  const reports = (analysis?.primary ?? data).reports ?? data.reports ?? [];
  const selectedReport = reports.find(r => r.id === activeReport);
  const workbookSheets = workbookSelection(data, datasets);
  const multiSheetExcel = workbookSheets.length > 1;
  const dateField = analysis?.singleTable.semantic.fields.find(f => f.role === "Date and time")?.name;
  const invalidPeriod = Boolean(from && until && from > until);

  async function handleSaveDashboard() {
    if (!analysis) return;
    const targetDs = analysis.primary;
    const base = buildWorkbookBoard(targetDs, analysis);
    const widgets = base.widgets
      .filter(w => !hiddenPlots[w.title])
      .map(w => {
        const s = plotStyles[w.title];
        return s ? { ...w, mapping: { ...w.mapping, kind: s.kind }, ...(s.color ? { color: s.color } : {}) } : w;
      });
    const filters: Filter[] = [];
    if (dateField && from) filters.push({ field: dateField, mode: "from", value: from });
    if (dateField && until) filters.push({ field: dateField, mode: "until", value: until });
    const next: Board = { ...base, widgets, filters };
    await updateBoards(targetDs.id, prev => ({ ...prev, items: [...prev.items, next], active: next.id }));
    await refreshAll();
    return "Dashboard saved.";
  }

  async function handleDashboardPdf(board: Board) {
    const targetDs = analysis?.primary ?? data;
    const [{ executeWidgetQuery }, { exportDashboardPdf }, { getBoardPages, activeBoardPage }] = await Promise.all([
      import("@/lib/data/dashboard-engine"), import("@/lib/data/dashboard-export"), import("@/lib/data/boards"),
    ]);
    const entries = [];
    for (const pg of getBoardPages(board).filter(i => !i.hidden)) {
      for (const w of pg.widgets.filter(i => !i.hidden)) {
        const preChart = analysis?.charts.find(c => c.title === w.title);
        const preKpi = analysis?.kpis.find(k => k.title === w.title);
        if (preChart || preKpi) {
          const result = preChart
            ? preChart.result
            : { columns: [preKpi!.title], rows: [[preKpi!.value]] };
          entries.push([w.id, {
            result,
            notes: preChart?.finding ? [preChart.finding] : [],
            metrics: { queryMs: 0, rowCount: result.rows.length, sampled: false, truncated: false, cached: true, fetchedAt: Date.now() },
          }] as const);
        } else {
          try {
            entries.push([w.id, await executeWidgetQuery({
              data: targetDs, datasets, project, widget: w, filters: pg.filters, nestedFilters: pg.nestedFilters, savedQueries: targetDs.queries?.saved ?? [],
            })] as const);
          } catch {
            // Skip widget if its custom single-table binding cannot be re-evaluated standalone
          }
        }
      }
    }
    await exportDashboardPdf(board, targetDs, "all", activeBoardPage(board).id, Object.fromEntries(entries), null);
    return "Dashboard PDF downloaded.";
  }

  async function handleReportPdf(report: Report) {
    const targetDs = analysis?.primary ?? data;
    const { exportReportPdf } = await import("@/lib/data/pdf");
    download(await exportReportPdf(targetDs, report), `${safeName(report.title)}.pdf`);
    return "PDF report downloaded.";
  }

  async function downloadCleanedExcel() {
    if (multiSheetExcel) {
      if (workbookSheets.reduce((s, sh) => s + sh.data.rowCount * sh.data.columns.length, 0) > 200000
        || workbookSheets.some(sh => sh.data.rowCount > 1048575 || sh.data.columns.length > 16384)) {
        throw new Error("Combined workbook exceeds Excel browser export limit. Download CSV per table instead.");
      }
      const [{ multiSheetWorkbookExport }] = await Promise.all([import("@/lib/data/xlsx")]);
      const sheets = [];
      for (const sheet of workbookSheets) {
        const res = await page(sheet.data, { search: "", filters: [], sorting: [], offset: 0, limit: sheet.data.rowCount });
        sheets.push({
          name: sheet.label,
          columns: sheet.data.columns.map(c => c.name),
          types: sheet.data.columns.map(c => c.type),
          rows: res.rows,
          freezeHeader: true,
          autoFilter: true,
        });
      }
      download(multiSheetWorkbookExport(sheets), `${safeName(bookLabel)}-cleaned.xlsx`);
      return "Cleaned Excel workbook downloaded.";
    }
    const { exportRows } = await import("@/lib/data/export");
    download(await exportRows(data, "xlsx", new AbortController().signal, () => {}), `${safeName(bookLabel)}-cleaned.xlsx`);
    return "Excel file downloaded.";
  }

  return (
    <div className="bn-page">
      <BeginnerHeader
        title="Your Results"
        stage="results"
        data={data}
        description={analysis?.reportingPeriod ? `${bookLabel} · ${analysis.reportingPeriod}` : `${bookLabel} · Computed locally`}
      >
        <BeginnerLink to="upload" primary>New Analysis</BeginnerLink>
        <BeginnerLink to="questions">Ask Questions</BeginnerLink>
        <Link className="ws-tool" href="/workspace/analytics">Advanced mode</Link>
      </BeginnerHeader>

      <nav className="bn-result-tabs" role="tablist" aria-label="Results sections">
        {([
          ["overview", "Overview"],
          ["data", "Cleaned Data"],
          ["dashboard", "Dashboard"],
          ["report", "Report"],
        ] as [ResultsTab, string][]).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "bn-result-tab bn-result-tab-active" : "bn-result-tab"}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {action.feedback}

      {!analysis && tab !== "data" && (
        <BeginnerPending error={resource.error} retry={resource.retry} busy="Calculating results and charts…" />
      )}

      {tab === "overview" && analysis && (
        <div className="bn-stack" role="tabpanel">
          <div className="bn-line">
            <h2>Insights</h2>
            <Link className="ws-tool" href={beginnerUrl("fix")}>Review data quality</Link>
          </div>

          <div className="bn-metrics">
            {analysis.kpis.map(kpi => (
              <div className="bn-metric" key={kpi.title}>
                <span>{kpi.title}</span>
                <strong title={kpi.value}>{kpi.value}</strong>
                <small>{kpi.note}</small>
              </div>
            ))}
          </div>

          {analysis.insights.length > 0 && (
            <section className="bn-panel bn-stack">
              <h3>Key findings</h3>
              <ul className="bn-notes">{analysis.insights.map(line => <li key={line}>{line}</li>)}</ul>
            </section>
          )}

          {analysis.charts.length > 0 ? (
            <div className="bn-plots">
              {analysis.charts.map(chart => (
                <ChartCard key={chart.title} data={analysis.primary} chart={chart} />
              ))}
            </div>
          ) : (
            <p className="bn-message">No automatic chart matched cleanly. Inspect rows in Cleaned Data or open Advanced Analytics.</p>
          )}

          {(analysis.limitations.length > 0 || analysis.definitions.length > 0) && (
            <details className="bn-panel">
              <summary>How figures were calculated & limitations</summary>
              <div className="bn-stack" style={{ marginTop: "var(--space-2)" }}>
                {analysis.limitations.length > 0 && (
                  <ul className="bn-notes">{analysis.limitations.map(l => <li key={l}>{l}</li>)}</ul>
                )}
                {analysis.definitions.length > 0 && (
                  <ul className="bn-notes">
                    {analysis.definitions.map(d => <li key={d.term}><strong>{d.term}:</strong> {d.meaning}</li>)}
                  </ul>
                )}
                <p className="bn-soft">Detected subject area: {analysis.singleTable.semantic.domain} ({analysis.singleTable.semantic.confidence}).</p>
                <div className="bn-preview">
                  <ResultTable nullLabel="—" result={{
                    columns: ["Field", "Likely role", "Basis"],
                    rows: analysis.singleTable.semantic.fields.map(f => [f.name, f.role, `${f.confidence} · ${f.evidence}`]),
                  }} />
                </div>
              </div>
            </details>
          )}
        </div>
      )}

      {tab === "data" && <CleanedDataTab data={data} />}

      {tab === "dashboard" && analysis && (
        <div className="bn-stack" role="tabpanel">
          <section className="bn-panel bn-line">
            <div>
              <h2>Executive Dashboard</h2>
              <p className="bn-soft">Save this dashboard to your project or customize visual styles below.</p>
            </div>
            <div className="bn-actions">
              <button className="ws-primary" disabled={action.busy || invalidPeriod} onClick={() => void action.run("Saving dashboard…", handleSaveDashboard)}>Create dashboard</button>
              <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Preparing PDF…", () => handleDashboardPdf(boards[0] ?? buildWorkbookBoard(analysis.primary, analysis)))}>Download summary PDF</button>
            </div>
          </section>

          {dateField && (
            <details className="bn-panel">
              <summary>Filter saved dashboard period</summary>
              <div className="bn-inline-form">
                <label>From <input type="date" value={from} max={until || undefined} onChange={e => setFrom(e.target.value)} /></label>
                <label>Through <input type="date" value={until} min={from || undefined} onChange={e => setUntil(e.target.value)} /></label>
              </div>
              {invalidPeriod && <p role="alert">Start date must be on or before end date.</p>}
            </details>
          )}

          {boards.length > 0 && (
            <section className="bn-panel bn-stack">
              <h3>Saved dashboards</h3>
              {boards.map(board => (
                <article className="bn-item bn-line" key={board.id}>
                  <div><strong>{board.name}</strong><p className="bn-soft">{board.widgets.length} widgets</p></div>
                  <div className="bn-actions">
                    <button className="ws-tool" onClick={() => void action.run("Opening dashboard…", async () => {
                      await updateBoards(analysis.primary.id, prev => ({ ...prev, active: board.id }));
                      router.push("/workspace/dashboard-builder");
                    })}>Open in builder</button>
                    <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Preparing PDF…", () => handleDashboardPdf(board))}>Download PDF</button>
                  </div>
                </article>
              ))}
            </section>
          )}

          <div className="bn-metrics">
            {analysis.kpis.map(k => (
              <div className="bn-metric" key={k.title}><span>{k.title}</span><strong>{k.value}</strong><small>{k.note}</small></div>
            ))}
          </div>

          <div className="bn-plots">
            {analysis.charts.map(chart => (
              <ChartCard
                key={chart.title}
                data={analysis.primary}
                chart={chart}
                customizable
                hidden={Boolean(hiddenPlots[chart.title])}
                onToggleHide={() => setHiddenPlots(p => ({ ...p, [chart.title]: !p[chart.title] }))}
                onStyleChange={(kind, color) => setPlotStyles(p => ({ ...p, [chart.title]: { kind, color } }))}
              />
            ))}
          </div>
        </div>
      )}

      {tab === "report" && analysis && (
        <div className="bn-stack" role="tabpanel">
          <section className="bn-panel bn-stack">
            <div>
              <h2>Summary Report & Exports</h2>
              <p className="bn-soft">
                {multiSheetExcel
                  ? `Excel workbook export includes ${workbookSheets.length} sheets from your latest versions with clean values and headers (formulas and cell formatting are not carried over).`
                  : "Excel export includes clean values and column headers (formulas and cell styling are not carried over)."}
              </p>
            </div>
            <div className="bn-actions">
              <button className="ws-primary" disabled={action.busy} onClick={() => void action.run("Saving report…", async () => {
                const rep = buildWorkbookReport(analysis.primary, analysis);
                await editDataset(analysis.primary.id, rec => ({ reports: [rep, ...(rec.reports ?? [])] }));
                setActiveReport(rep.id);
                await refreshAll();
                return "Report saved.";
              })}>Create report</button>
              <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Preparing PDF…", () => handleReportPdf(selectedReport ?? buildWorkbookReport(analysis.primary, analysis)))}>Download PDF</button>
              <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Preparing Excel…", downloadCleanedExcel)}>Download Excel</button>
              <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Preparing CSV…", async () => {
                const { resultCsv } = await import("@/lib/data/export");
                download(resultCsv({ columns: ["Metric", "Value", "Basis"], rows: analysis.kpis.map(k => [k.title, k.value, k.note]) }), `${safeName(bookLabel)}-figures.csv`);
                return "Analysis figures downloaded.";
              })}>Download figures (CSV)</button>
              <Link className="ws-tool" href="/workspace/reports">Open report editor</Link>
            </div>
          </section>

          {reports.length > 0 && (
            <section className="bn-panel bn-stack">
              <h3>Saved reports</h3>
              {reports.map(r => (
                <article key={r.id} className="bn-item bn-line">
                  <div><strong>{r.title}</strong><p className="bn-soft">{r.description || "Saved summary report"}</p></div>
                  <button className="ws-tool" onClick={() => void action.run("Preparing PDF…", () => handleReportPdf(r))}>Download PDF</button>
                </article>
              ))}
            </section>
          )}

          <section className="bn-panel bn-stack">
            <h3>Key business figures</h3>
            <div className="bn-preview">
              <ResultTable nullLabel="—" result={{ columns: ["Metric", "Value", "Basis"], rows: analysis.kpis.map(k => [k.title, k.value, k.note]) }} />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export function BeginnerInsights({ data }: { data: Dataset }) {
  return <BeginnerResultsWorkspace data={data} initialTab="overview" />;
}
export function BeginnerDashboards({ data }: { data: Dataset }) {
  return <BeginnerResultsWorkspace data={data} initialTab="dashboard" />;
}
export function BeginnerReports({ data }: { data: Dataset }) {
  return <BeginnerResultsWorkspace data={data} initialTab="report" />;
}

export function BeginnerQuestions({ data }: { data: Dataset }) {
  const { datasets, project, refreshAll } = useDatasets();
  const action = useAction();
  const [question, setQuestion] = useState("");
  const relKey = useMemo(
    () => (project?.model?.relationships ?? []).map(r => `${r.id}:${r.active}`).join(","),
    [project?.model?.relationships],
  );
  const loadQContext = useCallback(
    async (d: Dataset) => {
      const [single, book] = await Promise.all([
        analyzeBeginner(d, beginnerDomains.includes(d.beginnerDomain ?? "") ? d.beginnerDomain : undefined),
        computeWorkbookAnalysis(d, datasets, project?.model?.relationships ?? []),
      ]);
      return { single, book };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datasets.length, relKey],
  );
  const ctx = useBeginnerResource(data, loadQContext);
  const suggestions = ["Summarize key results", "How many records are there?", "What should I check?"];

  function ask(text: string) {
    const clean = text.trim();
    if (!clean || action.busy) return;
    void action.run("Checking your data…", async () => {
      const prompt = words(clean);
      const book = ctx.data?.book ?? await computeWorkbookAnalysis(data, datasets, project?.model?.relationships ?? []);
      const single = ctx.data?.single ?? book.singleTable;
      let answer: string;
      let related: Awaited<ReturnType<typeof import("@/lib/data/beginner-question").analyticalAnswer>>;

      if (/\b(missing|quality|check|duplicate|issues|fix|problem|clean)\b/.test(prompt)) {
        const quality = await checkQuality(data);
        answer = quality.items.length
          ? `The quality check flagged ${quality.items.length} items: ${quality.items.slice(0, 3).map(i => i.title).join(". ")}.`
          : "No issues were flagged in the current table version.";
      } else if (!/\bmonth\b/.test(prompt) && /\b(how many|count|number of|size)\b.*\b(rows|records|orders)\b/.test(prompt)) {
        answer = `The selected table has ${data.rowCount.toLocaleString()} records.`;
      } else if (/\b(net sales|gross profit|operating expenses|operating result|units sold)\b/.test(prompt)) {
        const matched = book.kpis.filter(k => prompt.includes(words(k.title)));
        answer = matched.length
          ? matched.map(m => `${m.title} is ${m.value} (${m.note})`).join(". ") + "."
          : book.kpis.map(m => `${m.title}: ${m.value}`).join(" · ") + ".";
      } else {
        const { analyticalAnswer } = await import("@/lib/data/beginner-question");
        related = await analyticalAnswer(data, prompt, single);
        if (related) {
          answer = related.answer;
        } else if (/\b(summary|summarize|overview|key figures|key results)\b/.test(prompt)) {
          answer = book.kpis.map(m => `${m.title}: ${m.value}`).join(" · ") + ".";
        } else if (/\b(chart|charts|trend|visualize|visualise|plot)\b/.test(prompt)) {
          answer = book.charts.length
            ? `Available charts: ${book.charts.map(c => c.title).join(", ")}.`
            : "Open Overview in Results for charts fitting this table.";
        } else {
          answer = "Ask about net sales, gross profit, operating expenses, record counts, averages, or data quality.";
        }
      }

      await editDataset(data.id, current => ({
        beginnerQuestions: [...(current.beginnerQuestions ?? []), { ...related, question: clean, answer: answer.slice(0, 10000) }].slice(-30),
      }));
      await refreshAll();
      setQuestion("");
    });
  }

  return (
    <div className="bn-page">
      <BeginnerHeader
        title="Ask Questions"
        data={data}
        description={`Ask in plain language about ${shortDatasetLabel(data)}. Answers come locally from your data.`}
      >
        <Link className="ws-tool" href="/workspace/smart-assistant">Advanced Assistant</Link>
      </BeginnerHeader>
      <section className="bn-panel bn-stack">
        <div className="bn-actions">
          {suggestions.map(s => <button className="ws-tool" key={s} disabled={action.busy} onClick={() => ask(s)}>{s}</button>)}
        </div>
        <div className="bn-stack" aria-live="polite">
          {(data.beginnerQuestions ?? []).map((turn, idx) => (
            <article key={idx} className="bn-item">
              <h3>{turn.question}</h3>
              <p>{turn.answer}</p>
              {turn.result && turn.chart && (
                <>
                  <Chart result={turn.result} kind={turn.chart} smoothLines={false} />
                  <details><summary>Show values</summary><div className="bn-preview"><ResultTable result={turn.result} nullLabel="—" /></div></details>
                </>
              )}
            </article>
          ))}
        </div>
        <form className="bn-inline-form" onSubmit={e => { e.preventDefault(); ask(question); }}>
          <label>Question <input value={question} maxLength={1000} onChange={e => setQuestion(e.target.value)} placeholder="What is Net sales or average salary?" /></label>
          <button className="ws-primary" disabled={action.busy || !question.trim()}>Ask</button>
        </form>
        {action.feedback}
      </section>
      <div className="bn-actions">
        <BeginnerLink to="insights">Back to Results</BeginnerLink>
      </div>
    </div>
  );
}
