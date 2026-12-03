"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import { useState } from "react";
import type { Dataset, Project, SavedQuery } from "@/lib/data/catalog";
import type {
  Board,
  BrandTheme,
  DashboardBookmark,
  DashboardSnapshot,
  StorySlide,
  Widget,
  WidgetKind,
} from "@/lib/data/board-types";
import {
  BUSINESS_TEMPLATES,
  buildBusinessTemplateBoard,
  generateSmartDashboard,
  inspectDashboard,
  suggestTemplateMappings,
  type SmartDashboardPlan,
  type WidgetExecutionOutput,
} from "@/lib/data/dashboard-engine";
import { safeImageDataUrlSchema, validatePortableDashboard } from "@/lib/data/dashboard-schema";
import { getBoardPages } from "@/lib/data/boards";
import { techniqueConfigurations } from "@/lib/data/module7-techniques";
import { chartKinds, charts, type VizFilter } from "@/lib/data/visualization-config";
import { VisualizationFilters } from "./visualization-fields";

export const BUILTIN_BRAND_THEMES: BrandTheme[] = [
  { id: "cleanlytics", name: "Cleanlytics Adaptive", palette: ["#5b92dd", "#ff4700", "#47a8a2", "#9179d6", "#dca84f", "#12b76a"], font: "inherit", radius: 12 },
  { id: "executive", name: "Executive Slate", palette: ["#26527f", "#16775d", "#b9771f", "#536d95", "#7b5784", "#676f7c"], font: "sans-serif", radius: 12 },
  { id: "dark-slate", name: "Dark Obsidian", palette: ["#5b92dd", "#ff5e1f", "#47a8a2", "#9179d6", "#dca84f", "#32d583"], background: "#0f0e0c", surface: "#141414", text: "#fafaf9", font: "sans-serif", radius: 12 },
  { id: "colorblind", name: "Colorblind Safe", palette: ["#0072b2", "#d55e00", "#009e73", "#cc79a7", "#e69f00", "#56b4e9"], font: "inherit", radius: 10 },
];

export async function readSafeLocalImage(file: File): Promise<string> {
  if (file.size > 1_000_000) throw new Error("Choose an image under 1 MB.");
  const dataUrl = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error("Could not read image file."));
    r.readAsDataURL(file);
  });
  const check = safeImageDataUrlSchema.safeParse(dataUrl);
  if (!check.success) throw new Error(check.error.issues[0]?.message || "Unsupported image format.");
  return check.data;
}

export function DashboardLibraryDrawer({
  boards,
  activeId,
  onSelect,
  onCreate,
  onRename,
  onDuplicate,
  onDelete,
  onUpdateMeta,
  onClose,
}: {
  boards: Board[];
  activeId: string;
  onSelect: (id: string) => void;
  onCreate: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdateMeta: (id: string, patch: Partial<Board>) => void;
  onClose: () => void;
}) {
  const { prompt, confirm } = useWorkspaceDialog();
  const [search, setSearch] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [newName, setNewName] = useState("");

  const filtered = boards.filter(b => {
    if (favOnly && !b.favorite) return false;
    const hay = `${b.name} ${b.folder ?? ""} ${(b.tags ?? []).join(" ")}`.toLowerCase();
    return hay.includes(search.toLowerCase());
  });

  return (
    <section className="db-drawer" aria-label="Dashboard library">
      <div className="db-group" style={{ justifyContent: "space-between" }}>
        <strong>Dashboard Library ({boards.length})</strong>
        <button className="ws-tool" onClick={onClose}>Close library</button>
      </div>
      <div className="db-group">
        <input aria-label="Search dashboards" type="search" placeholder="Search title, folder, tags…" value={search} onChange={e => setSearch(e.target.value)} />
        <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: ".82rem" }}>
          <input type="checkbox" checked={favOnly} onChange={e => setFavOnly(e.target.checked)} /> Favorites only
        </label>
        <input placeholder="New dashboard name" value={newName} onChange={e => setNewName(e.target.value)} />
        <button className="ws-primary" onClick={() => { onCreate(newName.trim() || `Dashboard ${boards.length + 1}`); setNewName(""); }}>+ Create</button>
      </div>
      <div className="db-list">
        {filtered.map(b => {
          const pages = getBoardPages(b);
          const widgetCount = pages.reduce((s, p) => s + p.widgets.length, 0);
          return (
            <div key={b.id} className="db-list-item">
              <div>
                <button className="ws-tool" style={{ fontWeight: b.id === activeId ? 700 : 500 }} onClick={() => onSelect(b.id)}>
                  {b.name}
                </button>{" "}
                <span className="ws-badge">{pages.length} page(s) · {widgetCount} widget(s)</span>
                {b.folder && <span className="ws-badge" style={{ marginLeft: 4 }}>{b.folder}</span>}
              </div>
              <div className="db-group">
                <button className="ws-tool" aria-pressed={Boolean(b.favorite)} onClick={() => onUpdateMeta(b.id, { favorite: !b.favorite })}>
                  {b.favorite ? "★ Favorited" : "☆ Favorite"}
                </button>
                <input
                  aria-label={`Folder for ${b.name}`}
                  placeholder="Folder"
                  style={{ width: 84 }}
                  value={b.folder ?? ""}
                  onChange={e => onUpdateMeta(b.id, { folder: e.target.value })}
                />
                <input
                  aria-label={`Tags for ${b.name}`}
                  placeholder="tag1, tag2"
                  style={{ width: 96 }}
                  defaultValue={(b.tags ?? []).join(", ")}
                  onBlur={e => onUpdateMeta(b.id, { tags: e.target.value.split(",").map(s => s.trim()).filter(Boolean) })}
                />
                <button className="ws-tool" onClick={async () => {
                  const next = (await prompt("Rename dashboard", b.name))?.trim();
                  if (next) onRename(b.id, next);
                }}>Rename</button>
                <button className="ws-tool" onClick={() => onDuplicate(b.id)}>Duplicate</button>
                <button className="ws-tool" onClick={async () => {
                  if (await confirm(`Delete dashboard "${b.name}"?`, "Delete dashboard", true)) onDelete(b.id);
                }}>Delete</button>
              </div>
            </div>
          );
        })}
        {!filtered.length && <p style={{ color: "var(--soft)", fontSize: ".84rem" }}>No matching dashboards.</p>}
      </div>
    </section>
  );
}

export function SmartGeneratorAndTemplatesDrawer({
  data,
  onCreateBoard,
  onClose,
}: {
  data: Dataset;
  onCreateBoard: (board: Board) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"smart" | "template">("smart");
  const [smartPlan, setSmartPlan] = useState<SmartDashboardPlan>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tplId, setTplId] = useState(BUSINESS_TEMPLATES[0].id);
  const [mappings, setMappings] = useState<Record<string, string>>(() => suggestTemplateMappings(data, BUSINESS_TEMPLATES[0].id));

  const spec = BUSINESS_TEMPLATES.find(t => t.id === tplId) ?? BUSINESS_TEMPLATES[0];

  async function runGenerator() {
    setBusy(true); setError("");
    try {
      setSmartPlan(await generateSmartDashboard(data));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function applyMappedTemplate() {
    setError("");
    try {
      const board = buildBusinessTemplateBoard(data, tplId, mappings);
      onCreateBoard(board);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section className="db-drawer" aria-label="Smart generator and business templates">
      <div className="db-group" style={{ justifyContent: "space-between" }}>
        <div className="db-group" role="tablist" aria-label="Generator or template mode">
          <button role="tab" className="ws-tab" aria-selected={mode === "smart"} onClick={() => setMode("smart")}>Smart Dashboard Generator</button>
          <button role="tab" className="ws-tab" aria-selected={mode === "template"} onClick={() => setMode("template")}>10 Business Templates</button>
        </div>
        <button className="ws-tool" onClick={onClose}>Close</button>
      </div>
      {error && <p className="ws-data-error" role="alert">{error}</p>}

      {mode === "smart" ? (
        <div style={{ display: "grid", gap: 8 }}>
          <p style={{ margin: 0, fontSize: ".85rem", color: "var(--soft)" }}>
            Analyzes {data.name} columns &amp; distinct cardinalities in DuckDB deterministically to propose KPIs, slicers, charts, and auto-insights.
          </p>
          <div className="db-group">
            <button className="ws-primary" disabled={busy} onClick={() => void runGenerator()}>
              {busy ? "Analyzing schema…" : "Analyze & preview Smart Dashboard"}
            </button>
          </div>
          {smartPlan && (
            <div className="ws-insight">
              <strong>Preview: {smartPlan.board.name}</strong>
              <ul style={{ margin: "6px 0", paddingLeft: 18 }}>
                {smartPlan.summary.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
              {smartPlan.warnings.map((w, i) => <p key={i} className="ws-badge ws-badge-warn">{w}</p>)}
              <button className="ws-primary" style={{ marginTop: 8 }} onClick={() => { onCreateBoard(smartPlan.board); onClose(); }}>
                Save Smart Dashboard
              </button>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          <label>Domain template{" "}
            <select aria-label="Business domain template" value={tplId} onChange={e => {
              setTplId(e.target.value);
              setMappings(suggestTemplateMappings(data, e.target.value));
              setError("");
            }}>
              {BUSINESS_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.domain} — {t.title}</option>)}
            </select>
          </label>
          <p style={{ margin: 0, fontSize: ".84rem", color: "var(--soft)" }}>{spec.description}</p>
          <div className="db-group">
            {spec.roles.map(r => (
              <label key={r.key} style={{ display: "grid", gap: 4, fontSize: ".82rem" }}>
                <span>{r.label}{r.required ? " *" : ""}</span>
                <select aria-label={`Map ${r.label}`} value={mappings[r.key] ?? ""} onChange={e => setMappings(m => ({ ...m, [r.key]: e.target.value }))}>
                  <option value="">{r.required ? "Select column…" : "None"}</option>
                  {data.columns.map(c => <option key={c.name} value={c.name}>{c.name} ({c.type})</option>)}
                </select>
              </label>
            ))}
          </div>
          <div>
            <button className="ws-primary" onClick={applyMappedTemplate}>Confirm mapping &amp; create dashboard</button>
          </div>
        </div>
      )}
    </section>
  );
}

export function BrandThemePanel({
  board,
  brandKits,
  onUpdateBoard,
  onSaveBrandKit,
}: {
  board: Board;
  brandKits: BrandTheme[];
  onUpdateBoard: (patch: Partial<Board>) => void;
  onSaveBrandKit: (kit: BrandTheme) => void;
}) {
  const activeTheme = board.theme ?? BUILTIN_BRAND_THEMES[0];
  const [kitName, setKitName] = useState(activeTheme.name);
  const [err, setErr] = useState("");

  function patchTheme(patch: Partial<BrandTheme>) {
    onUpdateBoard({ theme: { ...activeTheme, ...patch } });
  }

  return (
    <details>
      <summary>Themes &amp; Brand Kits</summary>
      <div style={{ display: "grid", gap: 8, paddingTop: 8 }}>
        <label>Preset theme
          <select aria-label="Dashboard theme preset" value={activeTheme.name} onChange={e => {
            const found = [...BUILTIN_BRAND_THEMES, ...brandKits].find(t => t.name === e.target.value);
            if (found) onUpdateBoard({ theme: found });
          }}>
            {[...BUILTIN_BRAND_THEMES, ...brandKits].map(t => <option key={t.id ?? t.name} value={t.name}>{t.name}</option>)}
          </select>
        </label>
        <div className="db-swatches" aria-label="Theme palette colors">
          {activeTheme.palette.map((c, idx) => (
            <input key={idx} type="color" aria-label={`Palette color ${idx + 1}`} value={c} onChange={e => {
              const next = activeTheme.palette.map((x, i) => i === idx ? e.target.value : x);
              patchTheme({ palette: next });
            }} />
          ))}
        </div>
        <div className="db-group">
          <label>Canvas bg<input type="color" value={activeTheme.background || "#f8f9fc"} onChange={e => patchTheme({ background: e.target.value })} /></label>
          <label>Text<input type="color" value={activeTheme.text || "#172038"} onChange={e => patchTheme({ text: e.target.value })} /></label>
          <label>Font
            <select value={activeTheme.font ?? "inherit"} onChange={e => patchTheme({ font: e.target.value as BrandTheme["font"] })}>
              <option value="inherit">Default</option><option value="sans-serif">Sans-serif</option><option value="serif">Serif</option><option value="monospace">Monospace</option>
            </select>
          </label>
        </div>
        <label>Header brand title<input placeholder="Company / Department" value={activeTheme.brandTitle ?? ""} onChange={e => patchTheme({ brandTitle: e.target.value })} /></label>
        <label>Local logo (PNG/JPEG/WEBP)
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            void readSafeLocalImage(f).then(url => { setErr(""); patchTheme({ logoDataUrl: url }); }).catch(ex => setErr(String(ex)));
          }} />
        </label>
        <div className="db-group">
          <input placeholder="Brand kit name" value={kitName} onChange={e => setKitName(e.target.value)} />
          <button className="ws-tool" onClick={() => onSaveBrandKit({ ...activeTheme, id: crypto.randomUUID(), name: kitName.trim() || "Custom Kit" })}>Save Brand Kit</button>
        </div>
        {err && <p className="ws-data-error" role="alert">{err}</p>}
      </div>
    </details>
  );
}

export function BookmarksAndStoryDrawer({
  board,
  activePageId,
  onSaveBookmark,
  onApplyBookmark,
  onDeleteBookmark,
  onAddStorySlide,
  onRemoveStorySlide,
  onStartStory,
  onClose,
}: {
  board: Board;
  activePageId: string;
  onSaveBookmark: (name: string) => void;
  onApplyBookmark: (bm: DashboardBookmark) => void;
  onDeleteBookmark: (id: string) => void;
  onAddStorySlide: (slide: Omit<StorySlide, "id">) => void;
  onRemoveStorySlide: (id: string) => void;
  onStartStory: () => void;
  onClose: () => void;
}) {
  const [bmName, setBmName] = useState("");
  const [slideTitle, setSlideTitle] = useState("");
  const [slideCaption, setSlideCaption] = useState("");
  const [slideNote, setSlideNote] = useState("");
  const [slideBm, setSlideBm] = useState("");

  const pages = getBoardPages(board);
  const bookmarks = board.bookmarks ?? [];
  const slides = board.storySlides ?? [];

  return (
    <section className="db-drawer" aria-label="Bookmarks and storytelling">
      <div className="db-group" style={{ justifyContent: "space-between" }}>
        <strong>Bookmarks &amp; Storytelling</strong>
        <div className="db-group">
          {slides.length > 0 && <button className="ws-primary" onClick={onStartStory}>Present story ({slides.length})</button>}
          <button className="ws-tool" onClick={onClose}>Close</button>
        </div>
      </div>

      <div className="db-compare-grid">
        <div>
          <strong>Bookmarks ({bookmarks.length})</strong>
          <div className="db-group" style={{ marginBlock: 6 }}>
            <input aria-label="Bookmark name" placeholder="e.g. West Q1 view" value={bmName} onChange={e => setBmName(e.target.value)} />
            <button className="ws-tool" onClick={() => { onSaveBookmark(bmName.trim() || `Bookmark ${bookmarks.length + 1}`); setBmName(""); }}>Save state</button>
          </div>
          <div className="db-list">
            {bookmarks.map(bm => (
              <div key={bm.id} className="db-list-item">
                <span><strong>{bm.name}</strong> · {pages.find(p => p.id === bm.pageId)?.name ?? "Page"}</span>
                <div className="db-group">
                  <button className="ws-tool" onClick={() => onApplyBookmark(bm)}>Apply</button>
                  <button className="ws-tool" onClick={() => onDeleteBookmark(bm.id)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <strong>Story slides ({slides.length})</strong>
          <div style={{ display: "grid", gap: 6, marginBlock: 6 }}>
            <input aria-label="Slide title" placeholder="Slide heading" value={slideTitle} onChange={e => setSlideTitle(e.target.value)} />
            <input aria-label="Slide caption" placeholder="Narrative explanation" value={slideCaption} onChange={e => setSlideCaption(e.target.value)} />
            <div className="db-group">
              <input placeholder="Annotation note" value={slideNote} onChange={e => setSlideNote(e.target.value)} />
              <select aria-label="Slide bookmark" value={slideBm} onChange={e => setSlideBm(e.target.value)}>
                <option value="">Current page ({pages.find(p => p.id === activePageId)?.name})</option>
                {bookmarks.map(bm => <option key={bm.id} value={bm.id}>Bookmark: {bm.name}</option>)}
              </select>
              <button className="ws-tool" onClick={() => {
                const chosenBm = bookmarks.find(b => b.id === slideBm);
                onAddStorySlide({
                  title: slideTitle.trim() || `Slide ${slides.length + 1}`,
                  caption: slideCaption.trim() || "Key metrics overview.",
                  annotation: slideNote.trim() || undefined,
                  pageId: chosenBm?.pageId ?? activePageId,
                  bookmarkId: chosenBm?.id,
                });
                setSlideTitle(""); setSlideCaption(""); setSlideNote("");
              }}>+ Add slide</button>
            </div>
          </div>
          <div className="db-list">
            {slides.map((sl, i) => (
              <div key={sl.id} className="db-list-item">
                <span><strong>{i + 1}. {sl.title}</strong> — {sl.caption}</span>
                <button className="ws-tool" onClick={() => onRemoveStorySlide(sl.id)}>Remove</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function SnapshotsCompareAndHistoryDrawer({
  board,
  allBoards,
  data,
  outputs,
  onTakeSnapshot,
  onSaveVersion,
  onRestoreVersion,
  onClose,
}: {
  board: Board;
  allBoards: Board[];
  data: Dataset;
  outputs: Record<string, WidgetExecutionOutput>;
  onTakeSnapshot: (name: string, note: string) => void;
  onSaveVersion: (label: string) => void;
  onRestoreVersion: (json: string) => void;
  onClose: () => void;
}) {
  const [snapName, setSnapName] = useState("");
  const [snapNote, setSnapNote] = useState("");
  const [viewSnap, setViewSnap] = useState<DashboardSnapshot>();
  const [verLabel, setVerLabel] = useState("");
  const [compareBoardId, setCompareBoardId] = useState(allBoards.find(b => b.id !== board.id)?.id ?? board.id);

  const snapshots = board.snapshots ?? [];
  const versions = board.versions ?? [];
  const otherBoard = allBoards.find(b => b.id === compareBoardId) ?? board;

  return (
    <section className="db-drawer" aria-label="Snapshots, comparison, and version history">
      <div className="db-group" style={{ justifyContent: "space-between" }}>
        <strong>Snapshots, Version History &amp; Dashboard Comparison</strong>
        <button className="ws-tool" onClick={onClose}>Close</button>
      </div>

      <div className="db-compare-grid">
        <div>
          <strong>Timestamped Read-Only Snapshots ({snapshots.length})</strong>
          <div className="db-group" style={{ marginBlock: 6 }}>
            <input aria-label="Snapshot name" placeholder="Snapshot label" value={snapName} onChange={e => setSnapName(e.target.value)} />
            <input placeholder="Note" value={snapNote} onChange={e => setSnapNote(e.target.value)} />
            <button className="ws-tool" onClick={() => { onTakeSnapshot(snapName.trim() || `Snapshot ${snapshots.length + 1}`, snapNote.trim()); setSnapName(""); setSnapNote(""); }}>Save snapshot</button>
          </div>
          <div className="db-list">
            {snapshots.map(s => (
              <div key={s.id} className="db-list-item">
                <span><strong>{s.name}</strong> · {new Date(s.takenAt).toLocaleString()} · {Object.keys(s.results).length} widget(s)</span>
                <button className="ws-tool" onClick={() => setViewSnap(viewSnap?.id === s.id ? undefined : s)}>{viewSnap?.id === s.id ? "Hide" : "Inspect"}</button>
              </div>
            ))}
          </div>
          {viewSnap && (
            <div className="ws-insight" style={{ marginTop: 8 }}>
              <strong>Frozen Snapshot: {viewSnap.name} ({new Date(viewSnap.takenAt).toLocaleString()})</strong>
              <p style={{ margin: "4px 0", fontSize: ".8rem" }}>Source version: <code>{viewSnap.sourceVersion.slice(0, 12)}</code></p>
              {Object.values(viewSnap.results).map((res, idx) => (
                <div key={idx} style={{ fontSize: ".8rem", marginTop: 4 }}>
                  <strong>{res.title}:</strong> {res.rows.slice(0, 3).map(r => r.join(" = ")).join(" | ") || "No rows"}
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <strong>Version History ({versions.length}) &amp; Compare Dashboards</strong>
          <div className="db-group" style={{ marginBlock: 6 }}>
            <input aria-label="Version checkpoint label" placeholder="Version label" value={verLabel} onChange={e => setVerLabel(e.target.value)} />
            <button className="ws-tool" onClick={() => { onSaveVersion(verLabel.trim() || `Checkpoint ${versions.length + 1}`); setVerLabel(""); }}>Save checkpoint</button>
          </div>
          <div className="db-list" style={{ marginBottom: 10 }}>
            {versions.map(v => (
              <div key={v.id} className="db-list-item">
                <span><strong>{v.label}</strong> · {new Date(v.savedAt).toLocaleString()}</span>
                <button className="ws-tool" onClick={() => onRestoreVersion(v.snapshotJson)}>Restore</button>
              </div>
            ))}
          </div>
          <label>Compare active board metrics with{" "}
            <select aria-label="Compare dashboard selector" value={compareBoardId} onChange={e => setCompareBoardId(e.target.value)}>
              {allBoards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <div className="db-compare-grid" style={{ marginTop: 6 }}>
            <div className="ws-insight">
              <strong>{board.name}</strong>
              <p style={{ fontSize: ".8rem", margin: 0 }}>Widgets: {board.widgets.length} · Filters: {board.filters.length} · Cached rows: {Object.values(outputs).reduce((s, o) => s + o.metrics.rowCount, 0)}</p>
            </div>
            <div className="ws-insight">
              <strong>{otherBoard.name}</strong>
              <p style={{ fontSize: ".8rem", margin: 0 }}>Widgets: {otherBoard.widgets.length} · Filters: {otherBoard.filters.length} · Dataset: {data.name}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function InspectorAndPerfDrawer({
  board,
  data,
  datasets,
  project,
  savedQueries,
  outputs,
  onSelectWidget,
  onRefreshAll,
  onImportPortable,
  onClose,
}: {
  board: Board;
  data: Dataset;
  datasets: Dataset[];
  project?: Project;
  savedQueries: SavedQuery[];
  outputs: Record<string, WidgetExecutionOutput>;
  onSelectWidget: (id: string) => void;
  onRefreshAll: () => void;
  onImportPortable: (file: File) => Promise<void>;
  onClose: () => void;
}) {
  const [importErr, setImportErr] = useState("");
  const [importPreview, setImportPreview] = useState<{ filename: string; file: File; name: string; pages: number; hasData: boolean }>();
  const findings = inspectDashboard(board, data, datasets, project, savedQueries);

  async function stageImport(file?: File) {
    if (!file) return;
    setImportErr("");
    try {
      if (file.size > 2_000_000) throw new Error("Choose a dashboard JSON smaller than 2 MB.");
      const parsed = validatePortableDashboard(JSON.parse(await file.text()));
      if (!parsed.success) throw new Error("Dashboard JSON failed schema validation (unsupported keys or invalid structure).");
      setImportPreview({
        filename: file.name,
        file,
        name: parsed.data.board.name,
        pages: getBoardPages(parsed.data.board).length,
        hasData: Boolean(parsed.data.embeddedData),
      });
    } catch (e) {
      setImportErr(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section className="db-drawer" aria-label="Dashboard inspector, performance analyzer, and portable import">
      <div className="db-group" style={{ justifyContent: "space-between" }}>
        <strong>Dashboard Inspector, Performance &amp; Portable Import</strong>
        <div className="db-group">
          <button className="ws-tool" onClick={onRefreshAll}>Refresh &amp; re-time all</button>
          <button className="ws-tool" onClick={onClose}>Close</button>
        </div>
      </div>

      <div className="db-compare-grid">
        <div>
          <strong>Diagnostic Inspector ({findings.length} finding(s))</strong>
          <div className="db-list" style={{ marginTop: 6 }}>
            {findings.length === 0 ? (
              <span className="ws-badge ws-badge-ok">All widgets, mappings, models &amp; filters valid</span>
            ) : findings.map((f, idx) => (
              <div key={idx} className="db-list-item">
                <span><strong className={f.severity === "error" ? "ws-badge ws-badge-warn" : "ws-badge"}>{f.severity}</strong> {f.scope}: {f.message}</span>
              </div>
            ))}
          </div>

          <div style={{ marginTop: 10 }}>
            <strong>Import Portable Dashboard (.json)</strong>
            <input aria-label="Import dashboard configuration" type="file" accept=".json,application/json" onChange={e => { void stageImport(e.target.files?.[0]); e.target.value = ""; }} />
            {importErr && <p className="ws-data-error" role="alert">{importErr}</p>}
            {importPreview && (
              <div className="ws-insight" style={{ marginTop: 6 }}>
                <span>Ready to import <strong>{importPreview.name}</strong> ({importPreview.pages} page(s){importPreview.hasData ? ", includes embedded data snapshot" : ""}).</span>
                <button className="ws-primary" style={{ marginTop: 6 }} onClick={() => {
                  void onImportPortable(importPreview.file).then(() => setImportPreview(undefined)).catch(ex => setImportErr(String(ex)));
                }}>Confirm import dashboard</button>
              </div>
            )}
          </div>
        </div>

        <div>
          <strong>Performance Analyzer ({Object.keys(outputs).length} measured widgets)</strong>
          <div className="ws-grid-scroll" style={{ maxHeight: 220, marginTop: 6 }}>
            <table>
              <thead><tr><th>Widget</th><th>Query (ms)</th><th>Rows</th><th>Cache</th></tr></thead>
              <tbody>
                {board.widgets.map(w => {
                  const m = outputs[w.id]?.metrics;
                  return (
                    <tr key={w.id}>
                      <td><button className="ws-tool" onClick={() => onSelectWidget(w.id)}>{w.title || w.mapping.kind}</button></td>
                      <td>{m ? `${m.queryMs} ms` : "—"}</td>
                      <td>{m ? m.rowCount : "—"}</td>
                      <td>{m ? (m.cached ? "Hit" : "Fresh") : "Idle"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

export function WidgetAdvancedSection({
  draft,
  data,
  datasets,
  project,
  pages,
  bookmarks,
  onChange,
}: {
  draft: Widget;
  data: Dataset;
  datasets: Dataset[];
  project?: Project;
  pages: { id: string; name: string }[];
  bookmarks: DashboardBookmark[];
  onChange: (next: Widget) => void;
}) {
  const [imgErr, setImgErr] = useState("");
  const kind = draft.widgetType ?? "chart";
  const modelMeasures = project?.model?.measures.filter(m => m.datasetId === data.id) ?? [];
  const techConfigs = techniqueConfigurations(data);

  return (
    <details>
      <summary>Advanced widget type, layout &amp; styling</summary>
      <div style={{ display: "grid", gap: 6, paddingTop: 6 }}>
        <label>Widget type
          <select aria-label="Widget type" value={kind} onChange={e => onChange({ ...draft, widgetType: e.target.value as WidgetKind })}>
            <option value="chart">Chart / Visual (24 types)</option>
            <option value="kpi">Enhanced KPI Card</option>
            <option value="pivot">Pivot Table Matrix</option>
            <option value="slicer">Interactive Slicer</option>
            <option value="text">Text / Narrative Card</option>
            <option value="image">Local Image</option>
            <option value="shape">Shape / Callout</option>
            <option value="nav">Navigation Button</option>
            <option value="insight">Auto Insights Card</option>
            <option value="sparkline">Sparkline Card</option>
            <option value="progress">Target Progress Indicator</option>
            <option value="scenario">What-If Scenario Control</option>
          </select>
        </label>

        {kind === "chart" && (
          <label>Extended Module 9 chart type
            <select aria-label="Extended chart type" value={draft.mapping.kind} onChange={e => onChange({ ...draft, mapping: { ...draft.mapping, kind: e.target.value } })}>
              {chartKinds.map(ck => <option key={ck} value={ck}>{charts[ck].label}</option>)}
            </select>
          </label>
        )}

        {kind === "pivot" && (
          <label>Pivot column field
            <select aria-label="Pivot column" value={draft.pivotColumn ?? ""} onChange={e => onChange({ ...draft, pivotColumn: e.target.value })}>
              <option value="">Use second field ({draft.mapping.second})</option>
              {data.columns.map(c => <option key={c.name}>{c.name}</option>)}
            </select>
          </label>
        )}

        {kind === "slicer" && <>
          <label>Slicer mode
            <select aria-label="Slicer mode" value={draft.slicerMode ?? "list"} onChange={e => onChange({ ...draft, slicerMode: e.target.value as Widget["slicerMode"] })}>
              <option value="list">Category checklist</option>
              <option value="range">Numeric min / max</option>
              <option value="date">Date range</option>
              <option value="relative">Relative last N days</option>
            </select>
          </label>
          <label>Sync group across pages
            <select aria-label="Slicer sync group" value={draft.slicerSyncGroup ?? ""} onChange={e => onChange({ ...draft, slicerSyncGroup: e.target.value })}>
              <option value="">This page only</option>
              <option value="global">Global (Sync all pages)</option>
            </select>
          </label>
        </>}

        {(kind === "kpi" || kind === "progress") && <>
          <label>Compare against field
            <select value={draft.comparisonField ?? ""} onChange={e => onChange({ ...draft, comparisonField: e.target.value || undefined })}>
              <option value="">None</option>
              {data.columns.map(c => <option key={c.name}>{c.name}</option>)}
            </select>
          </label>
          <label>Target goal value
            <input type="number" placeholder="Optional numeric target" value={draft.targetValue ?? ""} onChange={e => onChange({ ...draft, targetValue: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </label>
        </>}

        {kind === "text" && <>
          <label>Text content<textarea rows={3} value={draft.textContent ?? ""} onChange={e => onChange({ ...draft, textContent: e.target.value })} /></label>
          <label>Annotation note<input value={draft.annotationNote ?? ""} onChange={e => onChange({ ...draft, annotationNote: e.target.value })} /></label>
        </>}

        {kind === "shape" && <>
          <label>Shape style
            <select value={draft.shapeKind ?? "rect"} onChange={e => onChange({ ...draft, shapeKind: e.target.value as Widget["shapeKind"] })}>
              <option value="rect">Rectangle</option><option value="pill">Pill badge</option><option value="callout">Callout banner</option><option value="divider">Divider line</option>
            </select>
          </label>
          <label>Shape text<input value={draft.shapeText ?? ""} onChange={e => onChange({ ...draft, shapeText: e.target.value })} /></label>
        </>}

        {kind === "image" && (
          <label>Upload local image (PNG/JPEG/WEBP)
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              void readSafeLocalImage(f).then(url => { setImgErr(""); onChange({ ...draft, imageDataUrl: url }); }).catch(ex => setImgErr(String(ex)));
            }} />
            {imgErr && <span role="alert" className="ws-data-error">{imgErr}</span>}
          </label>
        )}

        {kind === "nav" && <>
          <label>Button label<input value={draft.shapeText ?? ""} onChange={e => onChange({ ...draft, shapeText: e.target.value })} /></label>
          <label>Navigate to page
            <select aria-label="Target page" value={draft.targetPageId ?? ""} onChange={e => onChange({ ...draft, targetPageId: e.target.value || undefined })}>
              <option value="">Select page…</option>
              {pages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>Or apply bookmark
            <select aria-label="Target bookmark" value={draft.targetBookmarkId ?? ""} onChange={e => onChange({ ...draft, targetBookmarkId: e.target.value || undefined })}>
              <option value="">None</option>
              {bookmarks.map(bm => <option key={bm.id} value={bm.id}>{bm.name}</option>)}
            </select>
          </label>
        </>}

        {kind === "scenario" && (
          <label>Target measure
            <select value={draft.scenarioConfig?.targetMeasure ?? draft.mapping.measure} onChange={e => onChange({
              ...draft,
              scenarioConfig: {
                paramName: draft.scenarioConfig?.paramName ?? "Growth",
                targetMeasure: e.target.value,
                baseMultiplier: 1, min: -50, max: 100, step: 5, current: 0,
              },
            })}>
              {data.columns.map(c => <option key={c.name}>{c.name}</option>)}
            </select>
          </label>
        )}

        {modelMeasures.length > 0 && (
          <>
            <label>Data Model calculated measure
              <select aria-label="Model measure" value={draft.modelMeasureId ?? ""} onChange={e => {
                const nextMeasureId = e.target.value || undefined;
                const rel = project?.model?.relationships.find(r => r.active && (r.fromDatasetId === data.id || r.toDatasetId === data.id));
                const relatedId = rel ? (rel.fromDatasetId === data.id ? rel.toDatasetId : rel.fromDatasetId) : datasets.find(d => d.id !== data.id)?.id;
                const nextDimId = nextMeasureId ? (draft.modelDimensionId ?? relatedId ?? data.id) : undefined;
                const dimDs = datasets.find(d => d.id === nextDimId) ?? data;
                onChange({
                  ...draft,
                  modelMeasureId: nextMeasureId,
                  modelDimensionId: nextDimId,
                  modelDimensionField: nextMeasureId ? (draft.modelDimensionField ?? dimDs.columns[0]?.name) : undefined,
                });
              }}>
                <option value="">None (dataset measure)</option>
                {modelMeasures.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            {draft.modelMeasureId && (() => {
              const dimDs = datasets.find(d => d.id === draft.modelDimensionId) ?? data;
              const dimField = dimDs.columns.some(c => c.name === draft.modelDimensionField)
                ? draft.modelDimensionField!
                : (dimDs.columns[0]?.name ?? "");
              return (
                <>
                  <label>Model dimension table
                    <select aria-label="Model dimension table" value={dimDs.id} onChange={e => {
                      const nextDs = datasets.find(d => d.id === e.target.value) ?? data;
                      onChange({
                        ...draft,
                        modelDimensionId: nextDs.id,
                        modelDimensionField: nextDs.columns[0]?.name,
                      });
                    }}>
                      {datasets.map(ds => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
                    </select>
                  </label>
                  <label>Model dimension field
                    <select aria-label="Model dimension field" value={dimField} onChange={e => onChange({
                      ...draft,
                      modelDimensionField: e.target.value,
                    })}>
                      {dimDs.columns.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                    </select>
                  </label>
                </>
              );
            })()}
          </>
        )}

        {techConfigs.length > 0 && (
          <label>Module 7 saved analysis
            <select value={draft.analysisId ?? ""} onChange={e => onChange({ ...draft, analysisId: e.target.value || undefined })}>
              <option value="">None</option>
              {techConfigs.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
            </select>
          </label>
        )}

        <label>Click interaction
          <select value={draft.interactionMode ?? "cross_filter"} onChange={e => onChange({ ...draft, interactionMode: e.target.value as Widget["interactionMode"] })}>
            <option value="cross_filter">Cross-filter siblings</option>
            <option value="highlight">Cross-highlight</option>
            <option value="none">No interaction</option>
          </select>
        </label>
        <label>Dynamic title template<input placeholder="e.g. Sales in {filter.region}" value={draft.dynamicTitle ?? ""} onChange={e => onChange({ ...draft, dynamicTitle: e.target.value })} /></label>
        <div className="db-group">
          <label><input type="checkbox" checked={Boolean(draft.locked)} onChange={e => onChange({ ...draft, locked: e.target.checked })} /> Lock position</label>
          <label><input type="checkbox" checked={Boolean(draft.hidden)} onChange={e => onChange({ ...draft, hidden: e.target.checked })} /> Hidden</label>
          <label><input type="checkbox" checked={Boolean(draft.tooltipConfig?.enabled)} onChange={e => onChange({ ...draft, tooltipConfig: { enabled: e.target.checked } })} /> Rich tooltip details</label>
        </div>
        <div className="db-group">
          <label>Layer Z<input type="number" min={0} max={50} style={{ width: 64 }} value={draft.zIndex ?? 1} onChange={e => onChange({ ...draft, zIndex: Number(e.target.value) })} /></label>
          <label>Group ID<input placeholder="Group" style={{ width: 90 }} value={draft.groupId ?? ""} onChange={e => onChange({ ...draft, groupId: e.target.value })} /></label>
          <label>Max width px<input type="number" min={120} max={2400} placeholder="Grid" style={{ width: 78 }} value={draft.customWidthPx ?? ""} onChange={e => onChange({ ...draft, customWidthPx: e.target.value === "" ? undefined : Number(e.target.value) })} /></label>
        </div>
        <VisualizationFilters
          label="Widget nested filters"
          fields={data.columns}
          filters={draft.nestedFilters ?? []}
          change={(next: VizFilter[]) => onChange({ ...draft, nestedFilters: next })}
        />
      </div>
    </details>
  );
}
