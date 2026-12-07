"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { analyzeBeginner, buildBeginnerBoard, buildBeginnerReport, checkQuality, rowPage, type BeginnerAnalysis } from "@/lib/data/beginner-analysis";
import { beginnerDomains, beginnerGoal, beginnerGoals, words, type BeginnerGoal } from "@/lib/data/beginner-semantics";
import { editDataset, updateBoards, type Dataset } from "@/lib/data/catalog";
import { newWidget } from "@/lib/data/boards";
import type { Board } from "@/lib/data/board-types";
import type { Filter } from "@/lib/data/analytics";
import { chartPalette } from "@/lib/data/chart-theme";
import { download } from "@/lib/data/download";
import { beginnerUrl } from "./beginner-pages";
import { BeginnerHeader, BeginnerLink, BeginnerPending, errorText, useBeginnerResource } from "./beginner-ui";
import { Chart, ResultTable } from "./chart";
import { useDatasets } from "./datasets";
import { BeginnerConnections } from "./beginner-connections";
import type { Report } from "@/lib/data/report-schema";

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

function readAnalysis(data: Dataset) {
  return analyzeBeginner(data, beginnerDomains.includes(data.beginnerDomain ?? "") ? data.beginnerDomain : undefined);
}

function number(value: string) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(Number(value));
}

function InsightPlot({ data, plot }: { data: Dataset; plot: BeginnerAnalysis["plots"][number] }) {
  const { refreshAll } = useDatasets();
  const [kind, setKind] = useState(plot.mapping.kind);
  const [color, setColor] = useState("");
  const action = useAction();
  const showsShare = plot.mapping.kind === "bar" && plot.result.rows.length <= 10 &&
    plot.result.rows.every(row => row[1] != null && Number(row[1]) >= 0) &&
    plot.result.rows.some(row => Number(row[1]) > 0);
  const available = plot.mapping.kind === "line" ? [["line", "Line"], ["area", "Area"]]
    : plot.mapping.kind === "bar" ? [["bar", "Columns"], ...(showsShare ? [["donut", "Contribution"]] : [])] : [["histogram", "Distribution"]];

  return <section className="bn-panel bn-stack">
    <div><h2>{plot.title}</h2><p className="bn-soft">{plot.note}</p></div>
    <Chart result={plot.result} kind={kind} color={color || undefined} integerTicks={plot.mapping.aggregation === "count"} smoothLines={false} />
    {plot.finding && <p>{plot.finding}</p>}
    <details><summary>Chart options and values</summary>
      <div className="bn-stack">
        <div className="bn-actions">
          {available.length > 1 && <label>Chart <select value={kind} onChange={event => setKind(event.target.value)}>
            {available.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select></label>}
          <label>Color <select value={color} onChange={event => setColor(event.target.value)}>
            <option value="">Theme default</option>
            {["Blue", "Orange", "Teal", "Purple", "Gold", "Green"].map((name, index) => <option key={name} value={chartPalette[index]}>{name}</option>)}
          </select></label>
          <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Saving chart…", async () => {
            await updateBoards(data.id, previous => {
              const active = previous.items.find(board => board.id === previous.active);
              const board = active ?? { id: crypto.randomUUID(), name: "My insights", filters: [], widgets: [] };
              const initial = newWidget(data, Math.max(0, ...board.widgets.map(widget => widget.y + widget.h)));
              const widget = { ...initial, title: plot.title.slice(0, 240), mapping: { ...plot.mapping, kind }, color: color || chartPalette[0] };
              const next = { ...board, widgets: [...board.widgets, widget] };
              return { ...previous, active: board.id, items: active ? previous.items.map(item => item.id === board.id ? next : item) : [...previous.items, next] };
            });
            await refreshAll();
            return "Chart added to your active dashboard.";
          })}>Add to dashboard</button>
          <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Exporting chart…", async () => {
            const [{ createChart }, { buildChartOption }, { paperChart }] = await Promise.all([
              import("@/lib/data/chart-renderer"), import("@/lib/data/chart-option"), import("@/lib/data/chart-theme"),
            ]);
            const element = document.createElement("div");
            const chart = await createChart(element, "canvas", 960, 520);
            try {
              const options = buildChartOption(plot.result, kind, paperChart, color || undefined, false, false, plot.mapping.aggregation === "count", false);
              chart.setOption({ ...options, animation: false, backgroundColor: paperChart.surface,
                title: { text: plot.title, left: 16, top: 12, textStyle: { color: paperChart.text, fontSize: 17 } },
                grid: { ...options.grid, top: 54 } });
              const image = chart.renderToCanvas({ pixelRatio: 2, backgroundColor: paperChart.surface });
              const blob = await new Promise<Blob>((resolve, reject) => image.toBlob(
                value => value ? resolve(value) : reject(new Error("Could not encode the chart.")), "image/png"));
              download(blob, safeName(plot.title) + ".png");
              return "Chart downloaded.";
            } finally { chart.dispose(); }
          })}>Download chart image</button>
        </div>
        <div className="bn-preview"><ResultTable result={plot.result} /></div>
      </div>
    </details>
    {action.feedback}
  </section>;
}

function Results({ analysis, data }: { analysis: BeginnerAnalysis; data?: Dataset }) {
  return <>
    <div className="bn-metrics">
      {analysis.metrics.map(metric => <div className="bn-metric" key={metric.title}>
        <span>{metric.title}</span><strong title={metric.value}>{number(metric.value)}</strong><small>{metric.note}</small>
      </div>)}
    </div>
    {analysis.plots.length ? <div className="bn-plots">
      {analysis.plots.map(plot => data ? <InsightPlot key={plot.title} data={data} plot={plot} /> : <section key={plot.title} className="bn-panel bn-stack">
        <div><h2>{plot.title}</h2><p className="bn-soft">{plot.note}</p></div>
        <Chart result={plot.result} kind={plot.mapping.kind} integerTicks={plot.mapping.aggregation === "count"} smoothLines={false} />
        <details><summary>Show chart values</summary><div className="bn-preview"><ResultTable result={plot.result} /></div></details>
      </section>)}
    </div> : <p className="bn-message">No reliable chart was found. Review the records in My Data or select fields in Advanced Analytics.</p>}
    {analysis.notes.length > 0 && <details className="bn-panel"><summary>How these results were calculated</summary>
      <ul className="bn-notes">{analysis.notes.map(note => <li key={note}>{note}</li>)}</ul>
    </details>}
  </>;
}

function QualitySummary({ data }: { data: Dataset }) {
  const state = useBeginnerResource(data, checkQuality);
  if (!state.data) return <BeginnerPending error={state.error} retry={state.retry} busy="Checking data quality…" />;
  const issueCount = state.data.issues.length;
  const description = issueCount === 1 ? "One item was flagged for review. Your original data was kept."
    : issueCount > 1 ? issueCount.toLocaleString() + " items were flagged for review. Your original data was kept."
      : "The automated checks found no issues in this version.";
  return <section className="bn-panel bn-line">
    <div><h2>{issueCount ? "We found a few things worth reviewing" : "Your data is ready"}</h2>
      <p className="bn-soft">{description}</p>
    </div>
    <BeginnerLink to="fix">Review data quality</BeginnerLink>
  </section>;
}

export function BeginnerInsights({ data }: { data: Dataset }) {
  const { refreshAll } = useDatasets();
  const [goal, setGoal] = useState(beginnerGoal(data.beginnerGoal));
  const analysis = useBeginnerResource(data, readAnalysis);
  const action = useAction();
  const target = goal === "report" ? "reports" : goal === "dashboard" ? "dashboards" : goal === "clean" ? "fix" : "data";
  const next = { reports: "Prepare a report", dashboards: "Create a dashboard", fix: "Review possible fixes", data: "See your records" }[target];

  return <div className="bn-page">
    <BeginnerHeader title="Insights" description={data.name + " · Results for the selected version"}>
      <BeginnerLink to={target} primary>{next}</BeginnerLink>
      <Link className="ws-tool" href="/workspace/analytics">Advanced analytics</Link>
    </BeginnerHeader>
    <QualitySummary data={data} />
    {!analysis.data ? <BeginnerPending error={analysis.error} retry={analysis.retry} busy="Finding useful insights…" /> : <>
      <Results data={data} analysis={analysis.data} />
      {goal === "complete" && <section className="bn-panel bn-line">
        <div><h2>Keep and share these results</h2><p className="bn-soft">Create a dashboard or prepare a downloadable report from this version.</p></div>
        <div className="bn-actions"><BeginnerLink to="dashboards">Create a dashboard</BeginnerLink><BeginnerLink to="reports">Prepare a report</BeginnerLink></div>
      </section>}
      <details className="bn-panel">
        <summary>Goal and field interpretation</summary>
        <div className="bn-stack">
          <div className="bn-actions">
            <label>Goal <select value={goal} disabled={action.busy} onChange={event => {
              const value = event.target.value as BeginnerGoal;
              setGoal(value);
              void action.run("Saving your goal…", async () => { await editDataset(data.id, () => ({ beginnerGoal: value })); await refreshAll(); });
            }}>{Object.entries(beginnerGoals).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
            <label>Data type <select value={data.beginnerDomain && beginnerDomains.includes(data.beginnerDomain) ? data.beginnerDomain : ""} disabled={action.busy}
              onChange={event => {
                const value = event.target.value;
                void action.run("Updating interpretation…", async () => { await editDataset(data.id, () => ({ beginnerDomain: value || undefined })); await refreshAll(); });
              }}>
              <option value="">Automatic · {analysis.data.semantic.domain}</option>
              {beginnerDomains.map(value => <option key={value}>{value}</option>)}
            </select></label>
          </div>
          <p className="bn-soft">{analysis.data.semantic.evidence.length
            ? "The suggestion is based on matching field names: " + analysis.data.semantic.evidence.join(", ") + "."
            : "There isn’t enough evidence to suggest a specific domain."}</p>
          <div className="bn-preview"><ResultTable result={{
            columns: ["Field", "Likely role", "Evidence"],
            rows: analysis.data.semantic.fields.map(field => [field.name, field.role, field.confidence + " · " + field.evidence]),
          }} /></div>
        </div>
      </details>
    </>}
    {action.feedback}
    <BeginnerConnections data={data} />
  </div>;
}

export function BeginnerDashboards({ data }: { data: Dataset }) {
  const router = useRouter();
  const { datasets, project, refreshAll } = useDatasets();
  const analysis = useBeginnerResource(data, readAnalysis);
  const action = useAction();
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const items = data.boards?.items ?? [];
  const dates = analysis.data?.semantic.fields.filter(field => field.role === "Date and time") ?? [];
  const date = dates.length === 1 ? dates[0].name : undefined;
  const invalidPeriod = Boolean(from && until && from > until);

  async function saveDashboard() {
    const board = buildBeginnerBoard(data, analysis.data!);
    const filters: Filter[] = [];
    if (date && from) filters.push({ field: date, mode: "from", value: from });
    if (date && until) filters.push({ field: date, mode: "until", value: until });
    const next = { ...board, filters };
    await updateBoards(data.id, previous => ({ ...previous, items: [...previous.items, next], active: next.id }));
    await refreshAll();
    return "Dashboard saved.";
  }

  async function dashboardPdf(board: Board) {
    const [{ executeWidgetQuery }, { exportDashboardPdf }, { getBoardPages, activeBoardPage }] = await Promise.all([
      import("@/lib/data/dashboard-engine"), import("@/lib/data/dashboard-export"), import("@/lib/data/boards"),
    ]);
    const entries = [];
    for (const page of getBoardPages(board).filter(item => !item.hidden)) {
      for (const widget of page.widgets.filter(item => !item.hidden)) {
        entries.push([widget.id, await executeWidgetQuery({
          data, datasets, project, widget, filters: page.filters, nestedFilters: page.nestedFilters, savedQueries: data.queries?.saved ?? [],
        })] as const);
      }
    }
    await exportDashboardPdf(board, data, "all", activeBoardPage(board).id, Object.fromEntries(entries), null);
    return "Dashboard PDF downloaded.";
  }

  return <div className="bn-page">
    <BeginnerHeader title="Dashboards" description="Save key figures and charts together. You can refine the layout in Dashboard Builder.">
      <button className="ws-primary" disabled={!analysis.data || action.busy || invalidPeriod} onClick={() => void action.run("Saving dashboard…", saveDashboard)}>Create dashboard</button>
    </BeginnerHeader>
    {action.feedback}
    {date && <details className="bn-panel">
      <summary>Reporting period</summary>
      <div className="bn-inline-form">
        <label>From <input type="date" value={from} max={until || undefined} onChange={event => setFrom(event.target.value)} /></label>
        <label>Through <input type="date" value={until} min={from || undefined} onChange={event => setUntil(event.target.value)} /></label>
      </div>
      <p className="bn-soft">The preview uses all dates. These dates apply to the saved dashboard using {date}.</p>
      {invalidPeriod && <p role="alert">The starting date must be on or before the ending date.</p>}
    </details>}
    {items.length > 0 && <section className="bn-panel bn-stack">
      <h2>Saved dashboards</h2>
      {items.map(board => <article className="bn-item bn-line" key={board.id}>
        <div><h3>{board.name}</h3><p className="bn-soft">{board.widgets.length} widgets</p></div>
        <div className="bn-actions">
          <button className="ws-tool" aria-label={"Open " + board.name} disabled={action.busy} onClick={() => void action.run("Opening dashboard…", async () => {
            await updateBoards(data.id, previous => ({ ...previous, active: board.id }));
            router.push("/workspace/dashboard-builder");
          })}>Open dashboard</button>
          <button className="ws-tool" disabled={action.busy} onClick={() => void action.run("Preparing dashboard PDF…", () => dashboardPdf(board))}>Download summary PDF</button>
        </div>
      </article>)}
    </section>}
    <h2>What your dashboard will include</h2>
    {analysis.data ? <Results analysis={analysis.data} /> : <BeginnerPending error={analysis.error} retry={analysis.retry} busy="Preparing dashboard preview…" />}
  </div>;
}

function safeName(name: string) {
  return name.replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").slice(0, 120) || "Cleanlytics";
}

function workbookSelection(data: Dataset, datasets: Dataset[]) {
  const root = datasets.find(item => item.id === data.rootOriginalId) ?? data;
  if (!root.workbookName || !root.fingerprint || !root.sheet || data.dependsOn && data.dependsOn.length > 1) return [];
  return datasets.filter(item => !item.parentId && item.sheet && item.workbookName === root.workbookName && item.fingerprint === root.fingerprint)
    .filter((item, index, items) => items.findIndex(other => other.sheet === item.sheet) === index)
    .sort((left, right) => (left.workbookSheetIndex ?? Infinity) - (right.workbookSheetIndex ?? Infinity) || left.sheet!.localeCompare(right.sheet!))
    .map(item => ({ label: item.sheet!, data: item.sheet === root.sheet ? data : item }));
}

export function BeginnerReports({ data }: { data: Dataset }) {
  const { datasets, refreshAll } = useDatasets();
  const analysis = useBeginnerResource(data, readAnalysis);
  const action = useAction();
  const [activeReport, setActiveReport] = useState<string>();
  const reports = data.reports ?? [];
  const selected = reports.find(report => report.id === activeReport);
  const workbook = workbookSelection(data, datasets);
  const excelBook = workbook.length > 1;

  async function pdf(report: Report) {
    const { exportReportPdf } = await import("@/lib/data/pdf");
    download(await exportReportPdf(data, report), safeName(report.title) + ".pdf");
    return "PDF downloaded.";
  }

  return <div className="bn-page">
    <BeginnerHeader title="Reports" description="Save a summary or download data from the selected version.">
      <Link className="ws-tool" href="/workspace/reports">Open report editor</Link>
    </BeginnerHeader>
    {action.feedback}
    <section className="bn-panel bn-stack">
      <div><h2>Export results</h2><p className="bn-soft">The PDF uses computed results. CSV exports the current data version.</p>
        <p className="bn-soft">{excelBook
          ? "Excel includes the selected version and " + (workbook.length - 1) + " other imported worksheets. The new workbook contains values and column names. It cannot carry over formulas or original formatting."
          : "Excel contains the values and column names of the current version. It cannot carry over formulas or original formatting."}</p></div>
      <div className="bn-actions">
        <button className="ws-primary" disabled={!analysis.data || action.busy} onClick={() => void action.run("Saving report…", async () => {
          const report = buildBeginnerReport(data, analysis.data!);
          await editDataset(data.id, record => ({ reports: [report, ...(record.reports ?? [])] }));
          setActiveReport(report.id);
          await refreshAll();
          return "Report saved.";
        })}>Create report</button>
        <button className="ws-tool" disabled={!analysis.data || action.busy}
          onClick={() => void action.run("Preparing PDF…", () => pdf(selected ?? buildBeginnerReport(data, analysis.data!)))}>Download PDF</button>
        <button className="ws-tool" disabled={!analysis.data || action.busy}
          onClick={() => void action.run("Preparing results…", async () => {
            const { resultCsv } = await import("@/lib/data/export");
            const result = {
              columns: ["Metric", "Value", "Basis"],
              rows: analysis.data!.metrics.map(metric => [metric.title, metric.value, metric.note]),
            };
            download(resultCsv(result), safeName(data.name) + "-results.csv");
            return "Analysis figures downloaded.";
          })}>Download figures</button>
        {(["xlsx", "csv"] as const).map(format => <button className="ws-tool" key={format} disabled={action.busy}
          onClick={() => void action.run("Preparing " + format.toUpperCase() + "…", async () => {
            if (format === "xlsx" && excelBook) {
              if (workbook.reduce((sum, sheet) => sum + sheet.data.rowCount * sheet.data.columns.length, 0) > 200000
                || workbook.some(sheet => sheet.data.rowCount > 1048575 || sheet.data.columns.length > 16384)) {
                throw new Error("This workbook exceeds the browser’s combined export limit. Open each table and download it as CSV to keep all records.");
              }
              const [{ page }, { multiSheetWorkbookExport }] = await Promise.all([import("@/lib/data/engine"), import("@/lib/data/xlsx")]);
              const sheets = [];
              for (const sheet of workbook) {
                const { rows } = await page(sheet.data, { ...rowPage, limit: sheet.data.rowCount });
                if (rows.length !== sheet.data.rowCount) throw new Error("The exported row count does not match " + sheet.label + ".");
                sheets.push({
                  name: sheet.label, columns: sheet.data.columns.map(column => column.name),
                  types: sheet.data.columns.map(column => column.type), rows, freezeHeader: true, autoFilter: true,
                });
              }
              download(multiSheetWorkbookExport(sheets), safeName(data.workbookName ?? "Cleanlytics workbook") + "-results.xlsx");
              return "Excel workbook downloaded.";
            }
            if (format === "xlsx" && (data.rowCount > 1048575 || data.columns.length > 16384)) {
              throw new Error("This table exceeds Excel’s worksheet limit. Download CSV to keep all records and columns.");
            }
            const { exportRows } = await import("@/lib/data/export");
            download(await exportRows(data, format, new AbortController().signal, () => {}), safeName(data.name) + "." + format);
            return format.toUpperCase() + " downloaded.";
          })}>Download {format === "xlsx" ? "Excel" : "CSV"}</button>)}
      </div>
    </section>
    {reports.length > 0 && <section className="bn-panel bn-stack">
      <h2>Saved reports</h2>
      {reports.map(report => <article key={report.id} className="bn-item bn-line">
        <div><h3>{report.title}</h3><p className="bn-soft">{report.description || "Saved report"}</p></div>
        <button className="ws-tool" aria-label={"Download " + report.title} disabled={action.busy} onClick={() => void action.run("Preparing PDF…", () => pdf(report))}>Download PDF</button>
      </article>)}
    </section>}
    {!selected && analysis.data && <Results analysis={analysis.data} />}
    {selected && <section className="bn-panel bn-stack">
      <h2>{selected.title}</h2>
      {selected.sections.map(section => <article className="bn-item" key={section.id}>
        <h3>{section.title}</h3><p className="bn-soft">{section.text}</p>
        {section.result && <Chart result={section.result} kind={section.kind} color={section.color} labels={section.labels} />}
      </article>)}
    </section>}
    {!analysis.data && <BeginnerPending error={analysis.error} retry={analysis.retry} busy="Preparing your report…" />}
  </div>;
}

export function BeginnerQuestions({ data }: { data: Dataset }) {
  const { refreshAll } = useDatasets();
  const action = useAction();
  const [question, setQuestion] = useState("");
  const analysis = useBeginnerResource(data, readAnalysis);
  const suggestions = ["How many records are there?", "What should I check?", "Which charts make sense?"];

  function ask(text: string) {
    const clean = text.trim();
    if (!clean || action.busy) return;
    void action.run("Checking your data…", async () => {
      const prompt = words(clean);
      let answer: string;
      let related: Awaited<ReturnType<typeof import("@/lib/data/beginner-question").analyticalAnswer>>;
      if (/\b(missing|quality|check|duplicate|issues|fix|problem|clean)\b/.test(prompt)) {
        const quality = await checkQuality(data);
        answer = quality.issues.length ? "The quality check flagged " + quality.issues.length + " items. "
          + quality.issues.slice(0, 3).map(issue => issue.title).join(". ") + ". Review them in Fix Problems."
          : "The automated quality checks did not flag anything in this version.";
      } else if (!/\bmonth\b/.test(prompt) && /\b(how many|count|number of|size)\b.*\b(rows|records)\b/.test(prompt)) {
        answer = "The selected version has " + data.rowCount.toLocaleString() + " records.";
      } else if (/\b(columns|fields)\b/.test(prompt)) {
        answer = "This version contains " + data.columns.length + " fields: " + data.columns.slice(0, 12).map(column => column.name).join(", ") + (data.columns.length > 12 ? ", and others." : ".");
      } else {
        const available = analysis.data ?? await readAnalysis(data);
        const { analyticalAnswer } = await import("@/lib/data/beginner-question");
        related = await analyticalAnswer(data, prompt, available);
        if (related) {
          answer = related.answer;
        } else if (/\b(summary|summarize|overview|key figures|explain.*dashboard)\b/.test(prompt)) {
          answer = available.metrics.map(metric => metric.title + " " + number(metric.value) + " (" + metric.note + ")").join(". ") + ".";
        } else if (/\b(chart|charts|trend|visualize|visualise|plot)\b/.test(prompt)) {
          answer = available.plots.length ? "These charts fit the observed values: " + available.plots.map(plot => plot.title).join(", ") + ". Open Insights for the chart data."
            : "No automatic chart is available here. Choose fields in Advanced Analytics for a custom view.";
        } else {
          answer = "Try asking for the record count, a quality check, a summary, or chart ideas. For a custom calculation, open Smart Assistant.";
        }
      }
      await editDataset(data.id, current => ({
        beginnerQuestions: [...(current.beginnerQuestions ?? []), { ...related, question: clean, answer: answer.slice(0, 10000) }].slice(-30),
      }));
      await refreshAll();
      setQuestion("");
    });
  }

  return <div className="bn-page">
    <BeginnerHeader title="Ask Questions" description={"Ask about " + data.name + ". Answers come from the selected version in this browser."}>
      <Link className="ws-tool" href="/workspace/smart-assistant">Open Smart Assistant</Link>
    </BeginnerHeader>
    <section className="bn-panel bn-stack">
      <div className="bn-actions">{suggestions.map(prompt => <button className="ws-tool" key={prompt} disabled={action.busy} onClick={() => ask(prompt)}>{prompt}</button>)}</div>
      <div className="bn-stack" aria-live="polite">
        {(data.beginnerQuestions ?? []).map((turn, index) => <article key={index} className="bn-item">
          <h3>{turn.question}</h3><p>{turn.answer}</p>
          {turn.result && turn.chart && <><Chart result={turn.result} kind={turn.chart} smoothLines={false} />
            <details><summary>Show answer values</summary><div className="bn-preview"><ResultTable result={turn.result} /></div></details></>}
        </article>)}
      </div>
      <form className="bn-inline-form" onSubmit={event => { event.preventDefault(); ask(question); }}>
        <label>Question <input value={question} maxLength={1000} onChange={event => setQuestion(event.target.value)} placeholder="Summarize my data" /></label>
        <button className="ws-primary" disabled={action.busy || !question.trim()}>Ask</button>
      </form>
      {action.feedback}
    </section>
    <div className="bn-actions"><BeginnerLink to="insights">Open insights</BeginnerLink><BeginnerLink to="fix">Review quality</BeginnerLink><Link className="ws-tool" href={beginnerUrl("data")}>See records</Link></div>
  </div>;
}
