"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import { useState } from "react";
import type { Dataset, Project } from "@/lib/data/catalog";
import type { Board, BrandTheme } from "@/lib/data/board-types";
import { BUILTIN_BRAND_THEMES, readSafeLocalImage } from "./dashboard-panels";
import {
  BUSINESS_REPORT_TEMPLATES,
  buildBusinessTemplateReport,
  generateAutoReport,
  getReportPages,
  type Report,
} from "@/lib/data/reports";
import { validatePortableReport } from "@/lib/data/report-schema";

export function ReportLibraryDrawer({
  reports,
  activeId,
  report,
  onSelect,
  onSaveSnapshot,
  onRestoreVersion,
  onDuplicate,
  onDelete,
  onUpdateMeta,
  onClose,
}: {
  reports: Report[];
  activeId: string;
  report: Report;
  onSelect: (r: Report) => void;
  onSaveSnapshot: (label: string) => void;
  onRestoreVersion: (versionId: string) => void;
  onDuplicate: (r: Report) => void;
  onDelete: (id: string) => void;
  onUpdateMeta: (id: string, patch: Partial<Report>) => void;
  onClose: () => void;
}) {
  const { confirm } = useWorkspaceDialog();
  const [search, setSearch] = useState("");
  const [snapLabel, setSnapLabel] = useState("");
  const q = search.trim().toLowerCase();
  const filtered = q
    ? reports.filter(
        r =>
          r.title.toLowerCase().includes(q) ||
          (r.folder ?? "").toLowerCase().includes(q) ||
          (r.tags ?? []).some(t => t.toLowerCase().includes(q)),
      )
    : reports;
  const sorted = [...filtered].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite));

  return (
    <section className="rp-drawer ws-no-print" aria-label="Report library">
      <div className="rp-pages-bar">
        <strong>Report Library &amp; Versions ({reports.length})</strong>
        <div className="rp-toolbar-row">
          <input aria-label="Search reports" placeholder="Search title, folder, tag…" value={search} onChange={e => setSearch(e.target.value)} />
          <button type="button" className="ws-tool" onClick={onClose}>Close library</button>
        </div>
      </div>

      <div className="rp-grid-2">
        <div style={{ display: "grid", gap: 6 }}>
          {sorted.map(r => (
            <div key={r.id} className="rp-list-item">
              <div>
                <button type="button" className="ws-tool" style={{ fontWeight: r.id === activeId ? 700 : 500 }} onClick={() => onSelect(r)}>
                  {r.title || "Untitled report"}
                </button>{" "}
                <span className="ws-badge">{getReportPages(r).length} page(s) · {r.sections.length} block(s)</span>
              </div>
              <div className="rp-toolbar-row">
                <button type="button" className="ws-tool" aria-pressed={!!r.favorite} onClick={() => onUpdateMeta(r.id, { favorite: !r.favorite })}>
                  {r.favorite ? "★ Favorited" : "☆ Favorite"}
                </button>
                <input
                  aria-label={`Folder for ${r.title}`}
                  placeholder="Folder"
                  style={{ width: 84 }}
                  value={r.folder ?? ""}
                  onChange={e => onUpdateMeta(r.id, { folder: e.target.value })}
                />
                <input
                  aria-label={`Tags for ${r.title}`}
                  placeholder="tag1, tag2"
                  style={{ width: 92 }}
                  defaultValue={(r.tags ?? []).join(", ")}
                  onBlur={e => onUpdateMeta(r.id, { tags: e.target.value.split(",").map(s => s.trim()).filter(Boolean) })}
                />
                <button type="button" className="ws-tool" onClick={() => onDuplicate(r)}>Duplicate</button>
                <button
                  type="button"
                  className="ws-tool"
                  onClick={async () => {
                    if (await confirm(`Delete saved report "${r.title}"?`, "Delete report", true)) onDelete(r.id);
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
          {!sorted.length && <small>No matching saved reports.</small>}
        </div>

        <div style={{ display: "grid", gap: 8, alignContent: "start" }}>
          <strong>Version History ({(report.versions ?? []).length})</strong>
          <div className="rp-toolbar-row">
            <input aria-label="Snapshot version label" placeholder="e.g. v1 Executive Review" value={snapLabel} onChange={e => setSnapLabel(e.target.value)} />
            <button type="button" className="ws-tool" onClick={() => { onSaveSnapshot(snapLabel.trim() || `Snapshot ${(report.versions?.length ?? 0) + 1}`); setSnapLabel(""); }}>
              Save version snapshot
            </button>
          </div>
          {(report.versions ?? []).map(v => (
            <div key={v.id} className="rp-list-item">
              <span><strong>{v.label}</strong> · {new Date(v.savedAt).toLocaleTimeString()} ({v.sectionsCount} sections)</span>
              <button type="button" className="ws-tool" onClick={() => onRestoreVersion(v.id)}>Restore version</button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ReportTemplatesDrawer({
  data,
  datasets,
  project,
  boards,
  onApplyReport,
  onClose,
}: {
  data: Dataset;
  datasets: Dataset[];
  project?: Project;
  boards: Board[];
  onApplyReport: (r: Report) => void;
  onClose: () => void;
}) {
  const [tplId, setTplId] = useState(BUSINESS_REPORT_TEMPLATES[0].id);
  const [mappings, setMappings] = useState<Record<string, string>>(() => {
    const nums = data.columns.filter(c => /INT|DOUBLE|FLOAT|DECIMAL|REAL/i.test(c.type)).map(c => c.name);
    const dims = data.columns.filter(c => !/INT|DOUBLE|FLOAT|DECIMAL|REAL/i.test(c.type)).map(c => c.name);
    return {
      measure: nums[0] ?? data.columns[0]?.name ?? "",
      target: nums[1] ?? "",
      dimension: dims[0] ?? data.columns[0]?.name ?? "",
    };
  });
  const [selectedBoardId, setSelectedBoardId] = useState(boards[0]?.id ?? "");
  const [previewReport, setPreviewReport] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const tpl = BUSINESS_REPORT_TEMPLATES.find(t => t.id === tplId) ?? BUSINESS_REPORT_TEMPLATES[0];

  async function runAuto(mode: "executive" | "quality" | "statistical" | "comparative") {
    setBusy(true);
    setErr("");
    try {
      const c = new AbortController();
      const rep = await generateAutoReport(data, datasets, project, c.signal, mode);
      setPreviewReport(rep);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function runFromBoard() {
    const b = boards.find(x => x.id === selectedBoardId);
    if (!b) return;
    setBusy(true);
    setErr("");
    try {
      const c = new AbortController();
      const rep = await generateAutoReport(data, datasets, project, c.signal, "executive", b);
      setPreviewReport(rep);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function runTemplate() {
    setBusy(true);
    setErr("");
    try {
      const c = new AbortController();
      const rep = await buildBusinessTemplateReport(data, datasets, tplId, mappings, c.signal);
      setPreviewReport(rep);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rp-drawer ws-no-print" aria-label="Report templates and auto generator">
      <div className="rp-pages-bar">
        <strong>Auto-Report Generator &amp; 10 Business Templates</strong>
        <button type="button" className="ws-tool" onClick={onClose}>Close templates</button>
      </div>

      <div className="rp-grid-2">
        <div style={{ display: "grid", gap: 8, alignContent: "start" }}>
          <strong>Auto-Generate from Dataset or Dashboard</strong>
          <div className="rp-toolbar-row">
            <button type="button" className="ws-tool" disabled={busy} onClick={() => void runAuto("executive")}>Auto Executive Summary</button>
            <button type="button" className="ws-tool" disabled={busy} onClick={() => void runAuto("quality")}>Data Quality Audit</button>
            <button type="button" className="ws-tool" disabled={busy} onClick={() => void runAuto("statistical")}>Statistical Report</button>
            <button type="button" className="ws-tool" disabled={busy} onClick={() => void runAuto("comparative")}>Comparative Variance</button>
          </div>
          {boards.length > 0 && (
            <div className="rp-toolbar-row">
              <select aria-label="Source dashboard" value={selectedBoardId} onChange={e => setSelectedBoardId(e.target.value)}>
                {boards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <button type="button" className="ws-tool" disabled={busy} onClick={() => void runFromBoard()}>Generate from Dashboard</button>
            </div>
          )}
        </div>

        <div style={{ display: "grid", gap: 8 }}>
          <strong>10 Business Report Templates (Field-Mapped)</strong>
          <label>
            Business report domain
            <select aria-label="Business report template" value={tplId} onChange={e => setTplId(e.target.value)}>
              {BUSINESS_REPORT_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          {tpl.requiredRoles.map(role => (
            <label key={role.key}>
              {role.label}{role.optional ? " (optional)" : ""}
              <select
                aria-label={`Map ${role.label}`}
                value={mappings[role.key] ?? ""}
                onChange={e => setMappings(m => ({ ...m, [role.key]: e.target.value }))}
              >
                {role.optional && <option value="">None</option>}
                {data.columns.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </label>
          ))}
          <button type="button" className="ws-primary" disabled={busy} onClick={() => void runTemplate()}>
            Preview templated report
          </button>
        </div>
      </div>

      {err && <p role="alert" className="ws-data-error">{err}</p>}
      {previewReport && (
        <div className="ws-insight">
          <strong>Preview ready: {previewReport.title}</strong> ({previewReport.sections.length} computed sections).{" "}
          <button type="button" className="ws-primary" onClick={() => onApplyReport(previewReport)}>
            Apply generated report
          </button>
        </div>
      )}
    </section>
  );
}

export function ReportAdvancedPanel({
  report,
  brandKits,
  pdfQuality,
  pdfPageRange,
  includeDataInJson,
  onChangeReport,
  onSaveBrandKit,
  onPdfQuality,
  onPdfPageRange,
  onIncludeDataInJson,
  onExportXlsx,
  onExportPng,
  onExportPortableJson,
  onImportPortableJson,
}: {
  report: Report;
  brandKits: BrandTheme[];
  pdfQuality: "standard" | "high";
  pdfPageRange: string;
  includeDataInJson: boolean;
  onChangeReport: (r: Report) => void;
  onSaveBrandKit: (kit: BrandTheme) => void;
  onPdfQuality: (q: "standard" | "high") => void;
  onPdfPageRange: (r: string) => void;
  onIncludeDataInJson: (v: boolean) => void;
  onExportXlsx: () => void;
  onExportPng: () => void;
  onExportPortableJson: () => void;
  onImportPortableJson: (report: Report) => void;
}) {
  const [kitName, setKitName] = useState("");
  const [stagedImport, setStagedImport] = useState<Report>();
  const [importMeta, setImportMeta] = useState("");
  const [err, setErr] = useState("");

  const activeTheme = report.theme ?? BUILTIN_BRAND_THEMES[0];
  const margins = report.margins ?? { top: 15, right: 15, bottom: 18, left: 15 };

  async function stageFile(file?: File) {
    if (!file) return;
    setErr("");
    try {
      const text = await file.text();
      const parsed = validatePortableReport(JSON.parse(text));
      setStagedImport(parsed.report);
      setImportMeta(`${parsed.report.title} (${parsed.report.sections.length} section(s)${parsed.embeddedData ? `, ${parsed.embeddedData.rows.length} embedded rows` : ""})`);
    } catch (e) {
      setStagedImport(undefined);
      setErr(String(e));
    }
  }

  return (
    <details className="ws-no-print">
      <summary>Page setup, branding, advanced exports &amp; portability</summary>
      <div className="rp-grid-2" style={{ paddingTop: 10 }}>
        <fieldset>
          <legend>Page Setup &amp; Typography</legend>
          <label>Page size
            <select aria-label="Page size" value={report.pageSize ?? "a4"} onChange={e => onChangeReport({ ...report, pageSize: e.target.value as Report["pageSize"] })}>
              <option value="a4">A4 (210 × 297 mm)</option>
              <option value="letter">Letter (215.9 × 279.4 mm)</option>
              <option value="custom">Custom dimensions</option>
            </select>
          </label>
          {report.pageSize === "custom" && (
            <>
              <label>Width (mm)<input type="number" min={80} max={600} value={report.customWidthMm ?? 210} onChange={e => onChangeReport({ ...report, customWidthMm: Number(e.target.value) })} /></label>
              <label>Height (mm)<input type="number" min={80} max={900} value={report.customHeightMm ?? 297} onChange={e => onChangeReport({ ...report, customHeightMm: Number(e.target.value) })} /></label>
            </>
          )}
          <label>Orientation
            <select aria-label="Page orientation" value={report.orientation ?? "portrait"} onChange={e => onChangeReport({ ...report, orientation: e.target.value as Report["orientation"] })}>
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </label>
          <label>Margins (mm)<input aria-label="Page margin mm" type="number" min={4} max={50} value={margins.left} onChange={e => { const v = Number(e.target.value); onChangeReport({ ...report, margins: { top: v, right: v, bottom: v + 3, left: v } }); }} /></label>
          <label>Header text<input aria-label="Header text" value={report.headerText ?? ""} placeholder="CLEANLYTICS · LOCAL REPORT" onChange={e => onChangeReport({ ...report, headerText: e.target.value })} /></label>
          <label>Footer text<input aria-label="Footer text" value={report.footerText ?? ""} placeholder="Processed 100% locally" onChange={e => onChangeReport({ ...report, footerText: e.target.value })} /></label>
          <label><input type="checkbox" checked={report.showPageNumbers !== false} onChange={e => onChangeReport({ ...report, showPageNumbers: e.target.checked })} />Show page numbers</label>
        </fieldset>

        <fieldset>
          <legend>Branding &amp; Metadata</legend>
          <label>Theme preset
            <select aria-label="Report theme" value={activeTheme.name} onChange={e => {
              const found = [...BUILTIN_BRAND_THEMES, ...brandKits].find(t => t.name === e.target.value);
              if (found) onChangeReport({ ...report, theme: found });
            }}>
              {[...BUILTIN_BRAND_THEMES, ...brandKits].map(t => <option key={t.id ?? t.name} value={t.name}>{t.name}</option>)}
            </select>
          </label>
          <label>Font family
            <select aria-label="Report font" value={activeTheme.font ?? "inherit"} onChange={e => onChangeReport({ ...report, theme: { ...activeTheme, font: e.target.value as BrandTheme["font"] } })}>
              <option value="inherit">System Default</option>
              <option value="sans-serif">Sans-serif</option>
              <option value="serif">Serif</option>
              <option value="monospace">Monospace</option>
            </select>
          </label>
          <label>Brand / Header title<input value={activeTheme.brandTitle ?? ""} placeholder="Company / Department" onChange={e => onChangeReport({ ...report, theme: { ...activeTheme, brandTitle: e.target.value } })} /></label>
          <label>Local logo (PNG/JPEG/WEBP)
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              void readSafeLocalImage(f).then(url => onChangeReport({ ...report, theme: { ...activeTheme, logoDataUrl: url } })).catch(ex => setErr(String(ex)));
            }} />
          </label>
          <div className="rp-toolbar-row">
            <input placeholder="Brand kit name" value={kitName} onChange={e => setKitName(e.target.value)} />
            <button type="button" className="ws-tool" onClick={() => onSaveBrandKit({ ...activeTheme, id: crypto.randomUUID(), name: kitName.trim() || "Report Kit" })}>Save Brand Kit</button>
          </div>
          <label>Assumptions &amp; Limitations<input value={report.assumptions ?? ""} placeholder="Metrics reflect non-null rows in active dataset" onChange={e => onChangeReport({ ...report, assumptions: e.target.value })} /></label>
        </fieldset>

        <fieldset>
          <legend>Multi-Format Export &amp; Portability</legend>
          <label>PDF chart quality
            <select aria-label="PDF quality" value={pdfQuality} onChange={e => onPdfQuality(e.target.value as "standard" | "high")}>
              <option value="standard">Standard (2× DPI)</option>
              <option value="high">High Resolution (3× DPI)</option>
            </select>
          </label>
          <label>PDF pages<input aria-label="PDF page range" placeholder="all or 1-2,4" value={pdfPageRange} onChange={e => onPdfPageRange(e.target.value)} /></label>
          <div className="rp-toolbar-row">
            <button type="button" className="ws-tool" onClick={onExportXlsx}>Export Multi-Sheet Excel (.xlsx)</button>
            <button type="button" className="ws-tool" onClick={onExportPng}>Export Report PNG</button>
            <button type="button" className="ws-tool" onClick={onExportPortableJson}>Export Portable Report JSON</button>
          </div>
          <label><input type="checkbox" checked={includeDataInJson} onChange={e => onIncludeDataInJson(e.target.checked)} />Include embedded data snapshot (up to 5,000 rows)</label>
          <label>Import Portable Report (.json)
            <input aria-label="Import report JSON" type="file" accept=".json,application/json" onChange={e => { void stageFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {err && <p role="alert" className="ws-data-error">{err}</p>}
          {stagedImport && (
            <div className="ws-insight">
              <span>Ready: <strong>{importMeta}</strong></span>{" "}
              <button type="button" className="ws-primary" onClick={() => { onImportPortableJson(stagedImport); setStagedImport(undefined); }}>
                Confirm import report
              </button>
            </div>
          )}
          <small style={{ color: "var(--soft)" }}>
            Multi-sheet Excel exports structured Summary, Clean Data (frozen headers &amp; auto-filters), Chart Tables, and Lineage sheets cleanly without native binary OOXML charts.
          </small>
        </fieldset>
      </div>
    </details>
  );
}
