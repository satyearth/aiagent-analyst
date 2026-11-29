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

function ReportIllustration() {
  return <div className="ws-art" aria-hidden="true">
    <div className="ws-sheet"><i /><i /><i /><i /></div>
    <div className="ws-mini-report"><b /><div>{[34, 55, 44, 74, 63, 94].map(height => <i key={height} style={{height: height + "%"}} />)}</div></div>
  </div>;
}

export function Overview() {
  const { active, refreshAll } = useDatasets();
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

  return <>
    <h1>Overview</h1>
    <section className="ws-welcome">
      <div><h2>Welcome to Cleanlytics</h2>
        <p>Your local workspace for data analysis and reporting.</p>
        <div className="ws-welcome-cta">
          <Link href={moduleUrl("import-data")} className="ws-primary"><Glyph name="import-data" />Import dataset</Link>
          <button className="ws-tool" disabled={busy} onClick={() => void launchDemo()}>
            <Glyph name="dashboard-builder" />{busy ? "Preparing sample project…" : "Launch guided sample project"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div><ReportIllustration />
    </section>
    <section className="ws-section"><h2>Guided workflow</h2>
      <div className="ws-tour">{tourSteps.map(step => <Link key={step.id} href={moduleUrl(step.id)}>
        <span className="ws-tile"><Glyph name={step.id} /></span>
        <div><strong>{step.label}</strong><p>{step.detail}</p></div>
      </Link>)}</div>
      {active && <p className="ws-description">Active dataset: <strong>{active.name}</strong> ({active.rowCount.toLocaleString()} rows × {active.columns.length} columns).</p>}
    </section>
    <section className="ws-section"><h2>Quick actions</h2>
      <div className="ws-actions">{actions.map(a => <Link key={a.id} href={moduleUrl(a.id)}>
        <span className="ws-tile"><Glyph name={a.id} /></span><div><strong>{a.title}</strong><p>{a.detail}</p></div><Glyph name="chevron" />
      </Link>)}</div>
    </section>
    <section className="ws-section"><div className="ws-section-head"><h2>Recent projects</h2><Link href={moduleUrl("projects")}>View projects</Link></div>
      <Projects recent />
    </section>
  </>;
}
