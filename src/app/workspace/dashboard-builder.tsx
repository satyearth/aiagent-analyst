"use client";

import { useWorkspaceDialog } from "./workspace-dialog";
import { ImportState } from "./workspace-state";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useDatasets } from "./datasets";
import { MapControls, Filters, Choice } from "./analytics";
import { DashboardGrid } from "./dashboard-grid";
import { DashboardWidgetBody } from "./dashboard-widgets";
import {
  BookmarksAndStoryDrawer,
  BrandThemePanel,
  DashboardLibraryDrawer,
  InspectorAndPerfDrawer,
  SmartGeneratorAndTemplatesDrawer,
  SnapshotsCompareAndHistoryDrawer,
  WidgetAdvancedSection,
} from "./dashboard-panels";
import { PinnedVisualization } from "./pinned-visualization";
import { readBoards, updateBoards, readQueries, type Dataset, type Project, type SavedQuery } from "@/lib/data/catalog";
import {
  getBoardPages,
  activeBoardPage,
  newWidget,
  querySchema,
  retailBoard,
  selectBoardPage,
  templateBoard,
  widgetResult,
  withActivePage,
} from "@/lib/data/boards";
import {
  clearDashboardCache,
  evaluateVisibility,
  resolveDynamicTitle,
  tidyLayout,
  type WidgetExecutionOutput,
} from "@/lib/data/dashboard-engine";
import { exportDashboardPdf, exportDashboardPng, exportPortableDashboardJson } from "@/lib/data/dashboard-export";
import { validatePortableDashboard } from "@/lib/data/dashboard-schema";
import type {
  Board,
  BoardPage,
  Boards,
  BrandTheme,
  DashboardBookmark,
  DashboardSnapshot,
  StorySlide,
  Widget,
} from "@/lib/data/board-types";
import { compileMeasureExpr, numeric, recommend, type Filter } from "@/lib/data/analytics";
import { versionOf, type VizFilter } from "@/lib/data/visualization-config";
import { VisualizationFilters } from "./visualization-fields";
import { download } from "@/lib/data/download";
import { rowsToCsvBytes } from "@/lib/data/import-parsers";
import "./dashboard.css";

type DrawerKind = "" | "library" | "smart" | "bookmarks" | "snapshots" | "inspector";

export function DashboardBuilder() {
  const { active, save, datasets, select, project } = useDatasets();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function sample() {
    if (status) return;
    const existing = datasets.find(d => d.retailDemo);
    if (existing) { await select(existing.id); return; }
    setStatus("Opening retail sales…"); setError("");
    try {
      const res = await fetch("/samples/retail-sales.csv");
      if (!res.ok) throw new Error("Sample CSV unavailable.");
      const file = new File([await res.blob()], "Sample retail sales.csv");
      const { inspect } = await import("@/lib/data/engine");
      const data = await inspect(file);
      const items = [retailBoard(data, false), retailBoard(data, true)];
      await save({ ...data, retailDemo: true, boards: { items, active: items[0].id } }, file);
    } catch (e) { setError(String(e)); } finally { setStatus(""); }
  }

  return <>
    <header className="ws-page-head">
      <div>
        <h1>Dashboard Builder</h1>
        <p>Compose responsive multi-page Gridstack dashboards, cross-filters, KPI scorecards, and portable exports locally.</p>
      </div>
    </header>
    {active ? (
      <Workspace key={active.id} data={active} datasets={datasets} project={project} sample={sample} saveDatasetFile={save} />
    ) : (
      <ImportState module="dashboard-builder" message="Import a dataset or explore dashboards built from the local retail sample." action="Import a dataset">
        <button className="ws-tool" disabled={!!status} onClick={sample}>Open sample dashboards</button>
      </ImportState>
    )}
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
  </>;
}

function Workspace({
  data,
  datasets,
  project,
  sample,
  saveDatasetFile,
}: {
  data: Dataset;
  datasets: Dataset[];
  project?: Project;
  sample: () => Promise<void>;
  saveDatasetFile: (dataset: Dataset, file: File) => Promise<void>;
}) {
  const [state, setState] = useState<Boards>();
  const [queries, setQueries] = useState<SavedQuery[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [view, setView] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [template, setTemplate] = useState<"executive" | "distribution" | "correlation">("executive");
  const [drawer, setDrawer] = useState<DrawerKind>("");
  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [leftPx, setLeftPx] = useState(230);
  const [rightPx, setRightPx] = useState(300);
  const [gridGuides, setGridGuides] = useState(false);
  const [includeExportData, setIncludeExportData] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [history, setHistory] = useState<{ past: Board[]; future: Board[] }>({ past: [], future: [] });

  useEffect(() => {
    let live = true;
    Promise.all([readBoards(data.id), readQueries(data.id)])
      .then(([b, q]) => { if (live) { setState(b); setQueries(q.saved); } })
      .catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [data.id]);

  const persist = useCallback(async (change: (s: Boards) => Boards) => {
    try {
      const updated = await updateBoards(data.id, change);
      setState(updated);
      setError("");
    } catch (e) { setError(String(e)); }
  }, [data.id]);

  const board = state?.items.find(b => b.id === state.active);

  const updateActiveBoard = useCallback((fn: (b: Board) => Board, recordHistory = true) => {
    if (recordHistory && board) {
      setHistory(h => ({ past: [...h.past.slice(-24), board], future: [] }));
    }
    void persist(s => ({
      ...s,
      items: s.items.map(b => b.id === s.active ? { ...fn(b), updatedAt: Date.now() } : b),
    }));
  }, [board, persist]);

  function undoBoard() {
    if (!board || !history.past.length) return;
    const prev = history.past[history.past.length - 1];
    setHistory(h => ({ past: h.past.slice(0, -1), future: [board, ...h.future.slice(0, 24)] }));
    void persist(s => ({ ...s, items: s.items.map(b => b.id === prev.id ? prev : b), active: prev.id }));
  }

  function redoBoard() {
    if (!board || !history.future.length) return;
    const next = history.future[0];
    setHistory(h => ({ past: [...h.past.slice(-24), board], future: h.future.slice(1) }));
    void persist(s => ({ ...s, items: s.items.map(b => b.id === next.id ? next : b), active: next.id }));
  }

  function create(customTitle?: string) {
    const title = (customTitle ?? name).trim() || "Dashboard " + ((state?.items.length ?? 0) + 1);
    const page1: BoardPage = { id: crypto.randomUUID(), name: "Page 1", widgets: [], filters: [] };
    const b: Board = {
      id: crypto.randomUUID(),
      name: title,
      widgets: [],
      filters: [],
      pages: [page1],
      activePageId: page1.id,
      sourceDeps: [{ datasetId: data.id, version: versionOf(data) }],
      lastRefreshedAt: Date.now(),
    };
    void persist(s => ({ ...s, active: b.id, items: [...s.items, b] }));
    setName("");
  }

  function addFromTemplate() {
    const b = templateBoard(data, template);
    void persist(s => ({ ...s, active: b.id, items: [...s.items, b] }));
  }

  function exportBoard() {
    if (!board) return;
    download(new Blob([JSON.stringify({ dataset: data.name, board }, null, 2)], { type: "application/json" }), `${board.name || "dashboard"}.json`);
  }

  async function importPortable(file: File) {
    const parsed = validatePortableDashboard(JSON.parse(await file.text()));
    if (!parsed.success) throw new Error("Portable dashboard JSON failed schema validation.");
    const incoming: Board = {
      ...(parsed.data.board as Board),
      id: crypto.randomUUID(),
      updatedAt: Date.now(),
    };
    if (parsed.data.embeddedData) {
      const emb = parsed.data.embeddedData;
      const csvBytes = rowsToCsvBytes([emb.columns.map(c => c.name), ...emb.rows.map(r => r.map(v => v ?? ""))]);
      const csvFile = new File([new Uint8Array(csvBytes)], `${emb.name.replace(/\.[^.]+$/, "")}.csv`, { type: "text/csv" });
      const { inspect } = await import("@/lib/data/engine");
      const newDs = await inspect(csvFile);
      await saveDatasetFile({ ...newDs, boards: { active: incoming.id, items: [{ ...incoming, sourceDeps: [{ datasetId: newDs.id, version: versionOf(newDs) }] }] } }, csvFile);
      setNotice(`Imported portable dashboard "${incoming.name}" with local dataset snapshot.`);
    } else {
      await persist(s => ({ ...s, active: incoming.id, items: [...s.items, incoming] }));
      setNotice(`Imported dashboard "${incoming.name}" into current dataset.`);
    }
    setDrawer("");
  }

  return (
    <div className="ws-controls db-studio">
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status" className="ws-badge ws-badge-ok">{notice}</p>}
      {!state ? <p>Opening dashboards…</p> : <>
        <div className="db-topbar" aria-label={`Dashboard controls for ${data.name}`}>
          <div className="db-group">
            <span className="ws-badge">{data.name}</span>
            {state.items.length > 0 && (
              <label style={{ fontSize: ".8rem" }}>Dashboard
                <select aria-label="Dashboard" value={state.active} onChange={e => { const active = e.target.value; void persist(s => ({ ...s, active })); }}>
                  {state.items.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
            )}
            {!view && <>
              <input aria-label="New dashboard name" placeholder="Dashboard name" value={name} onChange={e => setName(e.target.value)} />
              <button className="ws-primary" onClick={() => create()}>Create dashboard</button>
              <label style={{ fontSize: ".8rem" }}>Template
                <select aria-label="Dashboard template" value={template} onChange={e => setTemplate(e.target.value as typeof template)}>
                  <option value="executive">Executive Summary</option>
                  <option value="distribution">Distribution &amp; Spread</option>
                  <option value="correlation">Correlation &amp; Matrix</option>
                </select>
              </label>
              <button className="ws-tool" onClick={addFromTemplate}>Apply template</button>
              <button className="ws-tool" onClick={sample}>Open sample dashboards</button>
            </>}
          </div>
          {board && (
            <div className="db-group">
              <button className="ws-tool" onClick={() => setView(!view)}>{view ? "Edit dashboard" : "Presentation mode"}</button>
              <button className="ws-tool" onClick={exportBoard}>Export layout JSON</button>
            </div>
          )}
        </div>

        <div className="db-topbar" aria-label="Dashboard studio tools">
          <div className="db-group">
            <button className="ws-tool" aria-expanded={drawer === "smart"} onClick={() => setDrawer(d => d === "smart" ? "" : "smart")}>Smart &amp; 10 Templates</button>
            <button className="ws-tool" aria-expanded={drawer === "library"} onClick={() => setDrawer(d => d === "library" ? "" : "library")}>Library ({state.items.length})</button>
            {board && <>
              <button className="ws-tool" aria-expanded={drawer === "bookmarks"} onClick={() => setDrawer(d => d === "bookmarks" ? "" : "bookmarks")}>Bookmarks &amp; Story</button>
              <button className="ws-tool" aria-expanded={drawer === "snapshots"} onClick={() => setDrawer(d => d === "snapshots" ? "" : "snapshots")}>Snapshots &amp; History</button>
              <button className="ws-tool" aria-expanded={drawer === "inspector"} onClick={() => setDrawer(d => d === "inspector" ? "" : "inspector")}>Inspector &amp; Perf</button>
            </>}
          </div>
          {board && (
            <div className="db-group">
              <button className="ws-tool" disabled={!history.past.length} onClick={undoBoard}>Undo</button>
              <button className="ws-tool" disabled={!history.future.length} onClick={redoBoard}>Redo</button>
              <label style={{ fontSize: ".8rem" }}>Device
                <select aria-label="Preview layout" value={previewDevice} onChange={e => setPreviewDevice(e.target.value as typeof previewDevice)}>
                  <option value="desktop">Desktop</option>
                  <option value="tablet">Tablet (768px)</option>
                  <option value="mobile">Mobile (390px)</option>
                </select>
              </label>
              {!view && <>
                <button className="ws-tool" aria-pressed={gridGuides} onClick={() => setGridGuides(g => !g)}>Guides</button>
                <button className="ws-tool" aria-pressed={showLeft} onClick={() => setShowLeft(s => !s)}>Selection &amp; Fields</button>
                <button className="ws-tool" aria-pressed={showRight} onClick={() => setShowRight(s => !s)}>Inspector panel</button>
              </>}
              <button className="ws-tool" onClick={() => { clearDashboardCache(); setRefreshToken(t => t + 1); updateActiveBoard(b => ({ ...b, lastRefreshedAt: Date.now(), sourceDeps: [{ datasetId: data.id, version: versionOf(data) }] }), false); }}>
                Refresh
              </button>
            </div>
          )}
        </div>

        {drawer === "library" && (
          <DashboardLibraryDrawer
            boards={state.items}
            activeId={state.active}
            onSelect={id => { void persist(s => ({ ...s, active: id })); setDrawer(""); }}
            onCreate={title => { create(title); setDrawer(""); }}
            onRename={(id, nextTitle) => void persist(s => ({ ...s, items: s.items.map(b => b.id === id ? { ...b, name: nextTitle } : b) }))}
            onDuplicate={id => {
              const src = state.items.find(b => b.id === id);
              if (!src) return;
              const copy: Board = { ...src, id: crypto.randomUUID(), name: `${src.name} copy`, updatedAt: Date.now() };
              void persist(s => ({ ...s, active: copy.id, items: [...s.items, copy] }));
            }}
            onDelete={id => void persist(s => {
              const items = s.items.filter(b => b.id !== id);
              return { ...s, items, active: s.active === id ? (items[0]?.id ?? "") : s.active };
            })}
            onUpdateMeta={(id, patch) => void persist(s => ({ ...s, items: s.items.map(b => b.id === id ? { ...b, ...patch } : b) }))}
            onClose={() => setDrawer("")}
          />
        )}

        {drawer === "smart" && (
          <SmartGeneratorAndTemplatesDrawer
            data={data}
            onCreateBoard={newBoard => void persist(s => ({ ...s, active: newBoard.id, items: [...s.items, newBoard] }))}
            onClose={() => setDrawer("")}
          />
        )}

        {state.items.length > 1 && (
          <div className="ws-segmented" role="tablist" aria-label="Dashboard pages" style={{ width: "fit-content" }}>
            {state.items.map(b => (
              <button key={b.id} role="tab" aria-selected={b.id === state.active}
                onClick={() => void persist(s => ({ ...s, active: b.id }))}>{b.name}</button>
            ))}
          </div>
        )}

        {board ? (
          <Canvas
            key={board.id}
            board={board}
            allBoards={state.items}
            brandKits={state.brandKits ?? []}
            data={data}
            datasets={datasets}
            project={project}
            saved={queries}
            view={view}
            previewDevice={previewDevice}
            gridGuides={gridGuides}
            showLeft={showLeft}
            showRight={showRight}
            leftPx={leftPx}
            rightPx={rightPx}
            setLeftPx={setLeftPx}
            setRightPx={setRightPx}
            drawer={drawer}
            setDrawer={setDrawer}
            refreshToken={refreshToken}
            includeExportData={includeExportData}
            setIncludeExportData={setIncludeExportData}
            onTriggerRefresh={() => { clearDashboardCache(); setRefreshToken(t => t + 1); }}
            onImportPortable={importPortable}
            onUndo={undoBoard}
            onRedo={redoBoard}
            onSaveBrandKit={(kit: BrandTheme) => void persist(s => ({ ...s, brandKits: [...(s.brandKits ?? []).filter(k => k.name !== kit.name), kit] }))}
            change={(fn, recordHistory = true) => updateActiveBoard(fn, recordHistory)}
          />
        ) : (
          <section className="ws-empty"><h2>No dashboards for this dataset</h2><p>Create a dashboard or apply a template to add charts from {data.name}.</p></section>
        )}
      </>}
    </div>
  );
}

function Canvas({
  board,
  allBoards,
  brandKits,
  data,
  datasets,
  project,
  saved,
  view,
  previewDevice,
  gridGuides,
  showLeft,
  showRight,
  leftPx,
  rightPx,
  setLeftPx,
  setRightPx,
  drawer,
  setDrawer,
  refreshToken,
  includeExportData,
  setIncludeExportData,
  onTriggerRefresh,
  onImportPortable,
  onUndo,
  onRedo,
  onSaveBrandKit,
  change,
}: {
  board: Board;
  allBoards: Board[];
  brandKits: BrandTheme[];
  data: Dataset;
  datasets: Dataset[];
  project?: Project;
  saved: SavedQuery[];
  view: boolean;
  previewDevice: "desktop" | "tablet" | "mobile";
  gridGuides: boolean;
  showLeft: boolean;
  showRight: boolean;
  leftPx: number;
  rightPx: number;
  setLeftPx: (n: number) => void;
  setRightPx: (n: number) => void;
  drawer: DrawerKind;
  setDrawer: (d: DrawerKind) => void;
  refreshToken: number;
  includeExportData: boolean;
  setIncludeExportData: (b: boolean) => void;
  onTriggerRefresh: () => void;
  onImportPortable: (file: File) => Promise<void>;
  onUndo: () => void;
  onRedo: () => void;
  onSaveBrandKit: (kit: BrandTheme) => void;
  change: (fn: (b: Board) => Board, recordHistory?: boolean) => void;
}) {
  const { prompt } = useWorkspaceDialog();
  const [selected, setSelected] = useState("");
  const [multiSelected, setMultiSelected] = useState<string[]>([]);
  const [copiedWidget, setCopiedWidget] = useState<Widget>();
  const [copiedStyle, setCopiedStyle] = useState<Partial<Widget>>();
  const [cross, setCross] = useState<Filter>();
  const [drilled, setDrilled] = useState("");
  const [mode, setMode] = useState("Cross-filter");
  const [slicers, setSlicers] = useState<Record<string, { values: string[]; syncGroup?: string; mode?: Widget["slicerMode"]; pageId: string }>>({});
  const [scenarioMultipliers, setScenarioMultipliers] = useState<Record<string, number>>({});
  const [outputs, setOutputs] = useState<Record<string, WidgetExecutionOutput>>({});
  const [storyIndex, setStoryIndex] = useState<number | null>(null);
  const [measureName, setMeasureName] = useState("");
  const [measureExpr, setMeasureExpr] = useState("");
  const [measureErr, setMeasureErr] = useState("");
  const canvasRef = useRef<HTMLElement>(null);

  const pages = useMemo(() => getBoardPages(board), [board]);
  const curPage = useMemo(() => activeBoardPage(board), [board]);
  const current = curPage.widgets.find(w => w.id === selected);

  const handleOutput = useCallback((widgetId: string, out: WidgetExecutionOutput) => {
    setOutputs(prev => {
      const existing = prev[widgetId];
      if (existing && existing.result === out.result && existing.metrics.fetchedAt === out.metrics.fetchedAt) return prev;
      return { ...prev, [widgetId]: out };
    });
  }, []);

  const firstPageId = pages[0]?.id;
  // Build active filters from Board global filters, Page filters, and Synchronized Slicers
  const { activeFilters, activeNestedFilters } = useMemo(() => {
    const fList: Filter[] = [...board.filters, ...(curPage.id !== firstPageId ? curPage.filters : [])];
    const nList: VizFilter[] = [...(board.nestedFilters ?? []), ...(curPage.nestedFilters ?? [])];
    for (const [field, entry] of Object.entries(slicers)) {
      if (!entry.values.length) continue;
      if (entry.syncGroup !== "global" && entry.pageId !== curPage.id) continue;
      if (entry.mode === "relative" && entry.values[0]?.startsWith("__recent__:")) {
        const days = entry.values[0].split(":")[1] || "30";
        nList.push({ id: `sl-rel-${field}`, field, op: "recent", value: days, enabled: true, group: 0 });
      } else if (entry.mode === "range" || entry.mode === "date") {
        const [min, max] = entry.values;
        if (min) fList.push({ field, mode: entry.mode === "date" ? "from" : "at least", value: min });
        if (max) fList.push({ field, mode: entry.mode === "date" ? "until" : "at most", value: max });
      } else {
        if (entry.values.length === 1) {
          fList.push({ field, mode: "equals", value: entry.values[0] });
        } else {
          nList.push({ id: `sl-in-${field}`, field, op: "in", value: entry.values.join("\n"), enabled: true, group: 0 });
        }
      }
    }
    return { activeFilters: fList, activeNestedFilters: nList };
  }, [board.filters, board.nestedFilters, curPage.id, curPage.filters, curPage.nestedFilters, firstPageId, slicers]);

  const slicerSelectionMap = useMemo(
    () => Object.fromEntries(Object.entries(slicers).map(([k, v]) => [k, v.values])),
    [slicers],
  );

  function add(copy?: Widget) {
    const y = Math.max(0, ...curPage.widgets.map(w => w.y + w.h));
    const w = copy ? { ...copy, id: crypto.randomUUID(), y } : newWidget(data, y);
    change(b => withActivePage(b, p => ({ ...p, widgets: [...p.widgets, w] })));
    setSelected(w.id);
  }

  function pick(w: Widget, value: string) {
    if (w.interactionMode === "none" || w.queryId || !["bar", "column", "line", "area", "pie", "donut", "treemap", "box", "heatmap", "funnel", "pareto"].includes(w.mapping.kind)) return;
    setCross({ field: w.mapping.dimension, mode: "equals", value });
    setDrilled(mode === "Drill down" && w.drill ? w.id : "");
    if (w.targetPageId) {
      change(b => selectBoardPage(b, w.targetPageId!), false);
    }
  }

  function saveMeasure() {
    setMeasureErr("");
    try {
      const label = measureName.trim();
      if (!label) throw new Error("Enter a measure name.");
      compileMeasureExpr(data, measureExpr);
      const next = { id: crypto.randomUUID(), name: label, expression: measureExpr.trim() };
      change(b => ({ ...b, measures: [...(b.measures ?? []), next] }));
      setMeasureName(""); setMeasureExpr("");
    } catch (e) { setMeasureErr(String(e)); }
  }

  // Page management helpers
  function addPage() {
    const newPage: BoardPage = { id: crypto.randomUUID(), name: `Page ${pages.length + 1}`, widgets: [], filters: [] };
    change(b => ({ ...b, pages: [...pages, newPage], activePageId: newPage.id, widgets: newPage.widgets, filters: newPage.filters }));
  }
  function duplicatePage(pg: BoardPage) {
    const copy: BoardPage = {
      ...pg,
      id: crypto.randomUUID(),
      name: `${pg.name} copy`,
      widgets: pg.widgets.map(w => ({ ...w, id: crypto.randomUUID() })),
    };
    change(b => ({ ...b, pages: [...pages, copy], activePageId: copy.id, widgets: copy.widgets, filters: copy.filters }));
  }
  function reorderPage(idx: number, delta: number) {
    if (idx + delta < 0 || idx + delta >= pages.length) return;
    const next = [...pages];
    [next[idx], next[idx + delta]] = [next[idx + delta], next[idx]];
    change(b => ({ ...b, pages: next }));
  }
  function deletePage(id: string) {
    if (pages.length <= 1) return;
    const next = pages.filter(p => p.id !== id);
    const active = next.find(p => p.id === curPage.id) ?? next[0];
    change(b => ({ ...b, pages: next, activePageId: active.id, widgets: active.widgets, filters: active.filters }));
  }

  function saveBookmark(bmName: string) {
    const bm: DashboardBookmark = {
      id: crypto.randomUUID(),
      name: bmName,
      pageId: curPage.id,
      filters: board.filters,
      nestedFilters: board.nestedFilters,
      slicers: Object.fromEntries(Object.entries(slicers).map(([k, v]) => [k, v.values])),
      cross,
      scenarioValues: scenarioMultipliers,
      createdAt: Date.now(),
    };
    change(b => ({ ...b, bookmarks: [...(b.bookmarks ?? []), bm] }));
  }

  function applyBookmark(bm: DashboardBookmark) {
    setCross(bm.cross);
    setScenarioMultipliers(bm.scenarioValues ?? {});
    if (bm.slicers) {
      setSlicers(Object.fromEntries(Object.entries(bm.slicers).map(([k, vals]) => [k, { values: vals, syncGroup: "global", pageId: bm.pageId }])));
    }
    change(b => selectBoardPage({ ...b, filters: bm.filters, nestedFilters: bm.nestedFilters }, bm.pageId), false);
  }

  function takeSnapshot(snapName: string, note: string) {
    const results = Object.fromEntries(
      curPage.widgets.flatMap(w => {
        const out = outputs[w.id];
        return out ? [[w.id, { title: w.title || w.mapping.kind, columns: out.result.columns, rows: out.result.rows.slice(0, 50) }]] : [];
      }),
    );
    const snap: DashboardSnapshot = {
      id: crypto.randomUUID(),
      name: snapName,
      note: note || undefined,
      takenAt: Date.now(),
      sourceDatasetId: data.id,
      sourceVersion: versionOf(data),
      pageId: curPage.id,
      results,
    };
    change(b => ({ ...b, snapshots: [snap, ...(b.snapshots ?? [])].slice(0, 20) }), false);
  }

  // Keyboard shortcuts in Canvas
  useEffect(() => {
    if (view) return;
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) onRedo(); else onUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        onRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && current) {
        setCopiedWidget(current);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && copiedWidget) {
        e.preventDefault();
        add(copiedWidget);
      } else if (e.key === "Delete" && selected) {
        change(b => withActivePage(b, p => ({ ...p, widgets: p.widgets.filter(w => w.id !== selected) })));
        setSelected("");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const highlightDimmedIds = useMemo(() => {
    if (!cross) return [];
    const hasHighlighter = curPage.widgets.some(w => w.interactionMode === "highlight");
    if (!hasHighlighter) return [];
    return curPage.widgets
      .filter(w => w.interactionMode === "highlight" && w.mapping.dimension !== cross.field)
      .map(w => w.id);
  }, [cross, curPage.widgets]);

  const visibleWidgets = useMemo(
    () => curPage.widgets.filter(w => evaluateVisibility(w, activeFilters, outputs[w.id]?.result)),
    [curPage.widgets, activeFilters, outputs],
  );
  const staleWarning = Boolean(board.sourceDeps?.some(dep => dep.datasetId === data.id && dep.version !== versionOf(data)));
  const slides = board.storySlides ?? [];
  const activeSlide = storyIndex !== null ? slides[storyIndex] : undefined;

  const shellStyle = {
    "--db-left": showLeft ? `${leftPx}px` : "0px",
    "--db-right": showRight ? `${rightPx}px` : "0px",
  } as CSSProperties;
  const frameStyle = {
    ...(board.theme?.background ? { "--db-bg": board.theme.background, "--bg": board.theme.background } : {}),
    ...(board.theme?.surface ? { "--surface": board.theme.surface, "--db-surface": board.theme.surface } : {}),
    ...(board.theme?.text ? { "--db-text": board.theme.text, "--text": board.theme.text } : {}),
    "--db-font": board.theme?.font,
  } as CSSProperties;

  return <>
    {drawer === "bookmarks" && (
      <BookmarksAndStoryDrawer
        board={board}
        activePageId={curPage.id}
        onSaveBookmark={saveBookmark}
        onApplyBookmark={applyBookmark}
        onDeleteBookmark={id => change(b => ({ ...b, bookmarks: (b.bookmarks ?? []).filter(x => x.id !== id) }))}
        onAddStorySlide={(sl: Omit<StorySlide, "id">) => change(b => ({ ...b, storySlides: [...(b.storySlides ?? []), { ...sl, id: crypto.randomUUID() }] }))}
        onRemoveStorySlide={id => change(b => ({ ...b, storySlides: (b.storySlides ?? []).filter(s => s.id !== id) }))}
        onStartStory={() => {
          if (!slides.length) return;
          setStoryIndex(0);
          const first = slides[0];
          const bm = board.bookmarks?.find(x => x.id === first.bookmarkId);
          if (bm) applyBookmark(bm);
          else change(b => selectBoardPage(b, first.pageId), false);
          setDrawer("");
        }}
        onClose={() => setDrawer("")}
      />
    )}

    {drawer === "snapshots" && (
      <SnapshotsCompareAndHistoryDrawer
        board={board}
        allBoards={allBoards}
        data={data}
        outputs={outputs}
        onTakeSnapshot={takeSnapshot}
        onSaveVersion={label => {
          const snapshotJson = JSON.stringify({ widgets: curPage.widgets, filters: curPage.filters, pages, activePageId: curPage.id });
          const ver = { id: crypto.randomUUID(), label, savedAt: Date.now(), snapshotJson };
          change(b => ({ ...b, versions: [ver, ...(b.versions ?? [])].slice(0, 15) }), false);
        }}
        onRestoreVersion={json => {
          const parsed = JSON.parse(json) as { widgets: Widget[]; filters: Filter[]; pages?: BoardPage[]; activePageId?: string };
          change(b => ({ ...b, widgets: parsed.widgets, filters: parsed.filters, pages: parsed.pages, activePageId: parsed.activePageId }));
        }}
        onClose={() => setDrawer("")}
      />
    )}

    {drawer === "inspector" && (
      <InspectorAndPerfDrawer
        board={board}
        data={data}
        datasets={datasets}
        project={project}
        savedQueries={saved}
        outputs={outputs}
        onSelectWidget={id => setSelected(id)}
        onRefreshAll={onTriggerRefresh}
        onImportPortable={onImportPortable}
        onClose={() => setDrawer("")}
      />
    )}

    {activeSlide && (
      <div className="db-story-bar" role="region" aria-label="Story presentation">
        <div>
          <strong>Slide {(storyIndex ?? 0) + 1}/{slides.length}: {activeSlide.title}</strong>
          <p style={{ margin: "2px 0", fontSize: ".86rem" }}>{activeSlide.caption}{activeSlide.annotation ? ` — ${activeSlide.annotation}` : ""}</p>
        </div>
        <div className="db-group">
          <button className="ws-tool" disabled={!storyIndex} onClick={() => {
            const nextIdx = Math.max(0, (storyIndex ?? 0) - 1);
            setStoryIndex(nextIdx);
            const sl = slides[nextIdx];
            const bm = board.bookmarks?.find(x => x.id === sl.bookmarkId);
            if (bm) applyBookmark(bm); else change(b => selectBoardPage(b, sl.pageId), false);
          }}>Previous slide</button>
          <button className="ws-tool" disabled={(storyIndex ?? 0) + 1 >= slides.length} onClick={() => {
            const nextIdx = Math.min(slides.length - 1, (storyIndex ?? 0) + 1);
            setStoryIndex(nextIdx);
            const sl = slides[nextIdx];
            const bm = board.bookmarks?.find(x => x.id === sl.bookmarkId);
            if (bm) applyBookmark(bm); else change(b => selectBoardPage(b, sl.pageId), false);
          }}>Next slide</button>
          <button className="ws-tool" onClick={() => setStoryIndex(null)}>Exit story</button>
        </div>
      </div>
    )}

    <div className="db-pages" role="tablist" aria-label="Canvas pages">
      {pages.filter(pg => !view || !pg.hidden).map((pg, idx) => (
        <span key={pg.id} className="db-group">
          <button
            role="tab"
            aria-selected={pg.id === curPage.id}
            data-hidden={pg.hidden || undefined}
            className="db-page-tab"
            onClick={() => change(b => selectBoardPage(b, pg.id), false)}
          >
            {pg.name}{pg.hidden ? " (hidden)" : ""}
          </button>
          {!view && pg.id === curPage.id && <>
            <button className="ws-tool" aria-label="Move page left" disabled={idx === 0} onClick={() => reorderPage(idx, -1)}>←</button>
            <button className="ws-tool" aria-label="Move page right" disabled={idx === pages.length - 1} onClick={() => reorderPage(idx, 1)}>→</button>
          </>}
        </span>
      ))}
      {!view && <>
        <button className="ws-tool" onClick={addPage}>+ Page</button>
        <button className="ws-tool" onClick={async () => {
          const next = (await prompt("Rename page", curPage.name))?.trim();
          if (next) change(b => withActivePage(b, p => ({ ...p, name: next })));
        }}>Rename page</button>
        <button className="ws-tool" onClick={() => duplicatePage(curPage)}>Duplicate page</button>
        <button className="ws-tool" onClick={() => change(b => withActivePage(b, p => ({ ...p, hidden: !p.hidden })))}>{curPage.hidden ? "Show page" : "Hide page"}</button>
        {pages.length > 1 && <button className="ws-tool" onClick={() => deletePage(curPage.id)}>Delete page</button>}
      </>}
    </div>

    <Filters data={data} filters={board.filters} change={filters => change(b => ({ ...b, filters, pages: getBoardPages(b).map((pg, i) => i === 0 ? { ...pg, filters } : pg) }))} />

    <div className="db-topbar" aria-label="Chart interaction and exports">
      <div className="db-group">
        <Choice label="On chart click" value={mode} options={["Cross-filter", "Drill down"]} onChange={setMode} />
        {cross && <button className="ws-tool" onClick={() => { setCross(undefined); setDrilled(""); }}>Clear selection · {cross.field} = {cross.value}</button>}
        {(board.filters.length > 0 || Object.keys(slicers).length > 0 || cross) && (
          <button className="ws-tool" onClick={() => { setCross(undefined); setDrilled(""); setSlicers({}); change(b => ({ ...b, filters: [], nestedFilters: [] })); }}>Reset all filters</button>
        )}
        {!view && <button className="ws-primary" onClick={() => add()}>Add widget</button>}
        {!view && copiedWidget && <button className="ws-tool" onClick={() => add(copiedWidget)}>Paste widget</button>}
      </div>
      <div className="db-group">
        <button className="ws-tool" onClick={() => void exportDashboardPng(board, canvasRef.current)}>Export PNG</button>
        <button className="ws-tool" onClick={() => void exportDashboardPdf(board, data, "current", curPage.id, outputs, canvasRef.current)}>Export PDF (page)</button>
        {pages.length > 1 && <button className="ws-tool" onClick={() => void exportDashboardPdf(board, data, "all", curPage.id, outputs, canvasRef.current)}>Export PDF (all pages)</button>}
        <button className="ws-tool" onClick={() => void exportPortableDashboardJson(board, data, includeExportData)}>Export Portable JSON</button>
        <label style={{ fontSize: ".8rem", display: "inline-flex", alignItems: "center", gap: 6 }}><input type="checkbox" checked={includeExportData} onChange={e => setIncludeExportData(e.target.checked)} /> Include data</label>
      </div>
    </div>

    <div
      className={view ? "ws-dashboard-view db-shell" : "ws-builder db-shell"}
      data-view={view || (!showLeft && !showRight) || undefined}
      style={shellStyle}
    >
      {!view && showLeft && (
        <aside className="ws-panel db-side db-fields" aria-label="Fields and selection">
          <div className="db-group" style={{ justifyContent: "space-between" }}>
            <h2 style={{ border: 0, padding: 0, fontSize: ".95rem" }}>Fields &amp; Selection</h2>
            <label style={{ fontSize: ".74rem" }}>W<input type="range" min={180} max={320} value={leftPx} onChange={e => setLeftPx(Number(e.target.value))} style={{ width: 64 }} /></label>
          </div>
          <div className="ws-field-list" aria-label="Draggable dataset fields" style={{ padding: 0 }}>
            {data.columns.map(c => (
              <span key={c.name} className="ws-field-pill" draggable onDragStart={e => e.dataTransfer.setData("text/plain", c.name)}>
                <small>{numeric(c.type) ? "#" : "Aa"}</small> {c.name}
              </span>
            ))}
          </div>

          <details>
            <summary>Selection panel ({curPage.widgets.length})</summary>
            <div className="db-group" style={{ marginBlock: 6 }}>
              <button className="ws-tool" onClick={() => change(b => withActivePage(b, p => ({ ...p, widgets: tidyLayout(p.widgets) })))}>Smart tidy layout</button>
              {current && <button className="ws-tool" onClick={() => setCopiedStyle({ color: current.color, bgColor: current.bgColor, borderColor: current.borderColor, textColor: current.textColor, fontFamily: current.fontFamily, labels: current.labels, legend: current.legend })}>Copy style</button>}
              {current && copiedStyle && <button className="ws-tool" onClick={() => change(b => withActivePage(b, p => ({ ...p, widgets: p.widgets.map(w => w.id === current.id ? { ...w, ...copiedStyle } : w) })))}>Apply style</button>}
            </div>
            <div className="db-list">
              {curPage.widgets.map((w, wIdx) => (
                <div key={w.id} className="db-list-item" style={{ padding: "5px 8px" }}>
                  <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 5 }}>
                    <input type="checkbox" aria-label={`Select ${w.title || w.mapping.kind}`} checked={multiSelected.includes(w.id)}
                      onChange={e => setMultiSelected(ms => e.target.checked ? [...ms, w.id] : ms.filter(x => x !== w.id))} />
                    <button className="ws-tool" style={{ padding: "2px 6px" }} onClick={() => setSelected(w.id)}>{wIdx + 1}. {w.title || w.widgetType || w.mapping.kind}</button>
                  </label>
                  <div className="db-group">
                    <button className="ws-tool" title="Toggle visibility" onClick={() => change(b => withActivePage(b, p => ({ ...p, widgets: p.widgets.map(x => x.id === w.id ? { ...x, hidden: !x.hidden } : x) })))}>{w.hidden ? "Show" : "Hide"}</button>
                    <button className="ws-tool" title="Toggle lock" onClick={() => change(b => withActivePage(b, p => ({ ...p, widgets: p.widgets.map(x => x.id === w.id ? { ...x, locked: !x.locked } : x) })))}>{w.locked ? "Unlock" : "Lock"}</button>
                  </div>
                </div>
              ))}
            </div>
            {multiSelected.length > 1 && (
              <div className="db-group" style={{ marginTop: 6 }}>
                <button className="ws-tool" onClick={() => {
                  const gid = "grp-" + Date.now();
                  change(b => withActivePage(b, p => ({ ...p, widgets: p.widgets.map(w => multiSelected.includes(w.id) ? { ...w, groupId: gid } : w) })));
                }}>Group ({multiSelected.length})</button>
                <button className="ws-tool" onClick={() => {
                  change(b => withActivePage(b, p => ({ ...p, widgets: p.widgets.filter(w => !multiSelected.includes(w.id)) })));
                  setMultiSelected([]);
                }}>Delete selected</button>
              </div>
            )}
          </details>

          <VisualizationFilters
            label="Nested filters"
            fields={data.columns}
            filters={board.nestedFilters ?? []}
            change={next => change(b => ({ ...b, nestedFilters: next }))}
          />
        </aside>
      )}

      <div className="db-canvas-wrap">
        <section
          ref={canvasRef}
          className="ws-panel ws-canvas db-canvas-frame"
          data-preview={previewDevice}
          data-guides={gridGuides || undefined}
          style={frameStyle}
        >
          <div className="db-canvas-header">
            <div className="db-brand-head">
              {board.theme?.logoDataUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- Validated safe image data URL
                <img src={board.theme.logoDataUrl} alt="Brand logo" className="db-brand-logo" />
              )}
              <div>
                <h2 style={{ border: 0, padding: 0 }}>{board.theme?.brandTitle ? `${board.theme.brandTitle} · ` : ""}{board.name}</h2>
                <small style={{ color: "var(--soft)" }}>
                  Page: {curPage.name} · {data.name}
                  {board.lastRefreshedAt && ` · Updated ${new Date(board.lastRefreshedAt).toLocaleTimeString()}`}
                </small>
              </div>
            </div>
            {staleWarning && (
              <span className="ws-badge ws-badge-warn">Source changed — click Refresh</span>
            )}
          </div>

          {!visibleWidgets.length && <p>Add a widget to start building this dashboard.</p>}

          <DashboardGrid
            widgets={visibleWidgets}
            view={view}
            previewDevice={previewDevice}
            selectedIds={selected ? [selected, ...multiSelected] : multiSelected}
            dimmedIds={highlightDimmedIds}
            onLayout={positions => change(b => withActivePage(b, p => ({
              ...p,
              widgets: p.widgets.map(w => positions.has(w.id) ? { ...w, ...positions.get(w.id) } : w),
            })))}
            render={w => (
              <>
                <header className="ws-widget-title">
                  <strong>{resolveDynamicTitle(w, board, activeFilters, outputs[w.id]?.comparison?.primary)}</strong>
                  {!view && <button onClick={() => setSelected(w.id)}>Configure</button>}
                </header>
                {w.visualization ? (
                  <PinnedVisualization pin={w.visualization} filters={activeFilters} cross={w.interactionMode === "none" ? undefined : cross} pick={(field, value) => setCross({ field, value, mode: "equals" })} />
                ) : (
                  <DashboardWidgetBody
                    board={board}
                    widget={w}
                    data={data}
                    datasets={datasets}
                    project={project}
                    savedQueries={saved}
                    filters={activeFilters}
                    nestedFilters={activeNestedFilters}
                    cross={cross}
                    drilled={drilled === w.id}
                    scenarioMultipliers={scenarioMultipliers}
                    slicerSelections={slicerSelectionMap}
                    refreshToken={refreshToken}
                    view={view}
                    onPick={v => pick(w, v)}
                    onSlicerChange={(field, values, syncGroup, slicerMode) =>
                      setSlicers(prev => ({ ...prev, [field]: { values, syncGroup, mode: slicerMode, pageId: curPage.id } }))}
                    onNavigatePage={pageId => change(b => selectBoardPage(b, pageId), false)}
                    onApplyBookmark={bmId => {
                      const bm = board.bookmarks?.find(x => x.id === bmId);
                      if (bm) applyBookmark(bm);
                    }}
                    onScenarioChange={(measure, mult) => setScenarioMultipliers(prev => ({ ...prev, [measure]: mult }))}
                    onOutput={handleOutput}
                  />
                )}
              </>
            )}
          />
        </section>
      </div>

      {!view && showRight && (
        <aside className="ws-panel ws-inspector db-side db-inspector" aria-label="Widget and design inspector">
          <div className="db-group" style={{ justifyContent: "space-between" }}>
            <h2 style={{ border: 0, padding: 0, fontSize: ".95rem" }}>Inspector &amp; Theme</h2>
            <label style={{ fontSize: ".74rem" }}>W<input type="range" min={240} max={420} value={rightPx} onChange={e => setRightPx(Number(e.target.value))} style={{ width: 64 }} /></label>
          </div>

          <BrandThemePanel
            board={board}
            brandKits={brandKits}
            onUpdateBoard={patch => change(b => ({ ...b, ...patch }))}
            onSaveBrandKit={onSaveBrandKit}
          />

          <details>
            <summary>Custom measures ({board.measures?.length ?? 0})</summary>
            <fieldset>
              <label>Name<input placeholder="Avg price" value={measureName} onChange={e => setMeasureName(e.target.value)} /></label>
              <label>Expression<input placeholder='SUM("Revenue") / NULLIF(SUM("Units"), 0)' value={measureExpr} onChange={e => setMeasureExpr(e.target.value)} /></label>
              <button onClick={saveMeasure}>Add measure</button>
              {measureErr && <p role="alert">{measureErr}</p>}
              {(board.measures ?? []).map(ms => <p key={ms.id}><strong>{ms.name}</strong>: <code>{ms.expression}</code></p>)}
            </fieldset>
          </details>

          <h2 style={{ border: 0, padding: 0, fontSize: ".95rem" }}>Widget settings</h2>
          {current?.visualization ? (
            <fieldset>
              <legend>Visualization Studio chart</legend>
              <Link href="/workspace/data-visualization">Open Visualization Studio</Link>
              <button onClick={() => add(current)}>Duplicate widget</button>
              <button onClick={() => change(b => withActivePage(b, p => ({ ...p, widgets: p.widgets.filter(w => w.id !== selected) })))}>Remove widget</button>
            </fieldset>
          ) : current ? (
            <Inspector
              key={current.id}
              data={data}
              datasets={datasets}
              project={project}
              widget={current}
              saved={saved}
              measures={board.measures ?? []}
              pages={pages}
              bookmarks={board.bookmarks ?? []}
              apply={async widget => {
                change(b => withActivePage(b, p => ({ ...p, widgets: p.widgets.map(w => w.id === widget.id ? { ...widget, x: w.x, y: w.y, w: w.w, h: w.h } : w) })));
              }}
              duplicate={() => add(current)}
              remove={() => change(b => withActivePage(b, p => ({ ...p, widgets: p.widgets.filter(w => w.id !== selected) })))}
            />
          ) : (
            <p style={{ color: "var(--soft)", fontSize: ".84rem" }}>Select Configure on a widget.</p>
          )}
        </aside>
      )}
    </div>
  </>;
}

function Inspector({
  data,
  datasets,
  project,
  widget,
  saved,
  measures,
  pages,
  bookmarks,
  apply,
  duplicate,
  remove,
}: {
  data: Dataset;
  datasets: Dataset[];
  project?: Project;
  widget: Widget;
  saved: SavedQuery[];
  measures: NonNullable<Board["measures"]>;
  pages: { id: string; name: string }[];
  bookmarks: DashboardBookmark[];
  apply: (w: Widget) => Promise<void>;
  duplicate: () => void;
  remove: () => void;
}) {
  const [draft, setDraft] = useState(widget);
  const [schema, setSchema] = useState(data);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState<"dimension" | "measure" | "">("");

  const sourceSchema = useCallback(async (id: string) => {
    const q = saved.find(item => item.id === id);
    return q ? querySchema(data, q) : data;
  }, [data, saved]);

  useEffect(() => {
    let live = true;
    sourceSchema(widget.queryId).then(s => { if (live) setSchema(s); }).catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [sourceSchema, widget.queryId]);

  async function source(queryId: string) {
    setBusy(true);
    try {
      const s = await sourceSchema(queryId);
      setSchema(s);
      setDraft(d => ({ ...d, queryId, mapping: recommend(s), drill: "" }));
      setError("");
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }

  function handleDrop(target: "dimension" | "measure", fieldName: string) {
    setOver("");
    if (schema.columns.some(c => c.name === fieldName)) {
      setDraft(d => ({ ...d, mapping: { ...d.mapping, [target]: fieldName } }));
    }
  }

  // Keep widgetResult import referenced for report compatibility parity
  void widgetResult;

  return <>
    <fieldset disabled={busy}>
      <label>Widget title<input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
      <label>Source<select aria-label="Widget source" value={draft.queryId} onChange={e => void source(e.target.value)}><option value="">Dataset</option>{saved.map(q => <option key={q.id} value={q.id}>{q.name}</option>)}</select></label>
      <div className="ws-drop-field" data-over={over === "dimension"}
        onDragOver={e => { e.preventDefault(); setOver("dimension"); }} onDragLeave={() => setOver("")}
        onDrop={e => { e.preventDefault(); handleDrop("dimension", e.dataTransfer.getData("text/plain")); }}>
        <small>Drop field for Dimension: <strong>{draft.mapping.dimension}</strong></small>
      </div>
      <div className="ws-drop-field" data-over={over === "measure"}
        onDragOver={e => { e.preventDefault(); setOver("measure"); }} onDragLeave={() => setOver("")}
        onDrop={e => { e.preventDefault(); handleDrop("measure", e.dataTransfer.getData("text/plain")); }}>
        <small>Drop field for Measure: <strong>{draft.mapping.measure}</strong></small>
      </div>
    </fieldset>

    <MapControls disabled={busy} data={schema} m={draft.mapping} change={mapping => setDraft({ ...draft, mapping })} />

    <fieldset>
      <legend>Calculated measure &amp; Appearance</legend>
      {measures.length > 0 && (
        <label>Calculated measure
          <select aria-label="Calculated measure" value={draft.customExpr ?? ""} onChange={e => setDraft({ ...draft, customExpr: e.target.value })}>
            <option value="">Use standard aggregation</option>
            {measures.map(m => <option key={m.id} value={m.expression}>{m.name}</option>)}
          </select>
        </label>
      )}
      <label>Custom expression<input placeholder='e.g. SUM("Revenue") / COUNT(*)' value={draft.customExpr ?? ""} onChange={e => setDraft({ ...draft, customExpr: e.target.value })} /></label>
      <label>Color<input type="color" value={draft.color} onChange={e => setDraft({ ...draft, color: e.target.value })} /></label>
      <label><input type="checkbox" checked={draft.labels} onChange={e => setDraft({ ...draft, labels: e.target.checked })} /> Show labels</label>
      <label><input type="checkbox" checked={draft.legend ?? false} onChange={e => setDraft({ ...draft, legend: e.target.checked })} /> Show legend</label>
      {!draft.queryId && <label>Drill into<select aria-label="Drill into" value={draft.drill} onChange={e => setDraft({ ...draft, drill: e.target.value })}><option value="">None</option>{data.columns.filter(c => c.name !== draft.mapping.dimension).map(c => <option key={c.name}>{c.name}</option>)}</select></label>}
    </fieldset>

    <WidgetAdvancedSection
      draft={draft}
      data={data}
      datasets={datasets}
      project={project}
      pages={pages}
      bookmarks={bookmarks}
      onChange={setDraft}
    />

    <fieldset>
      <button disabled={busy} onClick={() => void apply(draft)}>Apply settings</button>
      <button onClick={duplicate}>Duplicate widget</button>
      <button onClick={remove}>Delete widget</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </>;
}
