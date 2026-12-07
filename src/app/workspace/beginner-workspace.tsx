"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { readBeginnerUpload, type BeginnerUploadDraft } from "@/lib/data/catalog";
import { beginnerGoal, beginnerGoals } from "@/lib/data/beginner-semantics";
import { beginnerUrl, type BeginnerPage } from "./beginner-pages";
import { BeginnerEmpty, BeginnerHeader, BeginnerLink, errorText, shortDatasetLabel } from "./beginner-ui";
import { BeginnerUpload } from "./beginner-upload";
import { BeginnerQuality } from "./beginner-quality";
import { BeginnerQuestions, BeginnerResultsWorkspace } from "./beginner-results";
import { useDatasets } from "./datasets";
import { Projects } from "./projects";
import { Glyph } from "./glyph";

function BeginnerHome() {
  const { active, datasets, project, projects, manage, refreshAll } = useDatasets();
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");
  const [draft, setDraft] = useState<BeginnerUploadDraft>();
  const otherProjects = projects.filter(item => item.id !== project?.id).slice(0, 4);
  const dashboardCount = datasets.reduce((count, item) => count + (item.boards?.items.length ?? 0), 0);
  const reportCount = datasets.reduce((count, item) => count + (item.reports?.length ?? 0), 0);
  const goal = beginnerGoal(active?.beginnerGoal);
  const activeBookName = active?.workbookName ?? (active ? shortDatasetLabel(active) : "");

  useEffect(() => {
    let live = true;
    if (!project?.id) return;
    void readBeginnerUpload(project.id).then(saved => {
      if (live) setDraft(saved?.files.length ? saved : undefined);
    }).catch(() => {});
    return () => { live = false; };
  }, [project?.id]);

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

  return (
    <div className="bn-page bn-home">
      <BeginnerHeader title="Home" description="Private browser-based spreadsheet analysis" />
      <section className="bn-home-intro bn-panel" aria-labelledby="bn-welcome">
        <div className="bn-intro-body">
          <div>
            <h2 id="bn-welcome">
              {draft
                ? "Continue unfinished analysis"
                : active
                  ? `Ready: ${activeBookName}`
                  : "Start with your data"}
            </h2>
            <p>
              {draft
                ? `${draft.files.length} staged ${draft.files.length === 1 ? "file" : "files"} waiting for review in ${project?.name ?? "this project"}.`
                : active
                  ? `${datasets.filter(d => !d.parentId).length} active ${datasets.filter(d => !d.parentId).length === 1 ? "table" : "tables"} · ${beginnerGoals[goal]}`
                  : "Upload an Excel workbook or CSV file to inspect, clean, and generate dashboards and reports locally."}
            </p>
          </div>
          <div className="bn-actions">
            <BeginnerLink to="upload" primary={!draft && !active}>
              {draft ? "Resume analysis" : "New Analysis"}
            </BeginnerLink>
            {active && !draft && (
              <BeginnerLink to="insights" primary>Open results</BeginnerLink>
            )}
            {!active && !draft && (
              <button className="ws-tool" disabled={Boolean(busy)} onClick={() => void sample()}>Try a sample project</button>
            )}
          </div>
        </div>
        <div className="bn-intro-footer">
          <Glyph name="shield" />
          <span>100% browser-local execution — files and results never leave your device.</span>
        </div>
      </section>
      {(busy || failure) && <p role={failure ? "alert" : "status"} className="bn-message">{failure || busy}</p>}
      <div className="bn-home-grid">
        <section className="bn-panel bn-stack">
          <div className="bn-line"><h2>Recent projects</h2><BeginnerLink to="projects">My Projects</BeginnerLink></div>
          {otherProjects.length ? (
            <ul className="bn-list">
              {otherProjects.map(item => (
                <li className="bn-item bn-line" key={item.id}>
                  <div><h3>{item.name}</h3><small>Opened {new Date(item.opened).toLocaleDateString()}</small></div>
                  <button className="ws-tool" disabled={Boolean(busy)} onClick={() => void open(item.id)}>Open {item.name}</button>
                </li>
              ))}
            </ul>
          ) : <p className="bn-soft">Additional projects you create will appear here.</p>}
          {(active || draft) && (
            <div><button className="ws-tool" disabled={Boolean(busy)} onClick={() => void sample()}>Try a sample project</button></div>
          )}
        </section>
        <section className="bn-panel bn-stack">
          <h2>Saved results</h2>
          {dashboardCount || reportCount ? (
            <div className="bn-stack">
              {dashboardCount > 0 && (
                <div className="bn-item bn-line">
                  <p>{dashboardCount} saved {dashboardCount === 1 ? "dashboard" : "dashboards"}</p>
                  <BeginnerLink to="dashboards">Open dashboard</BeginnerLink>
                </div>
              )}
              {reportCount > 0 && (
                <div className="bn-item bn-line">
                  <p>{reportCount} saved {reportCount === 1 ? "report" : "reports"}</p>
                  <BeginnerLink to="reports">Open report</BeginnerLink>
                </div>
              )}
            </div>
          ) : <p className="bn-soft">Dashboards and reports you save in this project appear here.</p>}
        </section>
      </div>
    </div>
  );
}

const emptyCopy = {
  data: ["Cleaned Data", "Inspect your imported tables and cleaned versions.", "No workbook loaded yet", "Start a new analysis to preview records and switch across workbook sheets."],
  fix: ["Review Improvements", "Inspect data quality issues before making changes.", "No workbook loaded yet", "Start a new analysis to check duplicates, formatting, and relationships."],
  insights: ["Your Results", "Key metrics, charts, cleaned data, dashboard, and report in one place.", "No results yet", "Upload a workbook in New Analysis to see calculated KPIs, charts, and reports."],
  dashboards: ["Dashboard", "Customize visuals and download summary PDFs.", "No dashboard data yet", "Upload a workbook to generate an interactive dashboard automatically."],
  questions: ["Ask Questions", "Ask plain-language questions about your workbook.", "No data loaded yet", "Upload a workbook to ask questions about totals, averages, and trends."],
  reports: ["Report", "Download executive PDFs and cleaned Excel workbooks.", "No report data yet", "Upload a workbook to generate summary reports and exports."],
} as const;

export function BeginnerWorkspace({ view }: { view: BeginnerPage }) {
  const { active } = useDatasets();
  if (view === "home") return <BeginnerHome />;
  if (view === "upload") return <BeginnerUpload />;
  if (view === "projects") return <div className="bn-page"><Projects beginner /></div>;
  if (!active) {
    const [title, description, emptyTitle, emptyDescription] = emptyCopy[view];
    return (
      <div className="bn-page">
        <BeginnerHeader title={title} description={description} />
        <BeginnerEmpty title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }
  switch (view) {
    case "data": return <BeginnerResultsWorkspace key="results:data" data={active} initialTab="data" />;
    case "fix": return <BeginnerQuality key={active.id} data={active} />;
    case "insights": return <BeginnerResultsWorkspace key="results:overview" data={active} initialTab="overview" />;
    case "dashboards": return <BeginnerResultsWorkspace key="results:dashboard" data={active} initialTab="dashboard" />;
    case "reports": return <BeginnerResultsWorkspace key="results:report" data={active} initialTab="report" />;
    case "questions": return <BeginnerQuestions key={active.id} data={active} />;
  }
}
