"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Dataset } from "@/lib/data/catalog";
import { rowPage } from "@/lib/data/beginner-analysis";
import { beginnerGoal, beginnerGoals } from "@/lib/data/beginner-semantics";
import { page } from "@/lib/data/engine";
import { download } from "@/lib/data/download";
import { beginnerUrl, type BeginnerPage } from "./beginner-pages";
import { BeginnerEmpty, BeginnerHeader, BeginnerLink, BeginnerPending, errorText, shortDatasetLabel, useBeginnerResource } from "./beginner-ui";
import { BeginnerUpload } from "./beginner-upload";
import { BeginnerQuality } from "./beginner-quality";
import { BeginnerDashboards, BeginnerInsights, BeginnerQuestions, BeginnerReports } from "./beginner-results";
import { useDatasets } from "./datasets";
import { Projects } from "./projects";
import { Glyph } from "./glyph";

function BeginnerHome() {
  const { active, datasets, project, projects, manage, refreshAll } = useDatasets();
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");
  const otherProjects = projects.filter(item => item.id !== project?.id).slice(0, 4);
  const dashboardCount = datasets.reduce((count, item) => count + (item.boards?.items.length ?? 0), 0);
  const reportCount = datasets.reduce((count, item) => count + (item.reports?.length ?? 0), 0);
  const goal = beginnerGoal(active?.beginnerGoal);

  async function sample() {
    setBusy("Preparing the local sample…");
    setFailure("");
    try {
      const { launchGuidedSampleProject } = await import("@/lib/data/sample-project");
      await launchGuidedSampleProject();
      await refreshAll();
      router.push(beginnerUrl("insights"));
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(""); }
  }

  async function open(id: string) {
    setBusy("Opening project…");
    setFailure("");
    try { await manage("open", id); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(""); }
  }

  return <div className="bn-page bn-home">
    <BeginnerHeader title="Home" description="Private browser-based spreadsheet analysis" />
    <section className="bn-home-intro bn-panel" aria-labelledby="bn-welcome">
      <div className="bn-intro-body">
        <div>
          <h2 id="bn-welcome">{active ? `Continue with ${shortDatasetLabel(active)}` : "Start with your data"}</h2>
          <p>{active
            ? `${active.rowCount.toLocaleString()} records · ${active.columns.length} fields · ${beginnerGoals[goal]}`
            : "Upload an Excel workbook or CSV file to inspect structure, clean issues safely, and build clear dashboards."}</p>
        </div>
        <div className="bn-actions">
          <BeginnerLink to="upload" primary={!active}>{active ? "Upload Data" : "Upload your data"}</BeginnerLink>
          {active && <BeginnerLink primary to={goal === "clean" ? "fix" : "insights"}>{goal === "clean" ? "Continue quality review" : "Continue analysis"}</BeginnerLink>}
          {!active && <button className="ws-tool" disabled={Boolean(busy)} onClick={() => void sample()}>Try a sample project</button>}
        </div>
      </div>
      <div className="bn-intro-footer"><Glyph name="shield" /><span>100% local in your browser — files never leave this device.</span></div>
    </section>
    {(busy || failure) && <p role={failure ? "alert" : "status"} className="bn-message">{failure || busy}</p>}
    <div className="bn-home-grid">
      <section className="bn-panel bn-stack">
        <div className="bn-line"><h2>Recent projects</h2><BeginnerLink to="projects">My Projects</BeginnerLink></div>
        {otherProjects.length ? <ul className="bn-list">
          {otherProjects.map(item => <li className="bn-item bn-line" key={item.id}>
            <div><h3>{item.name}</h3><small>Opened {new Date(item.opened).toLocaleDateString()}</small></div>
            <button className="ws-tool" disabled={Boolean(busy)} onClick={() => void open(item.id)}>Open {item.name}</button>
          </li>)}
        </ul> : <p className="bn-soft">Other projects you create will appear here.</p>}
        {active && <div><button className="ws-tool" disabled={Boolean(busy)} onClick={() => void sample()}>Try a sample project</button></div>}
      </section>
      <section className="bn-panel bn-stack">
        <h2>Saved work</h2>
        {dashboardCount || reportCount ? <div className="bn-stack">
          {dashboardCount > 0 && <div className="bn-item bn-line"><p>{dashboardCount} saved {dashboardCount === 1 ? "dashboard" : "dashboards"}</p><BeginnerLink to="dashboards">View dashboards</BeginnerLink></div>}
          {reportCount > 0 && <div className="bn-item bn-line"><p>{reportCount} saved {reportCount === 1 ? "report" : "reports"}</p><BeginnerLink to="reports">View reports</BeginnerLink></div>}
        </div> : <p className="bn-soft">Saved dashboards and reports in this project will appear here.</p>}
      </section>
    </div>
  </div>;
}

const titles = {
  data: ["My Data", "Browse tables and saved versions in this project.", "Your tables will appear here", "Upload a file to preview records and switch across workbook sheets."],
  fix: ["Fix Problems", "Check data quality and review the changes you want to make.", "Check your first table", "Upload data to check for missing values and possible duplicates."],
  insights: ["Insights", "Find patterns in your data and see how the results were calculated.", "Explore your first dataset", "Upload a table to calculate key figures and see which charts fit your data."],
  dashboards: ["Dashboards", "Create and reopen dashboards from local data.", "Create a dashboard from data", "Upload a table to preview a dashboard with your key figures and charts."],
  questions: ["Ask Questions", "Get answers about the data in this browser.", "Ask about your data", "Upload a table to ask about its records, fields or quality."],
  reports: ["Reports", "Save a summary or export the current data version.", "Prepare a report from data", "Upload a table to create a PDF summary or download a copy of your data."],
} as const;

async function firstRecords(data: Dataset) {
  const result = await page(data, rowPage);
  return { columns: data.columns.map(column => column.name), types: data.columns.map(column => column.type), rows: result.rows };
}

function formatCellValue(value: string | null, type: string, colName: string, rawMode: boolean) {
  if (value === null || value === "") return null;
  if (rawMode || /\b(id|code|zip|postal|year|phone|no|number)\b/i.test(colName)) return value;
  if (/INT|DOUBLE|FLOAT|DECIMAL|REAL/i.test(type) && /^-?\d+(?:\.\d+)?$/.test(value)) {
    const n = Number(value);
    if (Number.isFinite(n)) return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
  }
  return value;
}

function MyData({ data }: { data: Dataset }) {
  const { datasets, select } = useDatasets();
  const preview = useBeginnerResource(data, firstRecords);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [rawValues, setRawValues] = useState(false);

  async function getSource() {
    setBusy(true);
    setFailure("");
    try {
      const { original } = await import("@/lib/data/catalog");
      download(await original(data), data.workbookName ?? (data.sheet ? data.name.split(" · ")[0] : data.name));
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  return <div className="bn-page">
    <BeginnerHeader
      title="My Data"
      stage="data"
      data={data}
      description="Inspect clean records, switch workbook tabs, or revisit an earlier saved version."
    >
      <BeginnerLink to="upload">Upload more data</BeginnerLink>
      <BeginnerLink to="insights" primary>View insights</BeginnerLink>
    </BeginnerHeader>
    {datasets.length > 1 && (
      <details className="bn-panel" open={datasets.some(d => Boolean(d.parentId))}>
        <summary>All tables and saved versions ({datasets.length})</summary>
        <ul className="bn-list" style={{ marginTop: "var(--space-2)" }}>{datasets.map(item => (
          <li key={item.id} className="bn-item bn-line">
            <div>
              <h3>{shortDatasetLabel(item)}{item.parentId ? " (Cleaned)" : ""}</h3>
              <p className="bn-soft">
                {item.rowCount.toLocaleString()} records · {item.columns.length} fields
                {item.workbookRange ? ` · ${item.workbookRange}` : ""}
                {item.workbookName ? ` · ${item.workbookName}` : ""}
              </p>
            </div>
            {item.id === data.id
              ? <span className="ws-badge">Open</span>
              : <button className="ws-tool" aria-label={`Open ${item.name}`} onClick={() => void select(item.id)}>Open table</button>}
          </li>
        ))}</ul>
      </details>
    )}
    <section className="bn-panel bn-stack">
      <div className="bn-line">
        <div>
          <h2>{shortDatasetLabel(data)}{data.parentId ? " · Cleaned version" : ""}</h2>
          <p className="bn-soft">
            {data.rowCount.toLocaleString()} records · Showing first {Math.min(data.rowCount, rowPage.limit).toLocaleString()}
            {data.workbookSummaryNote ? ` · ${data.workbookSummaryNote}` : ""}
          </p>
        </div>
        <div className="bn-actions">
          <label className="bn-check" style={{ paddingInline: "var(--space-1)" }}>
            <input type="checkbox" checked={rawValues} onChange={e => setRawValues(e.target.checked)} />
            <span>Show raw values</span>
          </label>
          <button className="ws-tool" disabled={busy} onClick={() => void getSource()}>{busy ? "Downloading…" : data.parentId ? "Download version" : "Download source file"}</button>
          <Link className="ws-tool" href="/workspace/data-preview">Open full data table</Link>
        </div>
      </div>
      {failure && <p role="alert" className="bn-message">{failure}</p>}
      {preview.data ? (
        <div className="bn-preview bn-sheet-grid">
          <table>
            <thead>
              <tr>{preview.data.columns.map(col => <th key={col}>{col}</th>)}</tr>
            </thead>
            <tbody>
              {preview.data.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => {
                    const colName = preview.data!.columns[cIdx] ?? "";
                    const formatted = formatCellValue(cell, preview.data!.types[cIdx] ?? "VARCHAR", colName, rawValues);
                    return formatted === null
                      ? <td key={cIdx} className="bn-null-cell" title="Empty value">—</td>
                      : <td key={cIdx}>{formatted}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <BeginnerPending error={preview.error} retry={preview.retry} busy="Reading your data…" />}
    </section>
  </div>;
}

export function BeginnerWorkspace({ view }: { view: BeginnerPage }) {
  const { active } = useDatasets();
  if (view === "home") return <BeginnerHome />;
  if (view === "upload") return <BeginnerUpload />;
  if (view === "projects") return <div className="bn-page"><Projects beginner /></div>;
  if (!active) {
    const [title, description, emptyTitle, emptyDescription] = titles[view];
    return <div className="bn-page">
      <BeginnerHeader title={title} description={description} />
      <BeginnerEmpty title={emptyTitle} description={emptyDescription} />
    </div>;
  }
  switch (view) {
    case "data": return <MyData key={active.id} data={active} />;
    case "fix": return <BeginnerQuality key={active.id} data={active} />;
    case "insights": return <BeginnerInsights key={active.id} data={active} />;
    case "dashboards": return <BeginnerDashboards key={active.id} data={active} />;
    case "questions": return <BeginnerQuestions key={active.id} data={active} />;
    case "reports": return <BeginnerReports key={active.id} data={active} />;
  }
}
