"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Glyph } from "./glyph";
import { moduleUrl, type ModuleId } from "./modules";
import { Projects } from "./projects";
import { useDatasets } from "./datasets";
import { Chart } from "./chart";
import { numeric, temporal, type Result } from "@/lib/data/analytics";

const actions: { id: ModuleId; title: string; detail: string }[] = [
  { id: "data-preview", title: "Data Preview", detail: "Inspect rows, filter, and format cells" },
  { id: "cleaning-studio", title: "Cleaning Studio", detail: "Profile quality & save Parquet snapshots" },
  { id: "dashboard-builder", title: "Dashboard Builder", detail: "Build multi-page interactive boards" },
  { id: "smart-assistant", title: "Smart Assistant", detail: "Ask natural-language DuckDB questions" },
];

const tourSteps: { id: ModuleId; label: string; detail: string }[] = [
  { id: "import-data", label: "1. Import", detail: "Load CSV, XLSX, JSON, ODS, or Parquet locally" },
  { id: "cleaning-studio", label: "2. Clean", detail: "Profile nulls/outliers and save version snapshots" },
  { id: "analytics", label: "3. Analyze", detail: "Compute statistics, models, forecasts, and SQL" },
  { id: "dashboard-builder", label: "4. Dashboard", detail: "Design interactive Gridstack + ECharts views" },
  { id: "reports", label: "5. Report & Export", detail: "Export PDF briefs, multi-sheet XLSX, or .zip backups" },
];

export function Overview() {
  const { active, datasets, project, refreshAll } = useDatasets();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previewData, setPreviewData] = useState<{ id: string; res: Result }>();

  async function launchDemo() {
    setBusy(true);
    setError("");
    try {
      const { launchGuidedSampleProject } = await import("@/lib/data/sample-project");
      await launchGuidedSampleProject();
      await refreshAll();
      router.push("/workspace/dashboard-builder");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let live = true;
    if (!active) return;
    void import("@/lib/data/sql-run")
      .then(({ execute }) => execute(active, "SELECT * FROM dataset LIMIT 5", new AbortController().signal))
      .then(res => {
        if (live) setPreviewData({ id: active.id, res });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [active]);

  const previewRows = previewData && previewData.id === active?.id ? previewData.res : undefined;

  const schemaChart = useMemo<Result | undefined>(() => {
    if (!active) return undefined;
    const numCount = active.columns.filter(c => numeric(c.type)).length;
    const dateCount = active.columns.filter(c => temporal(c.type)).length;
    const textCount = Math.max(0, active.columns.length - numCount - dateCount);
    return {
      columns: ["Column Type", "Count"],
      rows: [
        ["Numeric", String(numCount)],
        ["Text", String(textCount)],
        ["Date / Time", String(dateCount)],
      ],
    };
  }, [active]);

  return (
    <div className="ws-overview">
      <header className="ws-page-head">
        <div>
          <h1>Overview</h1>
          <p>Workspace health, active dataset pulse, and local BI workflows.</p>
        </div>
        <div className="ws-welcome-cta">
          <button className="ws-tool" disabled={busy} onClick={() => void launchDemo()}>
            <Glyph name="dashboard-builder" />
            {busy ? "Preparing sample project…" : "Launch guided sample project"}
          </button>
          <Link href={moduleUrl("import-data")} className="ws-primary">
            <Glyph name="import-data" />
            Import dataset
          </Link>
        </div>
      </header>

      {busy && <p className="sr-only" role="status">Preparing sample project…</p>}
      {error && <p role="alert">{error}</p>}

      <dl className="ws-overview-summary" aria-label="Current workspace">
        <div className="ws-kpi-card">
          <div className="ws-kpi-head">
            <span className="ws-tile"><Glyph name="projects" /></span>
            <dt>Current project</dt>
          </div>
          <dd>{project?.name}</dd>
          <div className="ws-kpi-foot">
            <span className="ws-badge ws-badge-ok">{datasets.length.toLocaleString()} {datasets.length === 1 ? "dataset" : "datasets"}</span>
            <p>Stored locally in browser</p>
          </div>
        </div>

        <div className="ws-kpi-card">
          <div className="ws-kpi-head">
            <span className="ws-tile"><Glyph name="database" /></span>
            <dt>Active dataset</dt>
          </div>
          <dd>{active ? active.name : "No dataset selected"}</dd>
          <div className="ws-kpi-foot">
            {active ? (
              <>
                <span className="ws-badge">{active.format.toUpperCase()}</span>
                <p>{active.rowCount.toLocaleString()} rows × {active.columns.length.toLocaleString()} cols</p>
              </>
            ) : (
              <p>Import a file or launch the guided sample.</p>
            )}
          </div>
        </div>

        <div className="ws-kpi-card">
          <div className="ws-kpi-head">
            <span className="ws-tile"><Glyph name="shield" /></span>
            <dt>Data storage</dt>
          </div>
          <dd>{active?.backend?.toUpperCase() ?? "OPFS / IDB"}</dd>
          <div className="ws-kpi-foot">
            <span className="ws-badge ws-badge-ok">100% Local</span>
            <p>{active?.bytes === undefined ? "Zero remote transfers" : `${active.bytes.toLocaleString()} bytes`}</p>
          </div>
        </div>
      </dl>

      {active && schemaChart ? (
        <div className="ws-overview-work">
          <section className="ws-overview-panel">
            <div className="ws-card-head">
              <div>
                <h2>Active schema composition</h2>
                <p className="ws-card-sub">{active.name} · {active.columns.length} detected fields</p>
              </div>
              <Link href={moduleUrl("data-profiling")} className="ws-tool">Profile schema</Link>
            </div>
            <div style={{ padding: "8px 16px 14px" }}>
              <Chart kind="column" result={schemaChart} color="#5b92dd" />
            </div>
          </section>

          <section className="ws-overview-panel">
            <div className="ws-card-head">
              <div>
                <h2>Sample records</h2>
                <p className="ws-card-sub">Live DuckDB slice from {active.name}</p>
              </div>
              <Link href={moduleUrl("data-preview")} className="ws-tool">View all</Link>
            </div>
            {previewRows ? (
              <div className="ws-grid-scroll" style={{ maxHeight: 270 }}>
                <table>
                  <thead>
                    <tr>
                      {previewRows.columns.slice(0, 4).map(c => <th key={c}>{c}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.rows.map((r, rIdx) => (
                      <tr key={rIdx}>
                        {previewRows.columns.slice(0, 4).map((_, cIdx) => (
                          <td key={cIdx}>{r[cIdx] ?? <em>NULL</em>}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p style={{ padding: 16 }}>Loading local preview…</p>
            )}
          </section>
        </div>
      ) : (
        <section className="ws-empty">
          <span className="ws-empty-icon"><Glyph name="import-data" /></span>
          <h3>Ready to analyze locally</h3>
          <p>Drop CSV, Excel, JSON, ODS, XML, or Parquet files, or launch the sample retail workspace to inspect every module populated.</p>
          <div className="ws-empty-actions">
            <Link href={moduleUrl("import-data")} className="ws-primary"><Glyph name="import-data" />Import dataset</Link>
            <button className="ws-tool" disabled={busy} onClick={() => void launchDemo()}>Try retail sample</button>
          </div>
        </section>
      )}

      <div className="ws-overview-work">
        <section className="ws-overview-panel">
          <div className="ws-card-head">
            <div>
              <h2>Guided workflow</h2>
              <p className="ws-card-sub">End-to-end local analytics pipeline</p>
            </div>
          </div>
          <ol className="ws-overview-list">
            {tourSteps.map(step => (
              <li key={step.id}>
                <Link href={moduleUrl(step.id)}>
                  <span className="ws-tile"><Glyph name={step.id} /></span>
                  <div>
                    <strong>{step.label}</strong>
                    <p>{step.detail}</p>
                  </div>
                  <Glyph name="chevron" />
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <section className="ws-overview-panel">
          <div className="ws-card-head">
            <div>
              <h2>Quick actions</h2>
              <p className="ws-card-sub">Jump directly into key studios</p>
            </div>
          </div>
          <ul className="ws-overview-list">
            {actions.map(action => (
              <li key={action.id}>
                <Link href={moduleUrl(action.id)}>
                  <span className="ws-tile"><Glyph name={action.id} /></span>
                  <div>
                    <strong>{action.title}</strong>
                    <p>{action.detail}</p>
                  </div>
                  <Glyph name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section>
        <div className="ws-section-head">
          <h2>Recent projects</h2>
          <Link href={moduleUrl("projects")}>View projects <Glyph name="chevron" /></Link>
        </div>
        <Projects recent />
      </section>
    </div>
  );
}
