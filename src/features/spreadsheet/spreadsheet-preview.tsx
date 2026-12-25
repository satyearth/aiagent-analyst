"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Dataset } from "@/lib/storage/catalog";
import { original as readOriginalBlob } from "@/lib/storage/catalog";
import { download } from "@/lib/exports/download";
import { page, type AdvancedFilterRule } from "@/lib/database/engine";
import { exportRows } from "@/lib/exports/export";
import { commitDataEdits, originalTransactions } from "@/lib/cleaning/preview-ops";
import { columnLetters, worksheetRow } from "@/lib/parsing/workbook-structure";
import { checkQuality } from "@/lib/analytics/data-analysis";
import { activeProjectTables } from "@/lib/analytics/workbook-analytics";
import { WorkbookBottomTabs, shortDatasetLabel } from "@/components/ui/workbook-tabs";
import { errorText } from "@/hooks/use-async-resource";
import { useDatasets } from "@/providers/dataset-provider";
import { findRootDataset, formatExcelDisplay, isNumericCol } from "./cell-format";

const MIN_WINDOW_SIZE = 250;
const ROW_HEIGHT = 30;
const OVERSCAN = 10;

export type WorkbookWorkspaceMode = "original" | "clean" | "cleaned";

export interface CellIssueHighlight {
  tone: "issue" | "warning";
  message?: string;
}

export interface WorkbookFocusTarget {
  rowIndex: number;
  colName: string;
  seq: number;
}

export interface WorkbookWorkspaceProps {
  data: Dataset;
  mode?: WorkbookWorkspaceMode;
  issueCounts?: Record<string, number>;
  /** Keyed by the source row index and column name. */
  cellHighlights?: Map<string, CellIssueHighlight>;
  focusTarget?: WorkbookFocusTarget;
  onSelectSheet?: (targetDatasetId: string) => void;
  sidePanel?: ReactNode;
  headerActions?: ReactNode;
  statusBanner?: ReactNode;
}

export function WorkbookWorkspace({
  data,
  mode = "cleaned",
  issueCounts,
  cellHighlights,
  focusTarget,
  onSelectSheet,
  sidePanel,
  headerActions,
  statusBanner,
}: WorkbookWorkspaceProps) {
  const { datasets, save, select } = useDatasets();

  const rawRoot = useMemo(() => findRootDataset(datasets, data), [datasets, data]);
  const hasCleanedVersion = rawRoot.id !== data.id;
  const versionChain = useMemo(() => {
    const rootId = rawRoot.id;
    return datasets
      .filter(d => d.id === rootId || d.rootOriginalId === rootId || findRootDataset(datasets, d).id === rootId)
      .sort((a, b) => (a.step?.at ?? 0) - (b.step?.at ?? 0));
  }, [datasets, rawRoot.id]);

  const [viewOriginalChoice, setViewOriginal] = useState(false);
  const [highlightDiff, setHighlightDiff] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [redoStack, setRedoStack] = useState<string[]>([]);

  const viewOriginal = mode === "original" || (mode === "cleaned" && hasCleanedVersion && viewOriginalChoice);
  const isReadOnlyOriginal = mode === "original" || viewOriginal || mode === "clean";
  const shownDataset = viewOriginal ? rawRoot : data;

  const [search, setSearch] = useState("");
  const [filterCol, setFilterCol] = useState("");
  const [filterOp, setFilterOp] = useState<AdvancedFilterRule["op"]>("contains");
  const [filterVal, setFilterVal] = useState("");
  const [sorting, setSorting] = useState<{ id: string; desc: boolean }[]>([]);
  const WINDOW_SIZE = Math.max(MIN_WINDOW_SIZE, Math.min(5000,Math.floor(120000 / Math.max(1,shownDataset.columns.length))));
  const [offset, setOffset] = useState(0);

  const [rows, setRows] = useState<(string | null)[][]>([]);
  const [rowIds, setRowIds] = useState<number[] | undefined>(undefined);
  const [totalCount, setTotalCount] = useState(shownDataset.rowCount);
  const [originalRows, setOriginalRows] = useState<(string | null)[][]>([]);

  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [anchorCell, setAnchorCell] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [selectedCell, setSelectedCell] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [draggingSelection, setDraggingSelection] = useState(false);
  const [editingCell, setEditingCell] = useState<{ r: number; c: number; draft: string }>();
  const [clipboardText, setClipboardText] = useState("");

  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [unresolvedCount, setUnresolvedCount] = useState<number>();
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [error, setError] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLElement>(null);
  const skipBlurSaveRef = useRef(false);

  const advFilter = useMemo(() => {
    if (!filterCol) return undefined;
    if (filterOp !== "is_null" && filterOp !== "not_null" && !filterVal.trim()) return undefined;
    return { logic: "AND" as const, rules: [{ column: filterCol, op: filterOp, value: filterVal }] };
  }, [filterCol, filterOp, filterVal]);

  useEffect(() => {
    const onUp = () => setDraggingSelection(false);
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setViewportHeight(el.clientHeight || 520);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let live = true;
    const opts = {
      search,
      filters: [],
      sorting,
      offset,
      limit: WINDOW_SIZE,
      advancedFilter: advFilter,
    };
    const windowRows = page(shownDataset, opts);
    const originals = async () => {
      if (!hasCleanedVersion || isReadOnlyOriginal || search || sorting.length || advFilter) return [];
      if (rawRoot.rowCount !== data.rowCount) return originalTransactions(rawRoot,data,(await windowRows).rows);
      return (await page(rawRoot, { search:"", filters:[], sorting:[], offset, limit:WINDOW_SIZE })).rows;
    };
    void Promise.all([windowRows, originals().catch(()=>[])]).then(
      ([res, original]) => {
        if (!live) return;
        setError("");
        setLoading(false);
        setRows(res.rows);
        setRowIds(res.rowIds);
        setTotalCount(res.count);
        setOriginalRows(original);
      },
      err => {
        if (!live) return;
        setLoading(false);
        setError(errorText(err));
      },
    );
    return () => { live = false; };
  }, [shownDataset, WINDOW_SIZE, search, sorting, offset, advFilter, hasCleanedVersion, isReadOnlyOriginal, mode, rawRoot, data, reloadTick]);

  // Start the next step after the first grid has painted. Large sheets
  // wait for explicit navigation so a scan never delays initial browsing.
  useEffect(() => {
    if (mode !== "original" || loading || data.rowCount * data.columns.length > 100_000) return;
    const timer = setTimeout(() => { void checkQuality(data).catch(() => {}); }, 100);
    return () => clearTimeout(timer);
  }, [mode, loading, data]);

  // Check remaining recommendations on the active cleaned sheet.
  useEffect(() => {
    if (mode !== "cleaned") return;
    let live = true;
    void checkQuality(data)
      .then(res => { if (live) setUnresolvedCount(res.items.filter(i=>i.category==="decision" && i.issue.kind!=="missing").length + res.genericHeaders.length); })
      .catch(() => { if (live) setUnresolvedCount(undefined); });
    return () => { live = false; };
  }, [mode, data]);

  // Reset pagination cleanly when active dataset or filters change
  useEffect(() => {
    queueMicrotask(() => {
      setOffset(0);
      setAnchorCell({ r: 0, c: 0 });
      setSelectedCell({ r: 0, c: 0 });
      setEditingCell(undefined);
    });
  }, [shownDataset.id, search, filterCol, filterOp, filterVal]);

  const lastJump=useRef<number>(0);
  // Jump straight to target row/column when user clicks an affected cell link in Smart Cleaning
  useEffect(() => {
    if (!focusTarget || lastJump.current===focusTarget.seq) return;
    if(search || filterCol || sorting.length){
      queueMicrotask(()=>{setSearch("");setFilterCol("");setFilterVal("");setSorting([]);});
      return;
    }
    lastJump.current=focusTarget.seq;
    const colIdx = shownDataset.columns.findIndex(c => c.name === focusTarget.colName);
    if (colIdx === -1) return;
    const targetWindowOffset = Math.floor(Math.max(0, focusTarget.rowIndex) / WINDOW_SIZE) * WINDOW_SIZE;
    const localRow = Math.max(0, focusTarget.rowIndex - targetWindowOffset);
    queueMicrotask(() => {
      if (targetWindowOffset !== offset) setOffset(targetWindowOffset);
      const cell = { r: localRow, c: colIdx };
      setAnchorCell(cell);
      setSelectedCell(cell);
      if (scrollRef.current) {
        scrollRef.current.scrollTop = Math.max(0, localRow * ROW_HEIGHT - 120);
        scrollRef.current.scrollLeft=Math.max(0,shownDataset.columns.slice(0,colIdx).reduce((x,c)=>x+(colWidths[c.name]??150),0)-72);
      }
    });
  }, [focusTarget, shownDataset.columns, offset, WINDOW_SIZE, search, filterCol, sorting, colWidths]);

  const origColIndex = useMemo(() => {
    const map = new Map<string, number>();
    rawRoot.columns.forEach((c, idx) => map.set(c.name.toLowerCase(), idx));
    return map;
  }, [rawRoot.columns]);

  const activeCol = shownDataset.columns[selectedCell.c];
  const activeRawVal = rows[selectedCell.r]?.[selectedCell.c] ?? null;
  const formulaMap = shownDataset.workbookFormulas ?? rawRoot.workbookFormulas;
  const sourceRow = (r:number) => rowIds?.[r] ?? offset+r;
  const range = rawRoot.workbookImportOptions;
  const firstColumn = range?.colStart ?? 1;
  const excelRow = (r:number) => worksheetRow(sourceRow(r),shownDataset.id === rawRoot.id ? range : undefined,shownDataset.workbookHeaderRow);
  const activeFormula = shownDataset.id === rawRoot.id ? formulaMap?.[`${sourceRow(selectedCell.r)}:${selectedCell.c}`] : undefined;

  const selMinR = Math.min(anchorCell.r, selectedCell.r);
  const selMaxR = Math.max(anchorCell.r, selectedCell.r);
  const selMinC = Math.min(anchorCell.c, selectedCell.c);
  const selMaxC = Math.max(anchorCell.c, selectedCell.c);
  const isRangeSelected = selMinR !== selMaxR || selMinC !== selMaxC;

  async function saveCellValue(rowIdx: number, colIdx: number, nextText: string, restoreFocus = false) {
    if (busy) return;
    if (isReadOnlyOriginal) {
      setError("Switch to Cleaned Workbook to edit cells.");
      return;
    }
    const rowId = rowIds?.[rowIdx];
    const col = data.columns[colIdx];
    if (rowId === undefined || !col) {
      setError("Cell editing requires an editable cleaned sheet.");
      return;
    }
    const oldVal = rows[rowIdx]?.[colIdx] ?? null;
    const normalizedNew = nextText === "" ? null : nextText;
    if ((oldVal ?? null) === normalizedNew) {
      setEditingCell(undefined);
      if (restoreFocus) requestAnimationFrame(() => gridRef.current?.focus());
      return;
    }
    setBusy("Saving edit…");
    setError("");
    setNotice("");
    try {
      const committed = await commitDataEdits(data, {
        edits: [{ rowId, column: col.name, oldValue: oldVal, newValue: normalizedNew }],
        operationLabel: `Edit ${col.name}`,
        affectedCount: 1,
      });
      await save(committed.dataset, committed.file);
      setRedoStack([]);
      setEditingCell(undefined);
      setReloadTick(t => t + 1);
      setNotice(`Saved change to ${col.name}.`);
      await select(committed.dataset.id);
      if (restoreFocus) requestAnimationFrame(() => gridRef.current?.focus());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function handleUndo() {
    if (!data.parentId || busy) return;
    setRedoStack(prev => [data.id, ...prev]);
    await select(data.parentId);
  }

  async function handleRedo() {
    const nextId = redoStack[0];
    if (!nextId || busy) return;
    setRedoStack(prev => prev.slice(1));
    await select(nextId);
  }

  function toggleSort(colIdx: number) {
    const id = String(colIdx);
    setSorting(prev => {
      const existing = prev.find(s => s.id === id);
      if (!existing) return [{ id, desc: false }];
      if (!existing.desc) return [{ id, desc: true }];
      return [];
    });
  }

  function startResize(colName: string, startX: number) {
    const startW = colWidths[colName] ?? 150;
    const onMove = (ev: PointerEvent) => {
      const w = Math.max(84, Math.min(480, startW + (ev.clientX - startX)));
      setColWidths(prev => ({ ...prev, [colName]: w }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  async function copySelection() {
    const lines: string[] = [];
    for (let r = selMinR; r <= selMaxR; r++) {
      const cols: string[] = [];
      for (let c = selMinC; c <= selMaxC; c++) {
        cols.push(rows[r]?.[c] ?? "");
      }
      lines.push(cols.join("\t"));
    }
    const text = lines.join("\n");
    setClipboardText(text);
    try {
      await navigator.clipboard?.writeText(text);
    } catch { /* fallback to internal clipboard */ }
    const cells = (selMaxR - selMinR + 1) * (selMaxC - selMinC + 1);
    setNotice(cells > 1 ? `Copied ${cells} cells.` : "Copied cell value.");
  }

  async function pasteToSelectedCell() {
    if (isReadOnlyOriginal) return;
    let text = clipboardText;
    try {
      const clip = await navigator.clipboard?.readText?.();
      if (clip !== undefined) text = clip;
    } catch { /* fallback to internal clipboard */ }
    if (text === undefined) return;
    const firstCell = text.split(/\r?\n/)[0]?.split("\t")[0] ?? text;
    await saveCellValue(selectedCell.r, selectedCell.c, firstCell);
  }

  async function handleExport(format: "xlsx" | "csv") {
    if (busy) return;
    setBusy(`Preparing ${format.toUpperCase()} download…`);
    setError("");
    setNotice("");
    const ac = new AbortController();
    try {
      const baseName = (data.workbookName ?? shortDatasetLabel(data)).replace(/\.[^.]+$/, "");
      const activeSheets = activeProjectTables(data, datasets);
      if (format === "xlsx" && mode === "cleaned" && activeSheets.length > 1 && data.workbookName) {
        const totalCells = activeSheets.reduce((s, d) => s + d.rowCount * d.columns.length, 0);
        if (totalCells <= 200000 && !activeSheets.some(d => d.rowCount > 1048575 || d.columns.length > 16384)) {
          const { multiSheetWorkbookExport } = await import("@/lib/exports/xlsx");
          const sheets = [];
          for (const ds of activeSheets) {
            const res = await page(ds, { search: "", filters: [], sorting: [], offset: 0, limit: ds.rowCount });
            sheets.push({
              name: shortDatasetLabel(ds),
              columns: ds.columns.map(c => c.name),
              types: ds.columns.map(c => c.type),
              rows: res.rows,
              freezeHeader: true,
              autoFilter: true,
            });
          }
          download(multiSheetWorkbookExport(sheets), `${baseName}-${activeSheets.some(s=>s.parentId)?'cleaned':'unchanged'}.xlsx`);
          setNotice(`Downloaded ${baseName}-${activeSheets.some(s=>s.parentId)?'cleaned':'unchanged'}.xlsx (values & headers only).`);
          return;
        }
      }
      const blob = await exportRows(shownDataset, format, ac.signal, msg => setBusy(msg));
      const suffix = shownDataset.parentId && !viewOriginal ? "cleaned" : "original";
      download(blob, `${baseName}-${suffix}.${format}`);
      setNotice(`Downloaded ${baseName}-${suffix}.${format}.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function handleDownloadOriginalWorkbook() {
    if (busy) return;
    setBusy("Preparing original workbook…");
    setError("");
    try {
      const blob = await readOriginalBlob(rawRoot);
      const name = rawRoot.workbookName ?? `${shortDatasetLabel(rawRoot)}.${rawRoot.format || "xlsx"}`;
      download(blob, name);
      setNotice(`Downloaded ${name}.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  function handleGridKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (editingCell) {
      if (e.key === "Escape") {
        e.preventDefault();
        setEditingCell(undefined);
      }
      return;
    }
    const maxR = Math.max(0, rows.length - 1);
    const maxC = Math.max(0, shownDataset.columns.length - 1);
    const moveTo = (nextR: number, nextC: number) => {
      const clamped = { r: Math.max(0, Math.min(maxR, nextR)), c: Math.max(0, Math.min(maxC, nextC)) };
      const grid=scrollRef.current;
      if(grid){
        const top=clamped.r*ROW_HEIGHT;
        if(top<grid.scrollTop)grid.scrollTop=top;
        if(top+ROW_HEIGHT>grid.scrollTop+grid.clientHeight-68)grid.scrollTop=top-grid.clientHeight+ROW_HEIGHT+68;
        const col=grid.querySelector<HTMLElement>(`thead tr th:nth-child(${clamped.c+2})`);
        if(col && col.offsetLeft<grid.scrollLeft+52)grid.scrollLeft=col.offsetLeft-52;
        if(col && col.offsetLeft+col.offsetWidth>grid.scrollLeft+grid.clientWidth)grid.scrollLeft=col.offsetLeft+col.offsetWidth-grid.clientWidth;
      }
      setSelectedCell(clamped);
      if (!e.shiftKey) setAnchorCell(clamped);
    };

    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveTo(selectedCell.r + 1, selectedCell.c);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveTo(selectedCell.r - 1, selectedCell.c);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      moveTo(selectedCell.r, selectedCell.c + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      moveTo(selectedCell.r, selectedCell.c - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      moveTo(selectedCell.r, 0);
    } else if (e.key === "End") {
      e.preventDefault();
      moveTo(selectedCell.r, maxC);
    } else if (e.key === "Enter" && !isReadOnlyOriginal && rows[selectedCell.r]) {
      e.preventDefault();
      setEditingCell({ r: selectedCell.r, c: selectedCell.c, draft: activeRawVal ?? "" });
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      e.preventDefault();
      void copySelection();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && !isReadOnlyOriginal) {
      e.preventDefault();
      void pasteToSelectedCell();
    }
  }

  const startVis = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endVis = Math.min(rows.length, startVis + visibleCount);
  const topPad = startVis * ROW_HEIGHT;
  const bottomPad = Math.max(0, (rows.length - endVis) * ROW_HEIGHT);

  const cellStartLabel = `${columnLetters(selMinC + firstColumn)}${excelRow(selMinR)}`;
  const cellEndLabel = `${columnLetters(selMaxC + firstColumn)}${excelRow(selMaxR)}`;
  const cellRefLabel = isRangeSelected ? `${cellStartLabel}:${cellEndLabel}` : cellStartLabel;

  const totalWindows = Math.max(1, Math.ceil(totalCount / WINDOW_SIZE));
  const currentWindow = Math.floor(offset / WINDOW_SIZE) + 1;

  const activeTables = useMemo(() => activeProjectTables(data, datasets), [data, datasets]);
  const cleanedSheets = activeTables.filter(t => Boolean(t.parentId));
  const unchangedSheets = activeTables.filter(t => !t.parentId);

  const workbookTitle = data.workbookName ?? shortDatasetLabel(data);
  const sheetTitle = shortDatasetLabel(shownDataset);
  const isPartiallyCleaned = hasCleanedVersion && (unresolvedCount ?? 0) > 0;
  const isFullyCleaned = hasCleanedVersion && unresolvedCount === 0;
  const isShowingCleaned = mode === "cleaned" && !viewOriginal && hasCleanedVersion;
  const stateLabel = mode === "original"
    ? "Original"
    : viewOriginal
      ? "Viewing Original"
      : !hasCleanedVersion
        ? "Original (Unchanged)"
        : isPartiallyCleaned
          ? "Cleaned · optional review"
          : isFullyCleaned
            ? "Cleaned"
            : "Cleaned (Reviewing)";

  const stateBadgeClass = isShowingCleaned
    ? (isPartiallyCleaned ? "wb-state-pill wb-state-partial" : "wb-state-pill wb-state-cleaned")
    : "wb-state-pill";

  const removedRowCount = Math.max(0, rawRoot.rowCount - data.rowCount);
  let correctedCellCount = 0;
  const visited = new Set<string>();
  for (let v: Dataset | undefined = data; v?.parentId && !visited.has(v.id); ) {
    visited.add(v.id);
    correctedCellCount += v.step?.affected ?? 0;
    const parentId: string = v.parentId;
    v = versionChain.find(parent => parent.id === parentId);
  }

  return (
    <div className="wb-shell" data-mode={mode}>
      <header className="wb-ribbon">
        <div className="wb-identity">
          <div className="wb-title-row">
            <h1 className="wb-book-name" title={workbookTitle}>{workbookTitle}</h1>
            <span className="wb-sheet-pill" title={sheetTitle}>{sheetTitle}</span>
            <span className={stateBadgeClass} title={isReadOnlyOriginal ? "Read-only view" : "Edits save a new version"}>
              {stateLabel}
            </span>
          </div>
          <p className="wb-meta">
            {totalCount.toLocaleString()} {totalCount === 1 ? "row" : "rows"} × {shownDataset.columns.length} columns
            {shownDataset.workbookRange ? ` · ${shownDataset.workbookRange}` : ""}
            {shownDataset.workbookFormulaCount ? ` · ${shownDataset.workbookFormulaCount} formulas preserved` : ""}
            {mode !== "original" && correctedCellCount > 0 && ` · ${correctedCellCount.toLocaleString()} edits`}
            {mode !== "original" && removedRowCount > 0 && ` · ${removedRowCount === 1 ? "1 row removed" : `${removedRowCount.toLocaleString()} rows removed`}`}
          </p>
        </div>

        <div className="wb-ribbon-actions">
          {mode === "cleaned" && data.parentId && (
            <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleUndo()}>
              Undo
            </button>
          )}
          {mode === "cleaned" && redoStack.length > 0 && (
            <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleRedo()}>
              Redo
            </button>
          )}
          {mode === "cleaned" && versionChain.length > 1 && (
            <button
              type="button"
              className="ws-tool"
              aria-expanded={showHistory}
              onClick={() => setShowHistory(v => !v)}
            >
              History ({versionChain.length})
            </button>
          )}
          {mode === "cleaned" && (
            <>
              <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleExport("xlsx")} aria-label={cleanedSheets.length ? "Download cleaned Excel" : "Download unchanged data (Excel)"}>
                <span className="wide-label">{cleanedSheets.length ? "Download cleaned Excel" : "Download unchanged data (Excel)"}</span>
                <span className="narrow-label">Excel</span>
              </button>
              <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleDownloadOriginalWorkbook()} aria-label="Download original">
                <span className="wide-label">Download original</span><span className="narrow-label">Original</span>
              </button>
            </>
          )}
          {mode !== "cleaned" && (
            <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleDownloadOriginalWorkbook()}>
              Download original
            </button>
          )}
          {headerActions}
          {mode === "original" && (
            <Link className="ws-primary" href="/clean">
              Clean workbook
            </Link>
          )}
          {mode === "cleaned" && (
            <Link className="ws-primary" href="/dashboard">
              Generate Dashboard
            </Link>
          )}
        </div>
      </header>

      {showHistory && versionChain.length > 1 && (
        <section className="wb-history-bar" aria-label="Cleaning history">
          <span className="bn-soft">Versions:</span>
          {Array.isArray(data.transformStep?.params.steps) && (
            <details>
              <summary>Applied steps</summary>
              <ol>
                {data.transformStep.params.steps.map((step,i)=>step?.cleaning && (
                  <li key={i}>{String(step.cleaning.op)} · {String(step.cleaning.column)}</li>
                ))}
              </ol>
            </details>
          )}
          {versionChain.map((ver, idx) => (
            <button
              key={ver.id}
              type="button"
              className="ss-history-chip"
              aria-current={ver.id === data.id ? "true" : undefined}
              onClick={() => {
                setViewOriginal(false);
                void select(ver.id);
              }}
            >
              {idx + 1}. {ver.step?.label ?? "Original"} ({ver.rowCount.toLocaleString()})
            </button>
          ))}
        </section>
      )}

      <div className="wb-toolbar" role="group" aria-label="Worksheet tools">
        <div className="ss-toolbar-group">
          <input
            type="search"
            aria-label="Search cells"
            placeholder="Search…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <select
            aria-label="Filter column"
            value={filterCol}
            onChange={e => setFilterCol(e.target.value)}
          >
            <option value="">All columns</option>
            {shownDataset.columns.map(col => (
              <option key={col.name} value={col.name}>{col.name}</option>
            ))}
          </select>
          {filterCol && (
            <>
              <select
                aria-label="Filter condition"
                value={filterOp}
                onChange={e => setFilterOp(e.target.value as AdvancedFilterRule["op"])}
              >
                <option value="contains">Contains</option>
                <option value="equals">Equals</option>
                <option value="gt">Greater than</option>
                <option value="lt">Less than</option>
                <option value="is_null">Is missing</option>
                <option value="not_null">Not missing</option>
              </select>
              {filterOp !== "is_null" && filterOp !== "not_null" && (
                <input
                  type="text"
                  aria-label="Filter value"
                  placeholder="Value…"
                  value={filterVal}
                  onChange={e => setFilterVal(e.target.value)}
                />
              )}
              <button
                type="button"
                className="ws-tool"
                onClick={() => { setFilterCol(""); setFilterVal(""); }}
              >
                Clear
              </button>
            </>
          )}
        </div>

        <div className="ss-toolbar-group">
          {mode === "cleaned" && hasCleanedVersion && (
            <>
              <div className="ws-segmented" role="group" aria-label="Workbook version comparison">
                <button type="button" aria-pressed={!viewOriginal} onClick={() => setViewOriginal(false)}>
                  Cleaned
                </button>
                <button type="button" aria-pressed={viewOriginal} onClick={() => setViewOriginal(true)}>
                  Original
                </button>
              </div>
              {!viewOriginal && (
                <label className="bn-check" style={{ fontSize: "0.8rem" }}>
                  <input type="checkbox" checked={highlightDiff} onChange={e => setHighlightDiff(e.target.checked)} />
                  <span>Highlight changes</span>
                </label>
              )}
            </>
          )}
          <button type="button" className="ws-tool" title="Copy selected cells (Ctrl+C)" disabled={!rows.length || loading} onClick={() => void copySelection()}>Copy</button>
          {!isReadOnlyOriginal && (
            <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void pasteToSelectedCell()}>Paste</button>
          )}
        </div>
      </div>

      <div className="wb-formula-bar">
        <span className="ss-cell-ref" title="Selected cell or range">{cellRefLabel}</span>
        <span className="wb-formula-col" title={activeCol?.name}>{activeCol?.name ?? ""}</span>
        {activeFormula && (
          <span className="wb-formula-fx" title={activeFormula}>
            fx {activeFormula}
          </span>
        )}
        <input
          type="text"
          className="ss-formula-input"
          aria-label="Selected cell value"
          readOnly={isReadOnlyOriginal}
          placeholder={activeRawVal === null || activeRawVal === "" ? "(empty cell)" : undefined}
          value={
            editingCell && editingCell.r === selectedCell.r && editingCell.c === selectedCell.c
              ? editingCell.draft
              : (activeRawVal ?? "")
          }
          onChange={e => setEditingCell({ r: selectedCell.r, c: selectedCell.c, draft: e.target.value })}
          onKeyDown={e => {
            if (e.key === "Enter" && editingCell) {
              e.preventDefault();
              void saveCellValue(editingCell.r, editingCell.c, editingCell.draft, true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              setEditingCell(undefined);
              requestAnimationFrame(() => gridRef.current?.focus());
            }
          }}
        />
      </div>

      {mode === "cleaned" && (
        <div className="wb-cleaned-bar" role="region" aria-label="Cleaning summary">
          <span>
            {cleanedSheets.length > 0
              ? `Cleaned: ${cleanedSheets.map(shortDatasetLabel).join(", ")}`
              : "Workbook unchanged"}
            {cleanedSheets.length>0 && unchangedSheets.length > 0 && ` · Unchanged: ${unchangedSheets.map(shortDatasetLabel).join(", ")}`}
          </span>
          <span>
            {correctedCellCount > 0 ? `${correctedCellCount.toLocaleString()} edits` : "No edits on this sheet"}
            {removedRowCount > 0 ? ` · ${removedRowCount === 1 ? "1 row removed" : `${removedRowCount.toLocaleString()} rows removed`}` : ""}
            {unresolvedCount !== undefined && unresolvedCount > 0
              ? ` · ${unresolvedCount} optional ${unresolvedCount === 1 ? "check" : "checks"}`
              : ""}
          </span>
          {Boolean(unresolvedCount) && (
            <Link href="/clean" className="wb-cleaned-fix-link">Inspect checks</Link>
          )}
        </div>
      )}

      {statusBanner}
      {(busy || notice || error) && (
        <div className="wb-alerts">
          {busy && <p role="status" className="bn-message">{busy}</p>}
          {notice && <div className="bn-message" role="status">{notice}
            <button type="button" className="ws-tool ws-ghost" onClick={() => setNotice("")}>Dismiss</button>
          </div>}
          {error && <p role="alert" className="bn-message">{error}</p>}
        </div>
      )}

      <div className={sidePanel ? "wb-body wb-body-split" : "wb-body"}>
        <div className="wb-grid-pane">
          <section ref={gridRef} className="wb-grid-shell" aria-label="Excel worksheet grid" tabIndex={0} onKeyDown={handleGridKeyDown}>
            <div
              ref={scrollRef}
              className="wb-grid-scroll"
              onScroll={e => setScrollTop(e.currentTarget.scrollTop)}
            >
              <table className="ss-table" aria-label={sheetTitle} aria-busy={loading}>
                <thead>
                  <tr className="ss-letters">
                    <th className="ss-corner" scope="col">#</th>
                    {shownDataset.columns.map((col, idx) => (
                      <th data-active={selectedCell.c === idx} key={`letter:${col.name}`} scope="col" style={{ width: colWidths[col.name] ?? 150, minWidth: 84 }}>
                        {columnLetters(idx + firstColumn)}
                      </th>
                    ))}
                  </tr>
                  <tr className="ss-headers">
                    <th className="ss-corner" scope="col">Row</th>
                    {shownDataset.columns.map((col, idx) => {
                      const sort = sorting.find(s => s.id === String(idx));

                      return (
                        <th
                          key={col.name}
                          scope="col"
                          aria-sort={sort ? sort.desc ? "descending" : "ascending" : undefined}
                          style={{ width: colWidths[col.name] ?? 150, minWidth: 84 }}
                        >
                          <div className="ss-th-inner">
                            <button
                              type="button"
                              className="ss-sort-btn"
                              title={`Sort by ${col.name}`}
                              onClick={() => toggleSort(idx)}
                            >
                              <span>{col.name}</span>
                              {sort && <span className="ss-sort-ind">{sort.desc ? "↓" : "↑"}</span>}
                            </button>
                            <span
                              className="ss-resize-handle"
                              role="separator"
                              aria-orientation="vertical"
                              aria-label={`Resize ${col.name}`}
                              tabIndex={0}
                              aria-valuemin={84}
                              aria-valuemax={480}
                              aria-valuenow={colWidths[col.name]??150}
                              onKeyDown={e=>{
                                if(e.key!=="ArrowLeft" && e.key!=="ArrowRight")return;
                                e.preventDefault();
                                e.stopPropagation();
                                const delta=e.key==="ArrowLeft"?-16:16;
                                setColWidths(prev=>({...prev,[col.name]:Math.max(84,Math.min(480,(prev[col.name]??150)+delta))}));
                              }}
                              onPointerDown={e => { e.preventDefault(); startResize(col.name, e.clientX); }}
                            />
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {topPad > 0 && (
                    <tr aria-hidden="true">
                      <td colSpan={shownDataset.columns.length + 1} style={{ height: topPad, border: 0 }} />
                    </tr>
                  )}
                  {rows.slice(startVis, endVis).map((row, idxOffset) => {
                    const rIdx = startVis + idxOffset;
                    const globalRow = sourceRow(rIdx);
                    const rowNum = excelRow(rIdx);
                    return (
                      <tr key={rowNum}>
                        <th scope="row" className="ss-rownum" data-active={selectedCell.r === rIdx}>{rowNum}</th>
                        {shownDataset.columns.map((col, cIdx) => {
                          const raw = row[cIdx] ?? null;
                          const isPrimarySel = selectedCell.r === rIdx && selectedCell.c === cIdx;
                          const inRange = rIdx >= selMinR && rIdx <= selMaxR && cIdx >= selMinC && cIdx <= selMaxC;
                          const isEditing = editingCell?.r === rIdx && editingCell?.c === cIdx;
                          const origIdx = origColIndex.get(col.name.toLowerCase());
                          const origVal = !isReadOnlyOriginal && highlightDiff && hasCleanedVersion && origIdx !== undefined && originalRows[rIdx]?.length
                            ? (originalRows[rIdx][origIdx] ?? null)
                            : undefined;
                          const equivalentNumber = isNumericCol(col.type) && origVal && raw && /^-?\d+(?:\.\d+)?$/.test(origVal)
                            && origVal.replace(/\.0+$/, "") === raw.replace(/\.0+$/, "");
                          const isChanged = origVal !== undefined && !equivalentNumber && (origVal ?? "") !== (raw ?? "");
                          const isMissing = raw === null || raw === "";
                          const cellIssue = cellHighlights?.get(`${globalRow}:${col.name}`);

                          return (
                            <td
                              key={col.name}
                              className={isNumericCol(col.type) || (/amount|price|cost|budget/i.test(col.name) && /[0-9]/.test(raw??"")) ? "ss-cell ss-cell-num" : "ss-cell"}
                              data-selected={isPrimarySel}
                              data-in-range={inRange && !isPrimarySel ? "true" : undefined}
                              data-changed={isChanged}
                              data-issue={cellIssue && !isChanged ? cellIssue.tone : undefined}
                              data-missing={isMissing ? "true" : undefined}
                              style={{ width: colWidths[col.name] ?? 150, maxWidth: colWidths[col.name] ?? 150 }}
                              onMouseDown={e => {
                                const target = { r: rIdx, c: cIdx };
                                if (e.shiftKey) {
                                  setSelectedCell(target);
                                } else {
                                  setAnchorCell(target);
                                  setSelectedCell(target);
                                  setDraggingSelection(true);
                                }
                              }}
                              onMouseEnter={() => {
                                if (draggingSelection) setSelectedCell({ r: rIdx, c: cIdx });
                              }}
                              onDoubleClick={() => {
                                if (!isReadOnlyOriginal) setEditingCell({ r: rIdx, c: cIdx, draft: raw ?? "" });
                              }}
                            >
                              {isEditing ? (
                                <input
                                  type="text"
                                  className="ss-cell-input"
                                  aria-label={`Edit ${col.name} row ${rowNum}`}
                                  autoFocus
                                  value={editingCell.draft}
                                  onChange={e => setEditingCell({ r: rIdx, c: cIdx, draft: e.target.value })}
                                  onBlur={() => {
                                    if (skipBlurSaveRef.current) {
                                      skipBlurSaveRef.current = false;
                                      return;
                                    }
                                    void saveCellValue(rIdx, cIdx, editingCell.draft);
                                  }}
                                  onKeyDown={e => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      skipBlurSaveRef.current = true;
                                      void saveCellValue(rIdx, cIdx, editingCell.draft, true);
                                    } else if (e.key === "Escape") {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      skipBlurSaveRef.current = true;
                                      setEditingCell(undefined);
                                      requestAnimationFrame(() => gridRef.current?.focus());
                                    }
                                  }}
                                />
                              ) : (
                                <span
                                  className="ss-cell-text"
                                  title={isChanged ? `Original: ${origVal ?? "(blank)"} → ${raw ?? "(blank)"}` : cellIssue?.message ?? raw ?? "Missing value"}
                                >
                                  {isMissing ? "—" : formatExcelDisplay(raw, col.type, col.name)}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                  {bottomPad > 0 && (
                    <tr aria-hidden="true">
                      <td colSpan={shownDataset.columns.length + 1} style={{ height: bottomPad, border: 0 }} />
                    </tr>
                  )}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={shownDataset.columns.length + 1} style={{ padding: 24, textAlign: "center", color: "var(--soft)" }}>
                        {loading ? "Loading worksheet rows…" : "No rows match your current search or filter."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <footer className="ss-grid-foot">
              <span>
                Showing {rows.length ? (offset + 1).toLocaleString() : 0}–{(offset + rows.length).toLocaleString()} of {totalCount.toLocaleString()} rows
                {mode === "cleaned" && hasCleanedVersion && highlightDiff && !viewOriginal
                  ? search || sorting.length || advFilter ? " · Clear search, filters and sorting to compare" : " · Green highlight = updated value"
                  : ""}
                {mode === "clean" && cellHighlights?.size ? " · Highlighted cells need review" : ""}
              </span>
              {totalWindows > 1 && (
                <div className="ss-toolbar-group">
                  <button
                    type="button"
                    className="ws-tool"
                    disabled={offset === 0}
                    onClick={() => setOffset(o => Math.max(0, o - WINDOW_SIZE))}
                  >
                    Previous {WINDOW_SIZE}
                  </button>
                  <span>Page {currentWindow} of {totalWindows}</span>
                  <button
                    type="button"
                    className="ws-tool"
                    disabled={offset + WINDOW_SIZE >= totalCount}
                    onClick={() => setOffset(o => o + WINDOW_SIZE)}
                  >
                    Next {WINDOW_SIZE}
                  </button>
                </div>
              )}
            </footer>
          </section>

          <WorkbookBottomTabs
            data={shownDataset}
            preferOriginal={mode === "original" || viewOriginal}
            issueCounts={issueCounts}
            onSelectSheet={onSelectSheet}
          />
        </div>

        {sidePanel && (
          <aside className="wb-side-panel" aria-label="Smart cleaning recommendations">
            {sidePanel}
          </aside>
        )}
      </div>
    </div>
  );
}
