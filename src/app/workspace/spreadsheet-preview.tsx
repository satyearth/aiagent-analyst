"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dataset } from "@/lib/data/catalog";
import { download } from "@/lib/data/download";
import { page, type AdvancedFilterRule } from "@/lib/data/engine";
import { exportRows } from "@/lib/data/export";
import { commitDataEdits, compareDatasets, type ComparisonReport } from "@/lib/data/preview-ops";
import { columnLetters } from "@/lib/data/workbook-structure";
import { WorkbookTabs, errorText, shortDatasetLabel } from "./beginner-ui";
import { useDatasets } from "./datasets";

const WINDOW_SIZE = 250;
const ROW_HEIGHT = 30;
const OVERSCAN = 10;

function findRootDataset(datasets: Dataset[], current: Dataset): Dataset {
  const byId = new Map(datasets.map(d => [d.id, d]));
  let cursor: Dataset | undefined = current;
  const visited = new Set<string>();
  while (cursor?.parentId && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    const parent = byId.get(cursor.parentId);
    if (!parent) break;
    cursor = parent;
  }
  return cursor ?? current;
}

function isNumericCol(type: string) {
  return /INT|DOUBLE|FLOAT|DECIMAL|REAL|HUGEINT/i.test(type);
}

function isIdLikeCol(name: string) {
  return /\b(id|code|zip|postal|year|phone|no|number|sku)\b/i.test(name);
}

function formatExcelDisplay(raw: string | null, type: string, colName: string): string {
  if (raw === null || raw === "") return "";
  const isoMidnight = raw.match(/^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.\d+)?Z?$/);
  if (isoMidnight) return isoMidnight[1];
  const timestamp = raw.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):\d{2}(?:\.\d+)?Z?$/);
  if (timestamp) return `${timestamp[1]} ${timestamp[2]}`;
  if (isNumericCol(type) && !isIdLikeCol(colName) && /^-?\d+(?:\.\d+)?$/.test(raw)) {
    const n = Number(raw);
    if (Number.isFinite(n)) return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
  }
  return raw;
}

export function SpreadsheetPreview({ data }: { data: Dataset }) {
  const { datasets, save, select } = useDatasets();

  const rawRoot = useMemo(() => findRootDataset(datasets, data), [datasets, data]);
  const hasOriginal = rawRoot.id !== data.id;
  const versionChain = useMemo(() => {
    const rootId = rawRoot.id;
    return datasets
      .filter(d => d.id === rootId || d.rootOriginalId === rootId || findRootDataset(datasets, d).id === rootId)
      .sort((a, b) => (a.step?.at ?? 0) - (b.step?.at ?? 0));
  }, [datasets, rawRoot.id]);

  const [viewOriginal, setViewOriginal] = useState(false);
  const [highlightDiff, setHighlightDiff] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const shownDataset = viewOriginal && hasOriginal ? rawRoot : data;

  const [search, setSearch] = useState("");
  const [filterCol, setFilterCol] = useState("");
  const [filterOp, setFilterOp] = useState<AdvancedFilterRule["op"]>("contains");
  const [filterVal, setFilterVal] = useState("");
  const [sorting, setSorting] = useState<{ id: string; desc: boolean }[]>([]);
  const [offset, setOffset] = useState(0);

  const [rows, setRows] = useState<(string | null)[][]>([]);
  const [rowIds, setRowIds] = useState<number[] | undefined>(undefined);
  const [totalCount, setTotalCount] = useState(shownDataset.rowCount);
  const [originalRows, setOriginalRows] = useState<(string | null)[][]>([]);
  const [comparison, setComparison] = useState<ComparisonReport>();

  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [selectedCell, setSelectedCell] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [editingCell, setEditingCell] = useState<{ r: number; c: number; draft: string }>();
  const [clipboardText, setClipboardText] = useState("");

  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);
  const scrollRef = useRef<HTMLDivElement>(null);

  const advFilter = useMemo(() => {
    if (!filterCol) return undefined;
    if (filterOp !== "is_null" && filterOp !== "not_null" && !filterVal.trim()) return undefined;
    return { logic: "AND" as const, rules: [{ column: filterCol, op: filterOp, value: filterVal }] };
  }, [filterCol, filterOp, filterVal]);

  // Measure viewport height cleanly for virtualization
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

  // Load visible page from DuckDB + original reference page for diff highlighting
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
    void Promise.all([
      page(shownDataset, opts),
      hasOriginal && !viewOriginal
        ? page(rawRoot, { search: "", filters: [], sorting: [], offset, limit: WINDOW_SIZE }).catch(() => undefined)
        : Promise.resolve(undefined),
      hasOriginal
        ? compareDatasets(rawRoot, data).catch(() => undefined)
        : Promise.resolve(undefined),
    ]).then(
      ([res, origRes, comp]) => {
        if (!live) return;
        setError("");
        setLoading(false);
        setRows(res.rows);
        setRowIds(res.rowIds);
        setTotalCount(res.count);
        setOriginalRows(origRes?.rows ?? []);
        setComparison(comp);
      },
      err => {
        if (!live) return;
        setLoading(false);
        setError(errorText(err));
      },
    );
    return () => { live = false; };
  }, [shownDataset, search, sorting, offset, advFilter, hasOriginal, viewOriginal, rawRoot, data, reloadTick]);

  // Reset pagination when dataset or filters change
  useEffect(() => {
    queueMicrotask(() => setOffset(0));
  }, [shownDataset.id, search, filterCol, filterOp, filterVal]);

  const origColIndex = useMemo(() => {
    const map = new Map<string, number>();
    rawRoot.columns.forEach((c, idx) => map.set(c.name.toLowerCase(), idx));
    return map;
  }, [rawRoot.columns]);

  const activeCol = shownDataset.columns[selectedCell.c];
  const activeRawVal = rows[selectedCell.r]?.[selectedCell.c] ?? null;

  async function saveCellValue(rowIdx: number, colIdx: number, nextText: string) {
    if (busy) return;
    if (viewOriginal) {
      setError("Switch back to Cleaned view to edit cells.");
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
    const startW = colWidths[colName] ?? 156;
    const onMove = (ev: MouseEvent) => {
      const w = Math.max(84, Math.min(480, startW + (ev.clientX - startX)));
      setColWidths(prev => ({ ...prev, [colName]: w }));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  async function copySelectedCell() {
    const text = activeRawVal ?? "";
    setClipboardText(text);
    try {
      await navigator.clipboard?.writeText(text);
      setNotice("Copied cell value.");
    } catch {
      setNotice("Copied cell value.");
    }
  }

  async function pasteToSelectedCell() {
    let text = clipboardText;
    try {
      const clip = await navigator.clipboard?.readText?.();
      if (clip !== undefined) text = clip;
    } catch { /* fallback to internal clipboard */ }
    if (text === undefined) return;
    await saveCellValue(selectedCell.r, selectedCell.c, text);
  }

  async function handleExport(format: "xlsx" | "csv") {
    if (busy) return;
    setBusy(`Preparing ${format.toUpperCase()} download…`);
    setError("");
    setNotice("");
    const ac = new AbortController();
    try {
      const blob = await exportRows(data, format, ac.signal, msg => setBusy(msg));
      const baseName = (data.workbookName ?? shortDatasetLabel(data)).replace(/\.[^.]+$/, "");
      download(blob, `${baseName}-cleaned.${format}`);
      setNotice(`Downloaded ${baseName}-cleaned.${format} locally.`);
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
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedCell(s => ({ r: Math.min(maxR, s.r + 1), c: s.c }));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedCell(s => ({ r: Math.max(0, s.r - 1), c: s.c }));
    } else if (e.key === "ArrowRight" || e.key === "Tab") {
      e.preventDefault();
      setSelectedCell(s => ({ r: s.r, c: Math.min(maxC, s.c + 1) }));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setSelectedCell(s => ({ r: s.r, c: Math.max(0, s.c - 1) }));
    } else if (e.key === "Enter" && !viewOriginal && rows[selectedCell.r]) {
      e.preventDefault();
      setEditingCell({ r: selectedCell.r, c: selectedCell.c, draft: activeRawVal ?? "" });
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      e.preventDefault();
      void copySelectedCell();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && !viewOriginal) {
      e.preventDefault();
      void pasteToSelectedCell();
    }
  }

  // Row virtualization bounds
  const startVis = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endVis = Math.min(rows.length, startVis + visibleCount);
  const topPad = startVis * ROW_HEIGHT;
  const bottomPad = Math.max(0, (rows.length - endVis) * ROW_HEIGHT);

  const cellRefLabel = `${columnLetters(selectedCell.c + 1)}${offset + selectedCell.r + 1}`;
  const totalWindows = Math.max(1, Math.ceil(totalCount / WINDOW_SIZE));
  const currentWindow = Math.floor(offset / WINDOW_SIZE) + 1;

  return (
    <div className="ss-page">
      <header className="ss-head">
        <div className="ss-head-title">
          <h1>Cleaned Data</h1>
          <p className="ss-head-meta">
            {shortDatasetLabel(shownDataset)} · {totalCount.toLocaleString()} {totalCount === 1 ? "row" : "rows"} × {shownDataset.columns.length} columns
            {comparison && ` · ${comparison.rawRows.toLocaleString()} original → ${comparison.currentRows.toLocaleString()} cleaned rows`}
          </p>
        </div>

        <div className="ss-head-actions">
          {data.parentId && (
            <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleUndo()}>
              Undo
            </button>
          )}
          {redoStack.length > 0 && (
            <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleRedo()}>
              Redo
            </button>
          )}
          {versionChain.length > 1 && (
            <button
              type="button"
              className="ws-tool"
              aria-expanded={showHistory}
              onClick={() => setShowHistory(v => !v)}
            >
              History ({versionChain.length})
            </button>
          )}
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleExport("xlsx")}>
            Download Excel (.xlsx)
          </button>
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleExport("csv")}>
            Download CSV
          </button>
          <Link className="ws-primary" href="/dashboard">
            Proceed to dashboard
          </Link>
        </div>
      </header>

      <WorkbookTabs data={data} />

      {showHistory && versionChain.length > 1 && (
        <section className="ss-history-panel" aria-label="Cleaning history">
          <span className="bn-soft">Versions:</span>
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

      <div className="ss-toolbar">
        <div className="ss-toolbar-group">
          <input
            type="search"
            aria-label="Search spreadsheet cells"
            placeholder="Search rows…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <select aria-label="Filter column" value={filterCol} onChange={e => setFilterCol(e.target.value)}>
            <option value="">All columns</option>
            {shownDataset.columns.map(c => (
              <option key={c.name} value={c.name}>{c.name}</option>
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
                <option value="is_null">Is blank</option>
                <option value="not_null">Not blank</option>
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
          {hasOriginal && (
            <>
              <div className="ws-segmented" role="group" aria-label="Dataset version toggle">
                <button type="button" aria-pressed={!viewOriginal} onClick={() => setViewOriginal(false)}>
                  Cleaned
                </button>
                <button type="button" aria-pressed={viewOriginal} onClick={() => setViewOriginal(true)}>
                  Original
                </button>
              </div>
              {!viewOriginal && (
                <label className="bn-check" style={{ fontSize: "0.82rem" }}>
                  <input type="checkbox" checked={highlightDiff} onChange={e => setHighlightDiff(e.target.checked)} />
                  <span>Highlight changes</span>
                </label>
              )}
            </>
          )}
        </div>
      </div>

      <div className="ss-formula-bar">
        <span className="ss-cell-ref" title="Selected cell">{cellRefLabel}</span>
        <span className="bn-soft" style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>
          {activeCol?.name ?? ""}
        </span>
        <input
          type="text"
          className="ss-formula-input"
          aria-label="Selected cell value"
          readOnly={viewOriginal}
          value={
            editingCell && editingCell.r === selectedCell.r && editingCell.c === selectedCell.c
              ? editingCell.draft
              : (activeRawVal ?? "")
          }
          onChange={e => setEditingCell({ r: selectedCell.r, c: selectedCell.c, draft: e.target.value })}
          onKeyDown={e => {
            if (e.key === "Enter" && editingCell) {
              e.preventDefault();
              void saveCellValue(editingCell.r, editingCell.c, editingCell.draft);
            } else if (e.key === "Escape") {
              setEditingCell(undefined);
            }
          }}
        />
        <button type="button" className="ws-tool" onClick={() => void copySelectedCell()}>Copy</button>
        {!viewOriginal && (
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void pasteToSelectedCell()}>Paste</button>
        )}
      </div>

      {busy && <p role="status" className="bn-message">{busy}</p>}
      {notice && <p role="status" className="bn-message">{notice}</p>}
      {error && <p role="alert" className="bn-message">{error}</p>}

      <section className="ss-grid-shell" aria-label="Spreadsheet table" tabIndex={0} onKeyDown={handleGridKeyDown}>
        <div
          ref={scrollRef}
          className="ss-grid-scroll"
          onScroll={e => setScrollTop(e.currentTarget.scrollTop)}
        >
          <table className="ss-table">
            <thead>
              <tr className="ss-letters">
                <th className="ss-corner" scope="col">#</th>
                {shownDataset.columns.map((col, idx) => (
                  <th key={`letter:${col.name}`} scope="col" style={{ width: colWidths[col.name] ?? 156, minWidth: 84 }}>
                    {columnLetters(idx + 1)}
                  </th>
                ))}
              </tr>
              <tr className="ss-headers">
                <th className="ss-corner" scope="col">Row</th>
                {shownDataset.columns.map((col, idx) => {
                  const sort = sorting.find(s => s.id === String(idx));
                  return (
                    <th key={col.name} scope="col" style={{ width: colWidths[col.name] ?? 156, minWidth: 84 }}>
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
                          onMouseDown={e => { e.preventDefault(); startResize(col.name, e.clientX); }}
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
                const rowNum = offset + rIdx + 1;
                return (
                  <tr key={rowNum}>
                    <th scope="row" className="ss-rownum">{rowNum}</th>
                    {shownDataset.columns.map((col, cIdx) => {
                      const raw = row[cIdx] ?? null;
                      const isSel = selectedCell.r === rIdx && selectedCell.c === cIdx;
                      const isEditing = editingCell?.r === rIdx && editingCell?.c === cIdx;
                      const origIdx = origColIndex.get(col.name.toLowerCase());
                      const origVal = !viewOriginal && highlightDiff && hasOriginal && origIdx !== undefined && originalRows[rIdx]
                        ? (originalRows[rIdx][origIdx] ?? null)
                        : undefined;
                      const isChanged = origVal !== undefined && !search && !sorting.length && !advFilter && (origVal ?? "") !== (raw ?? "");

                      return (
                        <td
                          key={col.name}
                          className={isNumericCol(col.type) ? "ss-cell ss-cell-num" : "ss-cell"}
                          data-selected={isSel}
                          data-changed={isChanged}
                          style={{ width: colWidths[col.name] ?? 156, maxWidth: colWidths[col.name] ?? 156 }}
                          onClick={() => setSelectedCell({ r: rIdx, c: cIdx })}
                          onDoubleClick={() => {
                            if (!viewOriginal) setEditingCell({ r: rIdx, c: cIdx, draft: raw ?? "" });
                          }}
                        >
                          {isEditing ? (
                            <input
                              type="text"
                              className="ss-cell-input"
                              autoFocus
                              value={editingCell.draft}
                              onChange={e => setEditingCell({ r: rIdx, c: cIdx, draft: e.target.value })}
                              onBlur={() => void saveCellValue(rIdx, cIdx, editingCell.draft)}
                              onKeyDown={e => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void saveCellValue(rIdx, cIdx, editingCell.draft);
                                } else if (e.key === "Escape") {
                                  setEditingCell(undefined);
                                }
                              }}
                            />
                          ) : (
                            <span className="ss-cell-text" title={raw ?? ""}>
                              {formatExcelDisplay(raw, col.type, col.name)}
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
                    {loading ? "Loading spreadsheet rows…" : "No rows match your current search or filter."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <footer className="ss-grid-foot">
          <span>
            Showing {rows.length ? (offset + 1).toLocaleString() : 0}–{(offset + rows.length).toLocaleString()} of {totalCount.toLocaleString()} rows
            {hasOriginal && highlightDiff && !viewOriginal ? " · Green highlight = updated value" : ""}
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
    </div>
  );
}
