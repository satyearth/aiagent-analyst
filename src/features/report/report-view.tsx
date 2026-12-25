"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dataset } from "@/lib/storage/catalog";
import {
  activeProjectTables,
  orderDashboardCharts,
  overviewChartLimit,
  buildWorkbookReport,
  computeWorkbookAnalysis,
  verifiedWorkbookFacts,
  type WorkbookAnalysis,
} from "@/lib/analytics/workbook-analytics";
import { checkQuality } from "@/lib/analytics/data-analysis";
import { download } from "@/lib/exports/download";
import { exportReportPdf } from "@/lib/exports/pdf";
import { getReportPages } from "@/lib/exports/report-model";
import { canExportWorkbook, downloadCleanedWorkbook, downloadOriginalWorkbook } from "@/lib/exports/workbook-download";
import { Chart } from "@/components/ui/chart";
import { PageHeader, PendingState } from "@/components/ui/page-header";
import { shortDatasetLabel } from "@/components/ui/workbook-tabs";
import { errorText } from "@/hooks/use-async-resource";
import { requestGroundedReportSummary, useLocalAiState } from "@/lib/intelligence/local-ai";
import { useDatasets } from "@/providers/dataset-provider";

function safeFilePart(name: string): string {
  return name.replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").slice(0, 120) || "Analyst";
}

export function ReportView({ data }: { data: Dataset }) {
  const { datasets, project } = useDatasets();
  const aiState = useLocalAiState();

  const [includeAllCharts, setIncludeAllCharts] = useState(false);
  const [analysis, setAnalysis] = useState<WorkbookAnalysis>();
  const [quality, setQuality] = useState<{ signature: string; count: number | null; missing: number; duplicates: number }>();
  const [aiNote, setAiNote] = useState<{ summary: string; modelId?: string }>();
  const [loadError, setLoadError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  const activeTables = useMemo(() => activeProjectTables(data, datasets), [data, datasets]);
  const config = activeTables[0]?.beginnerDashboard ?? data.beginnerDashboard;
  const tablesSignature = useMemo(
    () => activeTables.map(t => `${t.id}:${t.storageKey ?? ""}:${t.rowCount}:${t.step?.at ?? 0}`).join("|"),
    [activeTables],
  );
  const checks = quality?.signature === tablesSignature ? quality : undefined;
  const unresolvedCount = checks?.count;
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
      config?.filters,
    ).then(
      res => {
        if (!live) return;
        setLoadError("");
        setAnalysis(res);
      },
      err => {
        if (live) setLoadError(errorText(err));
      },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.id, tablesSignature, relKey, reloadTick, config?.filters]);

  useEffect(() => {
    let live = true;
    void Promise.all(activeTables.map(checkQuality)).then(results => {
      if (!live) return;
      setQuality({
        signature: tablesSignature,
        count: results.reduce((n, q) => n + q.items.filter(i => i.category === "decision" && i.issue.kind !== "missing").length, 0),
        missing: results.reduce((n, q) => n + q.profile.columns.reduce((sum, col) => sum + col.absent, 0), 0),
        duplicates: results.reduce((n, q) => n + q.profile.duplicates, 0),
      });
    }, () => {
      if (live) setQuality({ signature: tablesSignature, count: null, missing: 0, duplicates: 0 });
    });
    return () => { live = false; };
  }, [activeTables, tablesSignature]);

  useEffect(() => {
    if (!analysis || aiState.status !== "ready" || !analysis.insights.length) {
      queueMicrotask(() => setAiNote(undefined));
      return;
    }
    let live = true;
    queueMicrotask(() => { if (live) setAiNote(undefined); });
    const facts = verifiedWorkbookFacts(analysis);
    void requestGroundedReportSummary(facts, analysis.insights[0] ?? "").then(res => {
      if (live && res.source === "local-model") {
        setAiNote({ summary: res.summary, modelId: res.modelId });
      }
    });
    return () => { live = false; };
  }, [analysis, aiState.status]);

  const cleanedSheetsCount = useMemo(
    () => (analysis?.tables ?? activeTables).filter(t => Boolean(t.parentId)).length,
    [analysis?.tables, activeTables],
  );

  const charts = useMemo(() => orderDashboardCharts(analysis?.charts ?? [], config?.chartOrder)
    .filter(chart => !config?.hiddenCharts?.includes(chart.title)), [analysis, config]);

  const report = useMemo(() => {
    if (!analysis) return undefined;
    return buildWorkbookReport(data, analysis, {
      chartStyles: config?.chartStyles,
      charts: includeAllCharts ? charts : charts.slice(0, overviewChartLimit),
      aiSummary: aiNote?.summary,
      cleanedSheetsCount,
      unresolvedIssuesCount: unresolvedCount ?? undefined,
      qualityNote: !checks ? undefined : checks.count === null ? "Worksheet checks could not finish. Review the source before sharing."
        : `Across unfiltered tables, ${checks.missing.toLocaleString()} blank cells and ${checks.duplicates.toLocaleString()} extra identical rows remain.`,
    });
  }, [analysis, data, aiNote?.summary, cleanedSheetsCount, unresolvedCount, checks, charts, config?.chartStyles, includeAllCharts]);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [proof, setProof] = useState<{report: NonNullable<typeof report>; blob: Blob; url: string}>();
  useEffect(() => () => {
    if (proof) URL.revokeObjectURL(proof.url);
  }, [proof]);
  const currentProof = proof?.report === report ? proof : undefined;

  if (loadError || !analysis || !report) {
    return (
      <div className="bn-page">
        <PageHeader
          title={loadError ? "Report unavailable" : "Preparing your report"}
          description="Your original workbook stays in this browser."
        />
        <PendingState
          error={loadError}
          retry={() => { setLoadError(""); setReloadTick(t => t + 1); }}
          busy="Formatting executive report locally…"
        />
      </div>
    );
  }

  const singleTableOnly = activeTables.length > 1 && !canExportWorkbook(data, activeTables);
  const bookLabel = (data.workbookName ?? shortDatasetLabel(data)).replace(/\.[^.]+$/, "");
  const pages = getReportPages(report);
  const todayStr = new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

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

  async function handleDownloadPdf(): Promise<string> {
    if (!report) throw new Error("Report is still loading.");
    const blob = currentProof?.blob ?? await exportReportPdf(data, report, { quality: "high" });
    const filename = `${safeFilePart(bookLabel)}-executive-report.pdf`;
    download(blob, filename);
    return `Downloaded ${filename}.`;
  }

  async function handleDownloadCleaned() {
    const filename = await downloadCleanedWorkbook(data, datasets, { preferCleanedName: cleanedSheetsCount > 0 });
    return `Downloaded ${filename}.`;
  }

  async function handleDownloadOriginal() {
    const filename = await downloadOriginalWorkbook(data, datasets);
    return `Downloaded ${filename}.`;
  }

  return (
    <div className="bn-page report-page">
      <PageHeader
        title="Executive report"
        description="Review the figures and filters before downloading your PDF."
      >
        <button
          type="button"
          className="ws-primary"
          disabled={Boolean(busy) || !checks}
          onClick={() => void runAction("Generating PDF report…", handleDownloadPdf)}
        >
          {busy.startsWith("Generating PDF") ? "Generating PDF…" : !checks ? "Checking worksheets…" : "Download PDF Report"}
        </button>
        <Link className="ws-tool" href="/dashboard">Back to Dashboard</Link>
      </PageHeader>

      <div className="rp-options">
        <button className="ws-tool" type="button" disabled={!!busy || !checks} aria-expanded={!!currentProof}
          onClick={() => {
            if (currentProof) { setProof(undefined); return; }
            void runAction("Preparing PDF preview…", async () => {
              const blob = await exportReportPdf(data, report, { quality: "high" });
              if (mounted.current) setProof({ report, blob, url: URL.createObjectURL(blob) });
              return "";
            });
          }}>
          {currentProof ? "Show readable view" : "Preview PDF pages"}
        </button>
        {charts.length > overviewChartLimit && (
          <label className="bn-check">
            <input type="checkbox" checked={includeAllCharts} disabled={Boolean(busy)}
              onChange={e => setIncludeAllCharts(e.target.checked)} />
            Include all {charts.length} charts instead of the first {overviewChartLimit}
          </label>
        )}
        <details className="rp-excel">
          <summary>Excel downloads</summary>
          <p>{singleTableOnly
            ? "This workbook is large. Only " + shortDatasetLabel(data) + " is available as unfiltered values."
            : "Excel includes unfiltered values. Choose the original for formulas and formatting."}</p>
          <div className="bn-actions">
            <button
              type="button"
              className="ws-tool"
              disabled={Boolean(busy)}
              onClick={() => void runAction("Preparing cleaned Excel…", handleDownloadCleaned)}
            >
              {singleTableOnly ? "Download table (Excel)" : cleanedSheetsCount ? "Download cleaned Excel" : "Download unchanged data (Excel)"}
            </button>
            <button
              type="button"
              className="ws-tool"
              disabled={Boolean(busy)}
              onClick={() => void runAction("Preparing original workbook…", handleDownloadOriginal)}
            >
              Download original workbook
            </button>
          </div>
        </details>
      </div>

      {busy && <p role="status" className="bn-message">{busy}</p>}
      {notice && <p role="status" className="bn-message">{notice}</p>}
      {actionError && <p role="alert" className="bn-message">{actionError}</p>}

      {currentProof ? (
        <div className="rp-proof-wrap">
          <div className="bn-actions rp-proof-bar">
            <a className="ws-tool" href={currentProof.url} target="_blank" rel="noopener noreferrer">
              Open PDF in new tab
            </a>
          </div>
          <iframe title="PDF pages" className="rp-proof" src={currentProof.url} />
        </div>
      ) : <div className="rp-pages" aria-label="Executive PDF preview">
        {pages.map((pg, pageIdx) => (
          <article key={pg.id} className="rp-sheet">
            <div className="rp-accent-bar" aria-hidden="true" />
            <header className="rp-sheet-head">
              <span className="rp-sheet-brand">ANALYST · EXECUTIVE ANALYSIS</span>
              <span className="rp-sheet-meta">{data.workbookName ?? shortDatasetLabel(data)} · {todayStr}</span>
            </header>

            {pageIdx === 0 && (
              <div className="rp-cover-intro">
                <div className="rp-title-row">
                  <h2 className="rp-doc-title">{report.title}</h2>
                  <span className={cleanedSheetsCount > 0 ? "wb-state-pill wb-state-cleaned" : "wb-state-pill"}>
                    {cleanedSheetsCount > 0
                      ? (unresolvedCount === undefined
                          ? "Cleaned (Checking…)"
                          : unresolvedCount === null ? "Cleaned · checks unavailable" : unresolvedCount > 0
                            ? "Cleaned · optional review"
                            : "Cleaned")
                      : "Original (Unchanged)"}
                  </span>
                </div>
                <p className="rp-doc-sub">
                  {analysis.reportingPeriod && `Reporting period: ${analysis.reportingPeriod}`}
                  {aiNote && ` Includes Local AI narrative (${aiNote.modelId ?? "browser model"})`}
                </p>
              </div>
            )}

            {pages.length > 1 && pg.name.toLowerCase() !== (pg.sections[0]?.title ?? "").toLowerCase() && (
              <h3 className="rp-page-name">{pg.name}</h3>
            )}

            <div className="rp-sections">
              {pg.sections.map(sec => {
                if (sec.kind === "narrative") {
                  return (
                    <section key={sec.id} className="rp-section">
                      <h4 className="rp-sec-title">{sec.title}</h4>
                      {sec.text.split("\n\n").map((para, pIdx) => (
                        <p key={pIdx} className={para.startsWith("Local AI summary:") ? "rp-sec-ai" : "rp-sec-text"}>
                          {para.split("\n").map((line, lIdx) => (
                            <span key={lIdx} className="rp-sec-line">{line}</span>
                          ))}
                        </p>
                      ))}
                    </section>
                  );
                }

                if (sec.kind === "table" && sec.result) {
                  const showKpiHighlight = sec.title === "Key business figures" && analysis.kpis.length > 0;
                  return (
                    <section key={sec.id} className="rp-section">
                      <h4 className="rp-sec-title">{sec.title}</h4>
                      {sec.text && <p className="rp-sec-sub">{sec.text}</p>}
                      {showKpiHighlight && (
                        <div className="rp-kpi-grid">
                          {analysis.kpis.map(k => (
                            <div key={k.title} className="rp-kpi-card">
                              <span className="rp-kpi-label">{k.title}</span>
                              <strong className="rp-kpi-value">{k.value}</strong>
                              <span className="rp-kpi-note">{k.note}</span>
                              {k.sourceTable && <span className="rp-kpi-note">{k.sourceTable} · {k.sourceVersion ?? "Original"}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                      {!showKpiHighlight && <div className="rp-table-wrap">
                        <table className="rp-table">
                          <thead>
                            <tr>
                              {sec.result.columns.map(col => <th key={col} scope="col">{col}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {sec.result.rows.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {row.map((val, cIdx) => (
                                  <td key={cIdx}>{val === null || val === "" ? "—" : val}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>}
                    </section>
                  );
                }

                if (sec.result && sec.result.rows.length > 0) {
                  return (
                    <section key={sec.id} className="rp-section">
                      <h4 className="rp-sec-title">{sec.title}</h4>
                      {sec.text && <p className="rp-sec-sub">{sec.text}</p>}
                      <div className="rp-chart-box">
                        <Chart
                          result={sec.result}
                          kind={sec.kind}
                          color={sec.color}
                          smoothLines={false}
                          labels={false}
                        />
                      </div>
                    </section>
                  );
                }

                return null;
              })}
            </div>

            <footer className="rp-sheet-foot">
              <span>Analyst · Processed 100% locally in your browser</span>
              <span>Section {pageIdx + 1} of {pages.length}</span>
            </footer>
          </article>
        ))}
      </div>}
      <div className="bn-actions"><Link className="ws-tool" href="/upload">Start new analysis</Link></div>
    </div>
  );
}
