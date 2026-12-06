"use client";

import { useWorkspaceDialog } from "./workspace-dialog";
import { ImportState } from "./workspace-state";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDatasets } from "./datasets";
import { editDataset, readDataset, type Dataset } from "@/lib/data/catalog";
import {
  activeReportPage,
  capture,
  freshReport,
  getReportPages,
  refreshLinkedSections,
  resolveReportTokens,
  syncTopSections,
  withActiveReportPage,
  type Report,
  type ReportPage,
  type Section,
} from "@/lib/data/reports";
import { readSafeLocalImage } from "./dashboard-panels";
import { exportReportPdf } from "@/lib/data/pdf";
import { exportChartSectionAsset, exportPortableReportJson, exportReportPng, exportReportWorkbook } from "@/lib/data/report-export";
import { techniqueConfigurations } from "@/lib/data/module7-techniques";
import { download } from "@/lib/data/download";
import { Chart } from "./chart";
import { ExportControls } from "./export-controls";
import { ReportAdvancedPanel, ReportLibraryDrawer, ReportTemplatesDrawer } from "./report-panels";
import "./reports.css";

const DRAFT_KEY_PREFIX = "cleanlytics-report-draft:";

const STRUCTURAL_SOURCES = [
  "Dataset summary",
  "KPI",
  "Recommended chart",
  "Data table",
  "Cleaning summary",
  "Analytical findings",
  "Cover page",
  "Executive summary",
  "Table of contents",
  "Methodology & Assumptions",
  "Data quality & cleaning audit",
  "Comparative actual vs target",
  "Pivot summary",
  "Conclusion",
  "Divider",
  "Page break",
];

export function Reports() {
  const { active } = useDatasets();
  return (
    <>
      <header className="ws-page-head">
        <div>
          <h1>Reports</h1>
          <p>Turn your findings into a report you can preview, save, and export.</p>
        </div>
      </header>
      {active ? <Editor key={active.id} data={active} /> : <ImportState module="reports" message="Build a multi-page report with tables, charts and analysis from your data." action="Import a dataset to create reports" />}
    </>
  );
}

function Editor({ data }: { data: Dataset }) {
  const { confirm, prompt } = useWorkspaceDialog();
  const { datasets, project, updateProject } = useDatasets();
  const [saved, setSaved] = useState<Report[]>([]);
  const [report, setReport] = useState<Report>(() => freshReport(data));
  const [undoStack, setUndoStack] = useState<Report[]>([]);
  const [redoStack, setRedoStack] = useState<Report[]>([]);
  const [dirty, setDirty] = useState(false);
  const [record, setRecord] = useState<Dataset>();
  const [source, setSource] = useState("Dataset summary");
  const [preview, setPreview] = useState(false);
  const [drawer, setDrawer] = useState<"" | "library" | "templates">("");
  const [pdfQuality, setPdfQuality] = useState<"standard" | "high">("standard");
  const [pdfPageRange, setPdfPageRange] = useState("all");
  const [includeDataInJson, setIncludeDataInJson] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    let live = true;
    readDataset(data.id)
      .then(d => {
        if (!live || !d) return;
        setRecord(d);
        setSaved(d.reports ?? []);
        let draftRestored: Report | undefined;
        try {
          const rawDraft = window.localStorage.getItem(DRAFT_KEY_PREFIX + data.id);
          if (rawDraft) draftRestored = JSON.parse(rawDraft) as Report;
        } catch {
          // Ignore malformed draft cache
        }
        if (draftRestored?.id) {
          setReport(draftRestored);
          setDirty(true);
        } else if (d.reports?.length) {
          setReport(d.reports[d.reports.length - 1]);
        }
      })
      .catch(e => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
      abort.current?.abort();
    };
  }, [data.id]);

  const pages = useMemo(() => getReportPages(report), [report]);
  const curPage = useMemo(() => activeReportPage(report), [report]);

  function change(next: Report, recordHistory = true) {
    if (recordHistory) {
      setUndoStack(prev => [...prev.slice(-19), report]);
      setRedoStack([]);
    }
    setReport(next);
    setDirty(true);
    try {
      window.localStorage.setItem(DRAFT_KEY_PREFIX + data.id, JSON.stringify(next));
    } catch {
      // Best-effort draft autosave
    }
  }

  function clearDraftStorage() {
    try {
      window.localStorage.removeItem(DRAFT_KEY_PREFIX + data.id);
    } catch {
      // Ignore
    }
  }

  function undo() {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    setUndoStack(s => s.slice(0, -1));
    setRedoStack(s => [...s.slice(-19), report]);
    setReport(prev);
    setDirty(true);
  }

  function redo() {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setRedoStack(s => s.slice(0, -1));
    setUndoStack(s => [...s.slice(-19), report]);
    setReport(next);
    setDirty(true);
  }

  function section(id: string, patch: Partial<Section>) {
    change(withActiveReportPage(report, p => ({ ...p, sections: p.sections.map(s => (s.id === id ? { ...s, ...patch } : s)) })));
  }

  function move(i: number, delta: number) {
    const arr = curPage.sections.slice();
    if (i + delta < 0 || i + delta >= arr.length) return;
    [arr[i], arr[i + delta]] = [arr[i + delta], arr[i]];
    change(withActiveReportPage(report, p => ({ ...p, sections: arr })));
  }

  function reorderDrop(toIdx: number) {
    if (dragIdx === null || dragIdx === toIdx) return;
    const arr = curPage.sections.slice();
    const [moved] = arr.splice(dragIdx, 1);
    arr.splice(toIdx, 0, moved);
    setDragIdx(null);
    change(withActiveReportPage(report, p => ({ ...p, sections: arr })));
  }

  async function open(r: Report) {
    if (!dirty || await confirm("The unsaved edits to this report will be lost.", "Discard edits", true)) {
      setReport(r);
      setDirty(false);
      clearDraftStorage();
    }
  }

  async function save() {
    try {
      if (!report.title.trim()) throw new Error("Enter a report title.");
      const normalized = syncTopSections(report, pages, curPage.id);
      const d = await editDataset(data.id, r => ({ reports: [...(r.reports ?? []).filter(x => x.id !== normalized.id), normalized] }));
      setSaved(d.reports!);
      setReport(normalized);
      setDirty(false);
      clearDraftStorage();
      setError("");
      setNotice("Report saved locally.");
    } catch (e) {
      setError(String(e));
    }
  }

  async function add() {
    setError("");
    setNotice("");
    setBusy("Preparing section…");
    const c = new AbortController();
    abort.current = c;
    try {
      const s = await capture(data, datasets, source, c.signal, project, true);
      change(withActiveReportPage(report, p => ({ ...p, sections: [...p.sections, s] })));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function refreshAllLinked() {
    setError("");
    setBusy("Refreshing linked report elements…");
    const c = new AbortController();
    abort.current = c;
    try {
      const updated = await refreshLinkedSections(data, datasets, report, c.signal, project);
      change(updated);
      setNotice("All linked report sections refreshed from latest local data.");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function refreshOneSection(sec: Section) {
    if (!sec.sourceRef) return;
    setBusy("Refreshing element…");
    const c = new AbortController();
    abort.current = c;
    try {
      const fresh = await capture(data, datasets, sec.sourceRef, c.signal, project, true);
      section(sec.id, { result: fresh.result, text: fresh.text || sec.text, refreshedAt: Date.now() });
      setNotice(`Refreshed "${sec.title}".`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function downloadPdf() {
    setError("");
    setBusy("Rendering multi-page PDF…");
    try {
      const blob = await exportReportPdf(data, report, { quality: pdfQuality, pageRange: pdfPageRange });
      download(blob, `${report.title.trim() || data.name.replace(/\.[^.]+$/, "")}.pdf`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function exportXlsx() {
    setError("");
    setBusy("Building multi-sheet Excel workbook…");
    const c = new AbortController();
    abort.current = c;
    try {
      const blob = await exportReportWorkbook(data, datasets, report, c.signal, setBusy);
      download(blob, `${report.title.trim() || "report"}.xlsx`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function exportPng() {
    setError("");
    setBusy("Generating report PNG…");
    try {
      const blob = await exportReportPng(data, report);
      download(blob, `${report.title.trim() || "report"}.png`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function exportJson() {
    setError("");
    try {
      const blob = await exportPortableReportJson(data, report, includeDataInJson);
      download(blob, `${report.title.trim() || "report"}.cleanlytics-report.json`);
    } catch (e) {
      setError(String(e));
    }
  }

  const techList = techniqueConfigurations(data);
  const vizList = project?.visualizations?.items ?? [];

  return (
    <div
      className="ws-controls rp-shell"
      style={{
        fontFamily: report.theme?.font === "serif" ? "Georgia, serif" : report.theme?.font === "monospace" ? "monospace" : undefined,
      }}
    >
      <div className="db-topbar ws-no-print" aria-label={`Report controls for ${data.name}`}>
        <div className="db-group">
          <span className="ws-badge">{data.name}</span>
          <label style={{ fontSize: ".8rem" }}>
            Saved reports
            <select
              disabled={!!busy || !record}
              value={saved.some(r => r.id === report.id) ? report.id : ""}
              onChange={e => {
                const r = saved.find(x => x.id === e.target.value);
                if (r) open(r);
              }}
            >
              <option value="">Draft</option>
              {saved.map(r => (
                <option key={r.id} value={r.id}>{r.title}</option>
              ))}
            </select>
          </label>
          <button className="ws-tool" disabled={!!busy || !record} onClick={() => open(freshReport(data))}>New report</button>
          <button className="ws-primary" disabled={!!busy || !record} onClick={() => void save()}>Save report</button>
          <button className="ws-tool" type="button" disabled={!!busy || !record || !undoStack.length} onClick={undo}>Undo</button>
          <button className="ws-tool" type="button" disabled={!!busy || !record || !redoStack.length} onClick={redo}>Redo</button>
        </div>
        <div className="db-group">
          <button className="ws-tool" type="button" disabled={!!busy || !record} onClick={() => setDrawer(d => (d === "templates" ? "" : "templates"))}>Templates &amp; Auto</button>
          <button className="ws-tool" type="button" disabled={!!busy || !record} onClick={() => setDrawer(d => (d === "library" ? "" : "library"))}>Library &amp; Versions</button>
          <button className="ws-tool" disabled={!!busy || !record} onClick={() => setPreview(!preview)}>{preview ? "Edit report" : "Print preview"}</button>
          <button className="ws-primary" disabled={!!busy || !record} onClick={() => void downloadPdf()}>Download PDF</button>
          <button className="ws-tool" disabled={!!busy || !record} onClick={() => window.print()}>Print / Save PDF</button>
          {!preview && <a className="ws-tool rp-setup-link" href="#report-setup">Report setup</a>}
          {dirty && <span className="ws-badge ws-badge-warn">Unsaved edits</span>}
        </div>
      </div>

      {drawer === "library" && (
        <ReportLibraryDrawer
          reports={saved}
          activeId={report.id}
          report={report}
          onSelect={async r => { await open(r); setDrawer(""); }}
          onSaveSnapshot={label => {
            const snap = { id: crypto.randomUUID(), label, savedAt: Date.now(), sectionsCount: report.sections.length, snapshotSections: report.sections };
            const next = { ...report, versions: [snap, ...(report.versions ?? [])].slice(0, 20) };
            change(next);
            void editDataset(data.id, r => ({ reports: [...(r.reports ?? []).filter(x => x.id !== next.id), next] })).then(d => setSaved(d.reports!));
            setNotice(`Saved version snapshot "${label}".`);
          }}
          onRestoreVersion={vid => {
            const found = report.versions?.find(v => v.id === vid);
            if (!found) return;
            const restoredPage: ReportPage = { id: curPage.id, name: curPage.name, sections: found.snapshotSections };
            change(syncTopSections(report, [restoredPage, ...pages.filter(p => p.id !== curPage.id)], curPage.id));
            setNotice(`Restored snapshot "${found.label}".`);
          }}
          onDuplicate={src => {
            const copy = { ...src, id: crypto.randomUUID(), title: `${src.title} Copy` };
            void editDataset(data.id, r => ({ reports: [...(r.reports ?? []), copy] })).then(d => { setSaved(d.reports!); open(copy); });
          }}
          onDelete={id => {
            void editDataset(data.id, r => ({ reports: (r.reports ?? []).filter(x => x.id !== id) })).then(d => setSaved(d.reports!));
          }}
          onUpdateMeta={(id, patch) => {
            void editDataset(data.id, r => ({ reports: (r.reports ?? []).map(x => (x.id === id ? { ...x, ...patch } : x)) })).then(d => setSaved(d.reports!));
          }}
          onClose={() => setDrawer("")}
        />
      )}

      {drawer === "templates" && (
        <ReportTemplatesDrawer
          data={data}
          datasets={datasets}
          project={project}
          boards={record?.boards?.items ?? []}
          onApplyReport={rep => {
            change(rep);
            setDrawer("");
            setNotice(`Generated report "${rep.title}". Review and Save when ready.`);
          }}
          onClose={() => setDrawer("")}
        />
      )}

      {!preview && (
        <div className="rp-pages-bar ws-no-print" role="tablist" aria-label="Report pages">
          <div className="rp-toolbar-row">
            {pages.map((p, pIdx) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={p.id === curPage.id}
                className="ws-tool"
                style={{ fontWeight: p.id === curPage.id ? 700 : 400 }}
                onClick={() => change(syncTopSections(report, pages, p.id), false)}
              >
                {pIdx + 1}. {p.name} ({p.sections.length})
              </button>
            ))}
            <button
              type="button"
              className="ws-tool"
              onClick={() => {
                const newPg: ReportPage = { id: crypto.randomUUID(), name: `Page ${pages.length + 1}`, sections: [] };
                change(syncTopSections(report, [...pages, newPg], newPg.id));
              }}
            >
              + Page
            </button>
          </div>
          <div className="rp-toolbar-row">
            <button
              type="button"
              className="ws-tool"
              onClick={async () => {
                const nextName = (await prompt("Rename page", curPage.name))?.trim();
                if (nextName) change(withActiveReportPage(report, p => ({ ...p, name: nextName })));
              }}
            >
              Rename page
            </button>
            {pages.length > 1 && (
              <button
                type="button"
                className="ws-tool"
                onClick={() => {
                  const rem = pages.filter(p => p.id !== curPage.id);
                  change(syncTopSections(report, rem, rem[0].id));
                }}
              >
                Delete page
              </button>
            )}
          </div>
        </div>
      )}

      {busy && (
        <p role="status">
          {busy} <button onClick={() => abort.current?.abort()}>Cancel</button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      <div className="rp-workbench" data-preview={preview}>
      <article className="ws-report" style={{ background: report.theme?.background, color: report.theme?.text }}>
        {(report.headerText || report.theme?.brandTitle || report.theme?.logoDataUrl) && (
          <div className="rp-page-meta">
            <span>{report.theme?.logoDataUrl ? "● " : ""}{report.headerText || report.theme?.brandTitle || "CLEANLYTICS"}</span>
            <span>{report.reportingPeriod ?? ""}</span>
          </div>
        )}
        <header>
          <small>{data.name} · {report.freshnessNote ?? `${data.rowCount.toLocaleString()} rows`}</small>
          <h2>{resolveReportTokens(report.title, data)}</h2>
          <p>{resolveReportTokens(report.description, data)}</p>
        </header>

        {!preview && curPage.sections.length === 0 && (
          <div className="ws-chart-state ws-no-print">
            <h3>This page has no sections yet</h3>
            <p>Add a dataset summary, a chart, or your own text to start the report.</p>
            <a href="#report-setup">Choose a section source</a>
          </div>
        )}
        <div className="ws-report-sections" data-layout={report.layout}>
          {curPage.sections.map((s, i) => (
            <section
              key={s.id}
              draggable={!preview}
              onDragStart={() => setDragIdx(i)}
              onDragOver={e => e.preventDefault()}
              onDrop={() => reorderDrop(i)}
              className={s.width === "half" ? "rp-section-half" : "rp-section-full"}
              style={{ textAlign: s.align ?? "left" }}
            >
              {s.kind === "divider" ? (
                <hr className="rp-divider" />
              ) : s.kind === "page_break" ? (
                <div className="rp-page-break">Manual Page Break</div>
              ) : (
                <>
                  <div className={s.kind === "cover" ? "rp-cover" : undefined}>
                    <h3>{resolveReportTokens(s.title, data)}</h3>
                    <p>{resolveReportTokens(s.text, data)}</p>
                  </div>
                  {s.kind === "toc" && (
                    <ol>
                      {pages.flatMap(pg => pg.sections.filter(x => x.kind !== "toc" && x.title).map(x => <li key={x.id}>{x.title}</li>))}
                    </ol>
                  )}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.imageDataUrl && <img src={s.imageDataUrl} alt={s.title || "Report image"} style={{ maxWidth: "100%", maxHeight: 280, borderRadius: 6 }} />}
                  {s.result && (
                    <Chart
                      kind={s.kind === "executive_summary" || s.kind === "pivot" || s.kind === "audit" ? (s.kind === "pivot" || s.kind === "audit" ? "table" : "bar") : s.kind}
                      result={s.result}
                      color={s.color ?? report.theme?.palette?.[0]}
                      labels={s.labels}
                    />
                  )}
                </>
              )}

              {!preview && (
                <details className="ws-no-print">
                  <summary>
                    Edit section {s.linked ? "(Linked)" : "(Independent)"}
                  </summary>
                  <fieldset disabled={!!busy}>
                    <label>
                      Section title
                      <input value={s.title} onChange={e => section(s.id, { title: e.target.value })} />
                    </label>
                    <label>
                      Section text
                      <textarea value={s.text} onChange={e => section(s.id, { text: e.target.value })} />
                    </label>
                    <label>
                      Width
                      <select value={s.width ?? "full"} onChange={e => section(s.id, { width: e.target.value as "full" | "half" })}>
                        <option value="full">Full width</option>
                        <option value="half">Half width</option>
                      </select>
                    </label>
                    <label>
                      Attach image
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void readSafeLocalImage(f).then(url => section(s.id, { imageDataUrl: url })).catch(ex => setError(String(ex)));
                      }} />
                    </label>
                    {s.sourceRef && (
                      <label>
                        <input type="checkbox" checked={!!s.linked} onChange={e => section(s.id, { linked: e.target.checked })} />
                        Linked to source
                      </label>
                    )}
                    <label>
                      <input type="checkbox" checked={!!s.pageBreakAfter} onChange={e => section(s.id, { pageBreakAfter: e.target.checked })} />
                      Page break after
                    </label>
                    {s.linked && s.sourceRef && (
                      <button type="button" onClick={() => void refreshOneSection(s)}>Refresh section</button>
                    )}
                    {s.result && !["kpi", "table", "audit", "pivot"].includes(s.kind) && (
                      <>
                        <button type="button" onClick={() => void exportChartSectionAsset(s.result!, s.kind, "png", s.color, s.labels).then(b => download(b, `${s.title || "chart"}.png`))}>PNG</button>
                        <button type="button" onClick={() => void exportChartSectionAsset(s.result!, s.kind, "jpeg", s.color, s.labels).then(b => download(b, `${s.title || "chart"}.jpg`))}>JPEG</button>
                        <button type="button" onClick={() => void exportChartSectionAsset(s.result!, s.kind, "svg", s.color, s.labels).then(b => download(b, `${s.title || "chart"}.svg`))}>SVG</button>
                      </>
                    )}
                    <button disabled={!i} onClick={() => move(i, -1)}>Move up</button>
                    <button disabled={i === curPage.sections.length - 1} onClick={() => move(i, 1)}>Move down</button>
                    <button type="button" onClick={() => change(withActiveReportPage(report, p => ({ ...p, sections: [...p.sections, { ...s, id: crypto.randomUUID(), title: `${s.title} copy` }] })))}>
                      Duplicate
                    </button>
                    <button onClick={() => change(withActiveReportPage(report, p => ({ ...p, sections: p.sections.filter(x => x.id !== s.id) })))}>
                      Remove section
                    </button>
                  </fieldset>
                </details>
              )}
            </section>
          ))}
        </div>

        {(report.assumptions || report.footerText || report.showPageNumbers !== false) && (
          <footer className="rp-page-meta" style={{ borderTop: "1px solid var(--line)", borderBottom: 0, marginTop: 12 }}>
            <span>{report.footerText || report.assumptions || "Cleanlytics · Processed locally in your browser"}</span>
            {report.showPageNumbers !== false && <span>Page {pages.findIndex(p => p.id === curPage.id) + 1} of {pages.length}</span>}
          </footer>
        )}
      </article>
      {!preview && <aside className="rp-inspector ws-no-print" id="report-setup" aria-label="Report setup" tabIndex={-1}>
      {!preview && (
        <fieldset className="ws-no-print" disabled={!!busy || !record}>
          <legend>Report settings</legend>
          <label>
            Report title
            <input value={report.title} onChange={e => change({ ...report, title: e.target.value })} />
          </label>
          <label>
            Description
            <input value={report.description} onChange={e => change({ ...report, description: e.target.value })} />
          </label>
          <label>
            Layout
            <select value={report.layout} onChange={e => change({ ...report, layout: e.target.value as Report["layout"] })}>
              <option value="single">Single column</option>
              <option value="columns">Two columns</option>
            </select>
          </label>
          <label>
            Section source
            <select aria-label="Section source" value={source} onChange={e => setSource(e.target.value)}>
              {STRUCTURAL_SOURCES.map(v => <option key={v}>{v}</option>)}
              {record?.queries?.saved.map(q => <option key={q.id} value={`query:${q.id}`}>Query · {q.name}</option>)}
              {vizList.map(v => <option key={v.id} value={`viz:${v.id}`}>Visual · {v.config.title}</option>)}
              {techList.map(t => <option key={t.name} value={`technique:${t.name}`}>Analytics · {t.name}</option>)}
              {record?.boards?.items.flatMap(b =>
                b.widgets.map(w => <option key={w.id} value={`widget:${w.id}`}>{b.name} · {w.title || w.mapping.kind}</option>),
              )}
            </select>
          </label>
          <button onClick={() => void add()}>Add section</button>
          <button type="button" onClick={() => void refreshAllLinked()}>Refresh linked</button>
        </fieldset>
      )}

      {!preview && (
        <ReportAdvancedPanel
          report={report}
          brandKits={project?.reportBrandKits ?? []}
          pdfQuality={pdfQuality}
          pdfPageRange={pdfPageRange}
          includeDataInJson={includeDataInJson}
          onChangeReport={r => change(r)}
          onSaveBrandKit={kit => {
            if (project?.id) {
              void updateProject(p => ({ reportBrandKits: [...(p.reportBrandKits ?? []).filter(k => k.name !== kit.name), kit] }));
              setNotice(`Saved brand kit "${kit.name}".`);
            }
          }}
          onPdfQuality={setPdfQuality}
          onPdfPageRange={setPdfPageRange}
          onIncludeDataInJson={setIncludeDataInJson}
          onExportXlsx={() => void exportXlsx()}
          onExportPng={() => void exportPng()}
          onExportPortableJson={() => void exportJson()}
          onImportPortableJson={imported => {
            change({ ...imported, id: crypto.randomUUID(), sourceDeps: [{ datasetId: data.id, version: data.storageKey ?? data.id }] });
            setNotice(`Imported portable report "${imported.title}".`);
          }}
        />
      )}

        <ExportControls data={data} />
      </aside>}
      </div>
    </div>
  );
}
