"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Glyph } from "./glyph";
import { moduleUrl, type ModuleId } from "./modules";
import { Projects } from "./projects";
import { useDatasets } from "./datasets";

const actions: { id: ModuleId; title: string; detail: string }[] = [
  { id: "data-preview", title: "Data Preview", detail: "Inspect rows and columns" },
  { id: "cleaning-studio", title: "Cleaning Studio", detail: "Prepare your dataset" },
  { id: "dashboard-builder", title: "Dashboard Builder", detail: "Explore the report canvas" },
];

const tourSteps: { id: ModuleId; label: string; detail: string }[] = [
  { id: "import-data", label: "1. Import", detail: "Load CSV, XLSX, JSON, or Parquet locally" },
  { id: "cleaning-studio", label: "2. Clean", detail: "Profile nulls/outliers and save Parquet versions" },
  { id: "analytics", label: "3. Analyze", detail: "Compute statistics, correlations, and custom SQL" },
  { id: "dashboard-builder", label: "4. Dashboard", detail: "Build interactive Gridstack + ECharts views" },
  { id: "reports", label: "5. Report & Export", detail: "Ask Smart Assistant and export PDF, XLSX, or backups" },
];

export function Overview() {
  const { active, datasets, project, refreshAll } = useDatasets();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function launchDemo() {
    setBusy(true); setError("");
    try {
      const { launchGuidedSampleProject } = await import("@/lib/data/sample-project");
      await launchGuidedSampleProject();
      await refreshAll();
      router.push("/workspace/dashboard-builder");
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  return <div className="ws-overview">
    <header className="ws-page-head">
      <div><h1>Overview</h1><p>Your local workspace for data analysis and reporting.</p></div>
      <div className="ws-welcome-cta">
        <Link href={moduleUrl("import-data")} className="ws-primary"><Glyph name="import-data" />Import dataset</Link>
        <button className="ws-tool" disabled={busy} onClick={() => void launchDemo()}>
          <Glyph name="dashboard-builder" />{busy ? "Preparing sample project…" : "Launch guided sample project"}
        </button>
      </div>
    </header>
    {busy && <p className="sr-only" role="status">Preparing sample project…</p>}
    {error && <p role="alert">{error}</p>}
    <dl className="ws-overview-summary" aria-label="Current workspace">
      <div><dt><Glyph name="projects" />Current project</dt><dd>{project?.name}</dd><p>{datasets.length.toLocaleString()} {datasets.length === 1 ? "dataset" : "datasets"} in this project</p></div>
      <div><dt><Glyph name="database" />Active dataset</dt><dd>{active ? active.name : "No dataset selected"}</dd><p>{active ? `${active.rowCount.toLocaleString()} rows × ${active.columns.length.toLocaleString()} columns · ${active.format.toUpperCase()}` : "Import a file or launch the guided sample."}</p></div>
      <div><dt><Glyph name="shield" />Data storage</dt><dd>{active?.backend?.toUpperCase() ?? "Browser storage"}</dd><p>{active?.bytes === undefined ? "Private to this browser" : `${active.bytes.toLocaleString()} recorded bytes`}</p></div>
    </dl>
    <div className="ws-overview-work">
      <section className="ws-overview-panel"><h2>Guided workflow</h2>
        <ol className="ws-overview-list">{tourSteps.map(step => <li key={step.id}><Link href={moduleUrl(step.id)}>
          <span className="ws-tile"><Glyph name={step.id} /></span><div><strong>{step.label}</strong><p>{step.detail}</p></div><Glyph name="chevron" />
        </Link></li>)}</ol>
      </section>
      <section className="ws-overview-panel"><h2>Quick actions</h2>
        <ul className="ws-overview-list">{actions.map(action => <li key={action.id}><Link href={moduleUrl(action.id)}>
          <span className="ws-tile"><Glyph name={action.id} /></span><div><strong>{action.title}</strong><p>{action.detail}</p></div><Glyph name="chevron" />
        </Link></li>)}</ul>
      </section>
    </div>
    <section><div className="ws-section-head"><h2>Recent projects</h2><Link href={moduleUrl("projects")}>View projects <Glyph name="chevron" /></Link></div>
      <Projects recent />
    </section>
  </div>;
}
