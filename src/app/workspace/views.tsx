"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Glyph } from "./glyph";
import { moduleUrl } from "./modules";
import { Projects } from "./projects";
import { useDatasets } from "./datasets";
import { Chart } from "./chart";
import { numeric, temporal, type Result } from "@/lib/data/analytics";

import { journey } from "./workspace-guide";

export function Overview() {
  const { active, datasets, project, refreshAll } = useDatasets();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previewData, setPreviewData] = useState<{ dataset: typeof active; res?: Result }>();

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
    if (!active) return;
    const controller = new AbortController();
    void import("@/lib/data/sql-run")
      .then(({ execute }) => execute(active, "SELECT * FROM dataset LIMIT 5", controller.signal))
      .then(res => {
        if (!controller.signal.aborted) setPreviewData({ dataset: active, res });
      })
      .catch(() => {
        if (!controller.signal.aborted) setPreviewData({ dataset: active });
      });
    return () => controller.abort();
  }, [active]);

  const previewRows = previewData?.dataset === active ? previewData?.res : undefined;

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
          <p>{active ? "Review your dataset, then check it for missing values or duplicates." : "Open a file or try a sample to start exploring your data."}</p>
        </div>
        <div className="ws-welcome-cta">
          <button className="ws-tool" disabled={busy} onClick={() => void launchDemo()}>
            <Glyph name="dashboard-builder" />
            {busy ? "Preparing sample project…" : "Launch guided sample project"}
          </button>
          {active ? <Link href={moduleUrl("data-profiling")} className="ws-primary">Check data quality</Link>
            : <Link href={moduleUrl("import-data")} className="ws-primary"><Glyph name="import-data" /> Import dataset</Link>}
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
            <dt>Storage on this device</dt>
          </div>
          <dd>{active?.bytes === undefined ? "Local storage" : `${active.bytes.toLocaleString()} bytes`}</dd>
          <div className="ws-kpi-foot">
            <span className="ws-badge ws-badge-ok">100% Local</span>
            <p>Only in this browser</p>
          </div>
        </div>
      </dl>

      {active && schemaChart ? (
        <div className="ws-overview-work">
          <section className="ws-overview-panel">
            <div className="ws-card-head">
              <div>
                <h2>Column types</h2>
                <p className="ws-card-sub">{active.name} · {active.columns.length} columns</p>
              </div>
            </div>
            <div className="ws-overview-chart">
              <Chart kind="column" result={schemaChart} integerTicks />
            </div>
          </section>

          <section className="ws-overview-panel">
            <div className="ws-card-head">
              <div>
                <h2>Sample records</h2>
                <p className="ws-card-sub">First rows from {active.name}</p>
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
              <p className="ws-overview-preview-note" role="status">{previewData?.dataset === active ? "Sample records are unavailable. Open Data Preview to inspect the dataset." : "Loading local preview…"}</p>
            )}
          </section>
        </div>
      ) : null}

      <section className="ws-overview-panel ws-journey" aria-labelledby="workspace-journey">
        <div className="ws-card-head"><h2 id="workspace-journey">From file to report</h2></div>
        <ol>
          {journey.map((step, index) => (
            <li key={step.id}>
              <Link href={moduleUrl(step.id)}>
                <span className="ws-journey-number" aria-hidden="true">{index + 1}</span>
                <strong>{step.label}</strong>
                {"optional" in step && <small>Optional</small>}
                <span className="ws-journey-description">{step.detail}</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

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
