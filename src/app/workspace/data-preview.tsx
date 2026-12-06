"use client";

import { ImportState, LoadingState } from "./workspace-state";
import { numeric } from "@/lib/data/analytics";

import { ExportControls } from "./export-controls";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  getCoreRowModel,
  useReactTable,
  type ColumnFiltersState,
  type ColumnOrderState,
  type ColumnSizingState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import type { Dataset } from "@/lib/data/catalog";
import type { AdvancedFilterRule, RangeFilter } from "@/lib/data/engine";
import {
  compareDatasets,
  commitDataEdits,
  evaluateCellTone,
  loadColumnMiniProfiles,
  previewFindReplace,
  type ColumnMiniProfile,
  type ComparisonReport,
  type ConditionalRule,
  type EditPreviewSummary,
  type FindReplaceSpec,
  type PendingCellEdit,
} from "@/lib/data/preview-ops";
import { useDatasets } from "./datasets";

const typeBadge = (type: string) => {
  if (/INT|DOUBLE|FLOAT|DECIMAL|REAL/i.test(type)) return "#";
  if (/DATE|TIME/i.test(type)) return "Cal";
  if (/BOOL/i.test(type)) return "T/F";
  return "Aa";
};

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

export function DataPreview() {
  const { datasets, active, ready, select, save } = useDatasets();
  const [compareOpen, setCompareOpen] = useState(false);
  const [comparison, setComparison] = useState<ComparisonReport>();
  const [compareBusy, setCompareBusy] = useState(false);

  const versionChain = useMemo(() => {
    if (!active) return [];
    const rootId = findRootDataset(datasets, active).id;
    return datasets.filter(d => d.id === rootId || d.rootOriginalId === rootId || findRootDataset(datasets, d).id === rootId);
  }, [datasets, active]);

  const rawRoot = useMemo(() => (active ? findRootDataset(datasets, active) : undefined), [datasets, active]);
  const hasCleanedDiff = Boolean(active && rawRoot && rawRoot.id !== active.id);

  async function toggleCompare() {
    if (!active || !rawRoot) return;
    if (compareOpen) { setCompareOpen(false); return; }
    setCompareBusy(true);
    try {
      setComparison(await compareDatasets(rawRoot, active));
      setCompareOpen(true);
    } finally {
      setCompareBusy(false);
    }
  }

  async function commitVersion(dataset: Dataset, file: File) {
    await save(dataset, file);
  }

  return <>
    <header className="ws-page-head">
      <div>
        <h1>Data Preview</h1>
        {active && (
          <nav className="ws-quick-nav" aria-label="Next workspace modules">
            <Link href="/workspace/data-profiling">Continue to Data Profiling</Link>
            <Link href="/workspace/cleaning-studio">Open Cleaning Studio</Link>
            <Link href="/workspace/transform-data">Transform Data</Link>
            <Link href="/workspace/analytics">Explore analytics</Link>
            <Link href="/workspace/sql-editor">Open SQL Editor</Link>
          </nav>
        )}
      </div>
      <div className="ws-bar-group">
        {datasets.length > 0 && active && (
          <label style={{ padding: 0, fontSize: ".82rem", color: "var(--soft)" }}>
            Dataset{" "}
            <select aria-label="Switch preview dataset" value={active.id} onChange={e => { setCompareOpen(false); void select(e.target.value); }}>
              {datasets.map(d => (
                <option key={d.id} value={d.id}>
                  {d.name}{d.sheet ? ` · ${d.sheet}` : ""}{d.step ? ` (${d.step.label})` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {versionChain.length > 1 && active && (
          <label style={{ padding: 0, fontSize: ".82rem", color: "var(--soft)" }}>
            Version{" "}
            <select aria-label="Switch dataset version" value={active.id} onChange={e => { setCompareOpen(false); void select(e.target.value); }}>
              {versionChain.map((v, idx) => (
                <option key={v.id} value={v.id}>
                  v{idx + 1}: {v.step?.label ?? "Original"} ({v.rowCount.toLocaleString()} rows)
                </option>
              ))}
            </select>
          </label>
        )}
        {hasCleanedDiff && (
          <button className="ws-tool" disabled={compareBusy} onClick={() => void toggleCompare()}>
            {compareOpen ? "Hide comparison" : "Compare raw vs cleaned"}
          </button>
        )}
        <Link className="ws-tool" href="/workspace/import-data">+ Add Data</Link>
      </div>
    </header>

    {compareOpen && comparison && (
      <section className="ws-panel ws-data" style={{ marginBottom: 14 }}>
        <div className="ws-bar">
          <div>
            <h2 style={{ border: 0, padding: 0 }}>Raw vs Cleaned Comparison</h2>
            <p>
              Rows: {comparison.rawRows.toLocaleString()} → {comparison.currentRows.toLocaleString()} (Δ {comparison.currentRows - comparison.rawRows >= 0 ? "+" : ""}{(comparison.currentRows - comparison.rawRows).toLocaleString()})
              {comparison.addedColumns.length > 0 && ` · Added columns: ${comparison.addedColumns.join(", ")}`}
              {comparison.removedColumns.length > 0 && ` · Removed columns: ${comparison.removedColumns.join(", ")}`}
            </p>
          </div>
          <button className="ws-tool" onClick={() => setCompareOpen(false)}>Close comparison</button>
        </div>
        <div className="ws-split-grid" style={{ padding: 12 }}>
          <div>
            <strong style={{ display: "block", marginBottom: 6 }}>{comparison.rawName}</strong>
            <div className="ws-grid-scroll" style={{ maxHeight: 240 }}>
              <table>
                <thead><tr>{comparison.rawSample[0]?.map((_, ci) => <th key={ci}>{rawRoot?.columns[ci]?.name ?? `C${ci + 1}`}</th>)}</tr></thead>
                <tbody>{comparison.rawSample.map((r, ri) => <tr key={ri}>{r.map((v, ci) => <td key={ci}>{v ?? <em>NULL</em>}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </div>
          <div>
            <strong style={{ display: "block", marginBottom: 6 }}>{comparison.currentName}</strong>
            <div className="ws-grid-scroll" style={{ maxHeight: 240 }}>
              <table>
                <thead><tr>{comparison.columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>{comparison.currentSample.map((r, ri) => <tr key={ri}>{r.map((v, ci) => <td key={ci}>{v ?? <em>NULL</em>}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    )}

    {active ? (
      <DataGrid
        key={`${active.id}-${active.step?.at ?? active.rowCount}-${active.columns.length}`}
        data={active}
        onSaveVersion={commitVersion}
      />
    ) : (
      ready ? <ImportState module="data-preview" message="Select a dataset to explore its rows and columns." /> : <LoadingState>Opening local workspace…</LoadingState>
    )}
  </>;
}

export function DataGrid({
  data,
  sample = false,
  onSaveVersion,
}: {
  data: Dataset;
  sample?: boolean;
  onSaveVersion?: (dataset: Dataset, file: File) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<ColumnFiltersState>([]);
  const [logic, setLogic] = useState<"AND" | "OR">("AND");
  const [advRules, setAdvRules] = useState<AdvancedFilterRule[]>([]);
  const [rangeFilters, setRangeFilters] = useState<RangeFilter[]>([]);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [index, setIndex] = useState(0);
  const [pageSize, setPageSize] = useState(sample ? 100 : 25);
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>(() => data.columns.map((_, i) => String(i)));
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>({});
  const [pinnedCol, setPinnedCol] = useState<string>("");
  const [showCols, setShowCols] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [showFormatPanel, setShowFormatPanel] = useState(false);
  const [showEditPanel, setShowEditPanel] = useState(false);
  const [freezeTop, setFreezeTop] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const [highlightMissing, setHighlightMissing] = useState(false);
  const [condRules, setCondRules] = useState<ConditionalRule[]>([]);
  const [newRuleCol, setNewRuleCol] = useState(data.columns[0]?.name ?? "");
  const [newRuleCond, setNewRuleCond] = useState<ConditionalRule["condition"]>("gt");
  const [newRuleVal, setNewRuleVal] = useState("");
  const [newRuleTone, setNewRuleTone] = useState<ConditionalRule["tone"]>("warn");

  const [selectedCell, setSelectedCell] = useState<{ rowPos: number; colIdx: number; rowId?: number }>();
  const [detailRow, setDetailRow] = useState<{ rowNumber: number; values: (string | null)[] }>();
  const [copyNotice, setCopyNotice] = useState("");

  // Versioning / Editing state
  const [pendingEdits, setPendingEdits] = useState<PendingCellEdit[]>([]);
  const [cellDraftValue, setCellDraftValue] = useState("");
  const [findSpec, setFindSpec] = useState<FindReplaceSpec>({
    column: data.columns[0]?.name ?? "__all__",
    find: "",
    replace: "",
    matchCase: false,
    exactCell: false,
    onlyNulls: false,
  });
  const [editPreview, setEditPreview] = useState<EditPreviewSummary>();
  const [editKind, setEditKind] = useState<"cells" | "find">();
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");

  const [colStat, setColStat] = useState<{ name: string; min: string; max: string; nulls: string; distinct: string }>();
  const [miniProfiles, setMiniProfiles] = useState<Record<string, ColumnMiniProfile>>({});
  const [scrollTop, setScrollTop] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  const options = useMemo(
    () => ({
      search,
      filters,
      sorting,
      offset: index * pageSize,
      limit: pageSize,
      advancedFilter: advRules.length ? { logic, rules: advRules } : undefined,
      rangeFilters: rangeFilters.some(rf => (rf.min ?? "") !== "" || (rf.max ?? "") !== "") ? rangeFilters : undefined,
    }),
    [search, filters, logic, advRules, rangeFilters, sorting, index, pageSize],
  );
  const [result, setResult] = useState<{ options: typeof options; rows: (string | null)[][]; rowIds?: number[]; count: number; error?: string }>();

  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const engine = await import("@/lib/data/engine");
        const page = await engine.page(data, options);
        if (live) setResult({ options, ...page });
      } catch (error) {
        if (live) setResult({ options, rows: [], count: 0, error: String(error) });
      }
    }, 100);
    return () => { live = false; clearTimeout(timer); };
  }, [options, data]);

  useEffect(() => {
    if (sample) return;
    let live = true;
    void loadColumnMiniProfiles(data).then(p => { if (live) setMiniProfiles(p); }).catch(() => {});
    return () => { live = false; };
  }, [data, sample]);

  async function inspectColumn(colName: string) {
    if (colStat?.name === colName) { setColStat(undefined); return; }
    try {
      const { query } = await import("@/lib/data/analytics");
      const { identifier, table } = await import("@/lib/data/engine");
      const c = identifier(colName);
      const r = await query(data, `SELECT min(${c}), max(${c}), count(*) - count(${c}), count(DISTINCT ${c}) FROM ${table(data.id)}`);
      const row = r.rows[0] ?? [];
      setColStat({ name: colName, min: row[0] ?? "—", max: row[1] ?? "—", nulls: row[2] ?? "0", distinct: row[3] ?? "0" });
    } catch { /* ignore stat error */ }
  }

  function moveColumn(colId: string, delta: number) {
    setColumnOrder(prev => {
      const pos = prev.indexOf(colId);
      if (pos < 0 || pos + delta < 0 || pos + delta >= prev.length) return prev;
      const copy = prev.slice();
      [copy[pos], copy[pos + delta]] = [copy[pos + delta], copy[pos]];
      return copy;
    });
  }

  function resetAll() {
    setSearch("");
    setFilters([]);
    setAdvRules([]);
    setRangeFilters([]);
    setSorting([]);
    setIndex(0);
    setColumnVisibility({});
    setColumnOrder(data.columns.map((_, i) => String(i)));
    setColumnSizing({});
    setPinnedCol("");
    setHighlightMissing(false);
    setCondRules([]);
    setFreezeTop(false);
    setSelectedCell(undefined);
    setDetailRow(undefined);
    setPendingEdits([]);
    setEditPreview(undefined);
    setEditError("");
  }

  const columns = useMemo(() => data.columns.map((c, i) => ({
    id: String(i),
    header: c.name,
    accessorFn: (row: (string | null)[]) => row[i],
    size: 160,
    minSize: 90,
    maxSize: 520,
  })), [data]);

  const current = result?.options === options ? result : undefined;
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack v8 owns its mutable table instance.
  const table = useReactTable({
    columns,
    data: current?.rows ?? [],
    getCoreRowModel: getCoreRowModel(),
    columnResizeMode: "onChange",
    state: { sorting, columnFilters: filters, columnVisibility, columnOrder, columnSizing },
    manualSorting: true,
    manualFiltering: true,
    manualPagination: true,
    onSortingChange: change => { setIndex(0); setSorting(change); },
    onColumnFiltersChange: change => { setIndex(0); setFilters(change); },
    onColumnVisibilityChange: setColumnVisibility,
    onColumnOrderChange: setColumnOrder,
    onColumnSizingChange: setColumnSizing,
  });

  const allRows = table.getRowModel().rows;
  const virtualize = !sample && !freezeTop && allRows.length > 50;
  const rowHeight = density === "compact" ? 30 : 38;
  const startRow = virtualize ? Math.max(0, Math.floor(scrollTop / rowHeight) - 5) : 0;
  const endRow = virtualize ? Math.min(allRows.length, startRow + 30) : allRows.length;
  const visibleRows = virtualize ? allRows.slice(startRow, endRow) : allRows;

  const pendingByKey = useMemo(() => {
    const map = new Map<string, PendingCellEdit>();
    for (const e of pendingEdits) map.set(`${e.rowId}:${e.column}`, e);
    return map;
  }, [pendingEdits]);

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard?.writeText(text);
    } catch { /* fallback notice only */ }
    setCopyNotice(`Copied ${label} (${text.length} chars)`);
    setTimeout(() => setCopyNotice(""), 2500);
  }

  function stageCellEdit(rowId: number | undefined, colName: string, oldVal: string | null, nextVal: string) {
    if (rowId === undefined) { setEditError("Row-level editing requires a dataset without a literal 'rowid' column."); return; }
    const normalizedNew = nextVal === "" && oldVal === null ? null : nextVal;
    setPendingEdits(prev => {
      const rest = prev.filter(p => !(p.rowId === rowId && p.column === colName));
      return [...rest, { rowId, column: colName, oldValue: oldVal, newValue: normalizedNew }];
    });
    setEditPreview(undefined);
    setEditError("");
  }

  function runCellsPreview() {
    if (!pendingEdits.length) { setEditError("Stage at least one cell edit first."); return; }
    setEditError("");
    const rowSet = new Set(pendingEdits.map(e => e.rowId));
    setEditKind("cells");
    setEditPreview({
      affectedCells: pendingEdits.length,
      affectedRows: rowSet.size,
      samples: pendingEdits.slice(0, 10).map(e => ({ rowId: e.rowId, column: e.column, before: e.oldValue, after: e.newValue })),
      description: `Apply ${pendingEdits.length} edited cell(s) across ${rowSet.size} row(s) as a new version`,
    });
  }

  async function runFindReplacePreview() {
    setEditError("");
    setEditBusy(true);
    try {
      const summary = await previewFindReplace(data, findSpec);
      setEditKind("find");
      setEditPreview(summary);
    } catch (e) {
      setEditError(e instanceof Error ? e.message : String(e));
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmAndSaveEdits() {
    if (!onSaveVersion || !editPreview || !editKind) return;
    setEditBusy(true);
    setEditError("");
    try {
      const opLabel = editKind === "find" ? `Find & Replace · ${findSpec.column === "__all__" ? "All" : findSpec.column}` : `Edit cells (${pendingEdits.length})`;
      const res = await commitDataEdits(data, {
        edits: editKind === "cells" ? pendingEdits : undefined,
        findReplace: editKind === "find" ? findSpec : undefined,
        operationLabel: opLabel,
        affectedCount: editPreview.affectedRows,
      });
      await onSaveVersion(res.dataset, res.file);
      setPendingEdits([]);
      setEditPreview(undefined);
      setShowEditPanel(false);
    } catch (e) {
      setEditError(e instanceof Error ? e.message : String(e));
    } finally {
      setEditBusy(false);
    }
  }

  const activeFilterCount = advRules.length + rangeFilters.filter(r => (r.min ?? "") !== "" || (r.max ?? "") !== "").length;

  return (
    <section className="ws-panel ws-data" data-fullscreen={fullscreen || undefined}>
      <div className="ws-bar">
        <div>
          <h2 style={{ border: 0, padding: 0 }}>{data.name}{data.sheet && " · " + data.sheet}</h2>
          <p>{data.rowCount.toLocaleString()} rows · {columns.length} columns{sample && " · First 100 rows"}{data.step && ` · ${data.step.label}`}</p>
        </div>
        {!sample && (
          <div className="ws-bar-group">
            <label style={{ padding: 0 }}>Search all columns <input type="search" value={search} onChange={e => { setIndex(0); setSearch(e.target.value); }} /></label>
            <button className="ws-tool" onClick={() => setDensity(d => d === "comfortable" ? "compact" : "comfortable")}>
              Density: {density}
            </button>
            <button className="ws-tool" aria-expanded={showCols} onClick={() => setShowCols(s => !s)}>
              Columns ({table.getVisibleLeafColumns().length}/{columns.length})
            </button>
            <label style={{ padding: 0 }}>Rows
              <select aria-label="Rows per page" value={pageSize} onChange={e => { setIndex(0); setPageSize(Number(e.target.value)); }}>
                {[25, 50, 100, 250].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>

      {!sample && (
        <div className="ws-bar" style={{ paddingBlock: 8 }}>
          <div className="ws-bar-group">
            <button className="ws-tool" aria-expanded={showFiltersPanel} onClick={() => setShowFiltersPanel(s => !s)}>
              Filters {activeFilterCount > 0 ? `(${activeFilterCount})` : ""}
            </button>
            <button className="ws-tool" aria-expanded={showFormatPanel} onClick={() => setShowFormatPanel(s => !s)}>
              Highlight &amp; Rules
            </button>
            {onSaveVersion && (
              <button className="ws-tool" aria-expanded={showEditPanel} onClick={() => setShowEditPanel(s => !s)}>
                Edit &amp; Replace {pendingEdits.length > 0 ? `(${pendingEdits.length})` : ""}
              </button>
            )}
            <button className="ws-tool" aria-pressed={freezeTop} onClick={() => setFreezeTop(v => !v)}>
              {freezeTop ? "Unfreeze rows" : "Freeze top rows"}
            </button>
            <button className="ws-tool" aria-pressed={fullscreen} onClick={() => setFullscreen(v => !v)}>
              {fullscreen ? "Exit fullscreen" : "Fullscreen"}
            </button>
            <button className="ws-tool" onClick={resetAll}>Reset view</button>
          </div>
          {selectedCell && current?.rows[selectedCell.rowPos] && (
            <div className="ws-bar-group">
              <span className="ws-badge">Row {index * pageSize + selectedCell.rowPos + 1} · {data.columns[selectedCell.colIdx]?.name}</span>
              <button className="ws-tool" onClick={() => void copyText(String(current.rows[selectedCell.rowPos][selectedCell.colIdx] ?? ""), "cell")}>Copy cell</button>
              <button className="ws-tool" onClick={() => void copyText(current.rows[selectedCell.rowPos].map(v => v ?? "").join("\t"), "row")}>Copy row</button>
              <button className="ws-tool" onClick={() => void copyText(current.rows.map(r => r[selectedCell.colIdx] ?? "").join("\n"), "column")}>Copy column</button>
              <button className="ws-tool" onClick={() => setDetailRow({ rowNumber: index * pageSize + selectedCell.rowPos + 1, values: current.rows[selectedCell.rowPos] })}>
                Inspect row
              </button>
            </div>
          )}
          {copyNotice && <span className="ws-badge ws-badge-ok" role="status">{copyNotice}</span>}
        </div>
      )}

      {!sample && showCols && (
        <div className="ws-col-drop" aria-label="Column visibility and order">
          {table.getAllLeafColumns().map((col, pos) => {
            const meta = data.columns[Number(col.id)];
            return (
              <span key={col.id} className="ws-col-chip">
                <input type="checkbox" aria-label={`Toggle ${meta.name}`} checked={col.getIsVisible()} onChange={col.getToggleVisibilityHandler()} />
                <span>{meta.name}</span>
                <button aria-label={`Move ${meta.name} left`} disabled={pos === 0} onClick={() => moveColumn(col.id, -1)}>←</button>
                <button aria-label={`Move ${meta.name} right`} disabled={pos === columns.length - 1} onClick={() => moveColumn(col.id, 1)}>→</button>
                <button aria-label={`Pin ${meta.name}`} onClick={() => setPinnedCol(p => p === col.id ? "" : col.id)}>
                  {pinnedCol === col.id ? "Unpin" : "Pin"}
                </button>
              </span>
            );
          })}
        </div>
      )}

      {!sample && showFiltersPanel && (
        <div className="ws-subpanel" aria-label="Advanced and range filters">
          <div className="ws-bar-group">
            <strong>Filter rules</strong>
            <label style={{ padding: 0 }}>Match logic{" "}
              <select aria-label="Filter match logic" value={logic} onChange={e => { setIndex(0); setLogic(e.target.value as "AND" | "OR"); }}>
                <option value="AND">ALL rules (AND)</option>
                <option value="OR">ANY rule (OR)</option>
              </select>
            </label>
            <button className="ws-tool" onClick={() => {
              setIndex(0);
              setAdvRules(r => [...r, { column: data.columns[0]?.name ?? "", op: "equals", value: "" }]);
            }}>+ Add rule</button>
            <button className="ws-tool" onClick={() => {
              const firstNumOrDate = data.columns.find(c => /INT|DOUBLE|FLOAT|DECIMAL|DATE|TIME/i.test(c.type)) ?? data.columns[0];
              if (firstNumOrDate) {
                setIndex(0);
                setRangeFilters(r => [...r, { column: firstNumOrDate.name, min: "", max: "" }]);
              }
            }}>+ Add range filter</button>
          </div>
          {advRules.map((rule, i) => (
            <div key={i} className="ws-rule-row">
              <select aria-label={`Rule ${i + 1} column`} value={rule.column} onChange={e => {
                setIndex(0);
                setAdvRules(rs => rs.map((x, j) => j === i ? { ...x, column: e.target.value } : x));
              }}>
                {data.columns.map(c => <option key={c.name}>{c.name}</option>)}
              </select>
              <select aria-label={`Rule ${i + 1} operator`} value={rule.op} onChange={e => {
                setIndex(0);
                setAdvRules(rs => rs.map((x, j) => j === i ? { ...x, op: e.target.value as AdvancedFilterRule["op"] } : x));
              }}>
                <option value="equals">equals</option>
                <option value="not_equals">not equals</option>
                <option value="contains">contains</option>
                <option value="not_contains">does not contain</option>
                <option value="starts_with">starts with</option>
                <option value="gt">&gt;</option>
                <option value="gte">&gt;=</option>
                <option value="lt">&lt;</option>
                <option value="lte">&lt;=</option>
                <option value="is_null">is empty / NULL</option>
                <option value="not_null">is not empty</option>
              </select>
              {rule.op !== "is_null" && rule.op !== "not_null" && (
                <input aria-label={`Rule ${i + 1} value`} placeholder="Value" value={rule.value} onChange={e => {
                  setIndex(0);
                  setAdvRules(rs => rs.map((x, j) => j === i ? { ...x, value: e.target.value } : x));
                }} />
              )}
              <button className="ws-tool" onClick={() => { setIndex(0); setAdvRules(rs => rs.filter((_, j) => j !== i)); }}>Remove</button>
            </div>
          ))}
          {rangeFilters.map((rf, i) => (
            <div key={i} className="ws-rule-row">
              <span>Range:</span>
              <select aria-label={`Range ${i + 1} column`} value={rf.column} onChange={e => {
                setIndex(0);
                setRangeFilters(rs => rs.map((x, j) => j === i ? { ...x, column: e.target.value } : x));
              }}>
                {data.columns.map(c => <option key={c.name}>{c.name}</option>)}
              </select>
              <input aria-label={`Range ${i + 1} min`} placeholder="Min (num or YYYY-MM-DD)" value={rf.min ?? ""} onChange={e => {
                setIndex(0);
                setRangeFilters(rs => rs.map((x, j) => j === i ? { ...x, min: e.target.value } : x));
              }} />
              <input aria-label={`Range ${i + 1} max`} placeholder="Max" value={rf.max ?? ""} onChange={e => {
                setIndex(0);
                setRangeFilters(rs => rs.map((x, j) => j === i ? { ...x, max: e.target.value } : x));
              }} />
              <button className="ws-tool" onClick={() => { setIndex(0); setRangeFilters(rs => rs.filter((_, j) => j !== i)); }}>Remove</button>
            </div>
          ))}
        </div>
      )}

      {!sample && showFormatPanel && (
        <div className="ws-subpanel" aria-label="Conditional formatting">
          <div className="ws-rule-row">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={highlightMissing} onChange={e => setHighlightMissing(e.target.checked)} />
              Highlight missing / empty / leading-trailing whitespace cells
            </label>
          </div>
          <div className="ws-rule-row">
            <select aria-label="Highlight column" value={newRuleCol} onChange={e => setNewRuleCol(e.target.value)}>
              <option value="__all__">All columns</option>
              {data.columns.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            <select aria-label="Highlight condition" value={newRuleCond} onChange={e => setNewRuleCond(e.target.value as ConditionalRule["condition"])}>
              <option value="gt">&gt; threshold</option>
              <option value="lt">&lt; threshold</option>
              <option value="equals">equals</option>
              <option value="contains">contains</option>
              <option value="is_missing">is missing</option>
            </select>
            {newRuleCond !== "is_missing" && (
              <input aria-label="Highlight threshold" placeholder="Value" value={newRuleVal} onChange={e => setNewRuleVal(e.target.value)} />
            )}
            <select aria-label="Highlight tone" value={newRuleTone} onChange={e => setNewRuleTone(e.target.value as ConditionalRule["tone"])}>
              <option value="warn">Amber</option>
              <option value="danger">Red</option>
              <option value="ok">Green</option>
            </select>
            <button className="ws-tool" onClick={() => {
              setCondRules(prev => [...prev, { id: crypto.randomUUID(), column: newRuleCol, condition: newRuleCond, value: newRuleVal, tone: newRuleTone }]);
              setNewRuleVal("");
            }}>Add highlight rule</button>
          </div>
          {condRules.length > 0 && (
            <div className="ws-bar-group">
              {condRules.map(r => (
                <span key={r.id} className="ws-col-chip">
                  <span>{r.column} {r.condition} {r.value} ({r.tone})</span>
                  <button aria-label="Remove highlight rule" onClick={() => setCondRules(cs => cs.filter(x => x.id !== r.id))}>×</button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {!sample && showEditPanel && onSaveVersion && (
        <div className="ws-subpanel" aria-label="Safe cell edit and find-replace">
          <p style={{ margin: 0, fontSize: ".84rem", color: "var(--soft)" }}>
            Edits are staged locally and require preview confirmation before saving a new Parquet version. Original raw files stay untouched.
          </p>
          {selectedCell && current?.rows[selectedCell.rowPos] && (
            <div className="ws-rule-row">
              <strong>Selected cell ({data.columns[selectedCell.colIdx]?.name}):</strong>
              <input aria-label="Edit selected cell value" value={cellDraftValue} onChange={e => setCellDraftValue(e.target.value)} />
              <button className="ws-tool" onClick={() => stageCellEdit(
                selectedCell.rowId,
                data.columns[selectedCell.colIdx].name,
                current.rows[selectedCell.rowPos][selectedCell.colIdx],
                cellDraftValue,
              )}>Stage cell change</button>
              {pendingEdits.length > 0 && (
                <button className="ws-tool" onClick={runCellsPreview}>Preview {pendingEdits.length} staged edit(s)</button>
              )}
            </div>
          )}
          <div className="ws-rule-row">
            <strong>Find &amp; Replace:</strong>
            <select aria-label="Find column" value={findSpec.column} onChange={e => { setFindSpec(f => ({ ...f, column: e.target.value })); setEditPreview(undefined); }}>
              <option value="__all__">All columns</option>
              {data.columns.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            <input aria-label="Find text" placeholder="Find…" disabled={findSpec.onlyNulls} value={findSpec.find}
              onChange={e => { setFindSpec(f => ({ ...f, find: e.target.value })); setEditPreview(undefined); }} />
            <input aria-label="Replace with" placeholder="Replace with…" value={findSpec.replace}
              onChange={e => { setFindSpec(f => ({ ...f, replace: e.target.value })); setEditPreview(undefined); }} />
            <label><input type="checkbox" checked={findSpec.matchCase} onChange={e => setFindSpec(f => ({ ...f, matchCase: e.target.checked }))} /> Match case</label>
            <label><input type="checkbox" checked={findSpec.exactCell} onChange={e => setFindSpec(f => ({ ...f, exactCell: e.target.checked }))} /> Exact match</label>
            <label><input type="checkbox" checked={Boolean(findSpec.onlyNulls)} onChange={e => setFindSpec(f => ({ ...f, onlyNulls: e.target.checked }))} /> Empty / NULL only</label>
            <button className="ws-tool" disabled={editBusy} onClick={() => void runFindReplacePreview()}>Preview find &amp; replace</button>
          </div>
          {editError && <p className="ws-data-error" role="alert">{editError}</p>}
          {editPreview && (
            <div className="ws-drawer" role="region" aria-label="Edit preview confirmation">
              <div className="ws-bar" style={{ padding: 0, border: 0 }}>
                <span><strong>{editPreview.description}</strong> · {editPreview.affectedCells} cell(s) across {editPreview.affectedRows} row(s)</span>
                <div className="ws-bar-group">
                  <button className="ws-tool" onClick={() => setEditPreview(undefined)}>Cancel</button>
                  <button className="ws-primary" disabled={editBusy || editPreview.affectedCells === 0} onClick={() => void confirmAndSaveEdits()}>
                    Confirm &amp; save new version
                  </button>
                </div>
              </div>
              {editPreview.samples.length > 0 && (
                <div className="ws-grid-scroll" style={{ maxHeight: 160 }}>
                  <table>
                    <thead><tr><th>Column</th><th>Before</th><th>After</th></tr></thead>
                    <tbody>
                      {editPreview.samples.map((s, i) => (
                        <tr key={i}><td>{s.column}</td><td>{s.before ?? <em>NULL</em>}</td><td>{s.after ?? <em>NULL</em>}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {colStat && (
        <div className="ws-bar">
          <span><strong>{colStat.name}</strong> · Distinct: {colStat.distinct} · Nulls: {colStat.nulls} · Min: {colStat.min} · Max: {colStat.max}</span>
          <button className="ws-tool" onClick={() => setColStat(undefined)}>Close</button>
        </div>
      )}

      {detailRow && (
        <div className="ws-subpanel" aria-label="Row detail inspector">
          <div className="ws-bar" style={{ padding: 0, border: 0 }}>
            <strong>Row #{detailRow.rowNumber} Inspector</strong>
            <div className="ws-bar-group">
              <button className="ws-tool" onClick={() => void copyText(detailRow.values.map(v => v ?? "").join("\t"), "row detail")}>Copy row</button>
              <button className="ws-tool" onClick={() => setDetailRow(undefined)}>Close</button>
            </div>
          </div>
          <div className="ws-card-grid" style={{ marginBlock: 4 }}>
            {data.columns.map((c, idx) => (
              <div key={c.name} className="ws-card" style={{ padding: 8 }}>
                <small style={{ color: "var(--soft)" }}>{c.name} ({c.type})</small>
                <strong>{detailRow.values[idx] ?? <em>NULL</em>}</strong>
              </div>
            ))}
          </div>
        </div>
      )}

      <div
        ref={scroller}
        className="ws-grid-scroll"
        data-density={density}
        data-row-numbers={!sample}
        onScroll={e => { if (virtualize) setScrollTop(e.currentTarget.scrollTop); }}
        style={{ "--row-start": String(index * pageSize + startRow) } as CSSProperties}
      >
        <table style={!sample ? { width: table.getCenterTotalSize(), minWidth: "100%" } : undefined}>
          <thead>
            <tr>
              {table.getFlatHeaders().map((h) => {
                const colIdx = Number(h.id);
                const meta = data.columns[colIdx];
                const mini = miniProfiles[meta.name];
                return (
                  <th
                    key={h.id}
                    scope="col"
                    className={pinnedCol === h.id ? "ws-sticky-col" : undefined}
                    style={!sample ? { width: h.getSize() } : undefined}
                  >
                    {sample ? meta.name : (
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <button onClick={h.column.getToggleSortingHandler()}>
                          {meta.name} {h.column.getIsSorted() === "asc" ? "↑" : h.column.getIsSorted() === "desc" ? "↓" : "↕"}
                        </button>
                        <button aria-label="Column statistics" title={`Column statistics (${meta.name})`} onClick={() => void inspectColumn(meta.name)}>ℹ</button>
                        <span
                          className="ws-resize-handle"
                          onMouseDown={h.getResizeHandler()}
                          onTouchStart={h.getResizeHandler()}
                          title="Resize column"
                        />
                      </div>
                    )}
                    <small>{typeBadge(meta.type)} · {meta.type}</small>
                    {!sample && mini && (
                      <div className="ws-minibar" title={mini.topBins.map(b => `${b.label}: ${b.count}`).join(" · ")}>
                        <span className="ws-minibar-track">
                          <span className="ws-minibar-fill" style={{ width: `${Math.max(4, 100 - mini.missingPct)}%` }} />
                        </span>
                        <span>{mini.missingPct > 0 ? `${mini.missingPct}% null` : `${mini.topBins[0]?.label.slice(0, 10) ?? "OK"}`}</span>
                      </div>
                    )}
                    {!sample && (
                      <input
                        aria-label={"Filter " + meta.name}
                        placeholder="Filter…"
                        value={String(h.column.getFilterValue() ?? "")}
                        onChange={e => h.column.setFilterValue(e.target.value)}
                      />
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {virtualize && startRow > 0 && <tr aria-hidden="true"><td colSpan={table.getVisibleLeafColumns().length} style={{ height: startRow * rowHeight, padding: 0, border: 0 }} /></tr>}
            {visibleRows.map((row, visiblePos) => {
              const absRowPos = startRow + visiblePos;
              const rowId = current?.rowIds?.[absRowPos];
              const isFrozen = freezeTop && absRowPos < 3;
              return (
                <tr key={row.id} data-frozen={isFrozen || undefined}>
                  {row.getVisibleCells().map(cell => {
                    const colIdx = Number(cell.column.id);
                    const meta = data.columns[colIdx];
                    const rawVal = cell.getValue<string | null>();
                    const staged = rowId !== undefined ? pendingByKey.get(`${rowId}:${meta.name}`) : undefined;
                    const displayVal = staged ? staged.newValue : rawVal;
                    const tone = !sample ? evaluateCellTone(displayVal, meta.name, condRules, highlightMissing) : undefined;
                    const isSelected = !sample && selectedCell?.rowPos === absRowPos && selectedCell?.colIdx === colIdx;
                    return (
                      <td
                        key={cell.id}
                        className={pinnedCol === cell.column.id ? "ws-sticky-col" : undefined}
                        data-tone={tone}
                        data-numeric={numeric(meta.type) || undefined}
                        data-selected={isSelected || undefined}
                        onClick={!sample ? () => {
                          setSelectedCell({ rowPos: absRowPos, colIdx, rowId });
                          setCellDraftValue(displayVal ?? "");
                        } : undefined}
                      >
                        {displayVal ?? <em>NULL</em>}
                        {staged && <small style={{ marginLeft: 6, color: "var(--accent)" }}>(edited)</small>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {virtualize && endRow < allRows.length && <tr aria-hidden="true"><td colSpan={table.getVisibleLeafColumns().length} style={{ height: (allRows.length - endRow) * rowHeight, padding: 0, border: 0 }} /></tr>}
          </tbody>
        </table>
      </div>

      {current?.error ? <p role="alert">{current.error}</p> : !current ? <LoadingState>Reading rows…</LoadingState> : !current.count && <p>No matching rows.</p>}
      {!sample && <ExportControls data={data} options={options} />}
      {!sample && (
        <footer>
          <button className="ws-tool" disabled={!index} onClick={() => setIndex(index - 1)}>Previous</button>
          <span>Page {index + 1}{current && " of " + Math.max(1, Math.ceil(current.count / pageSize))} ({current ? current.count.toLocaleString() : "…"} matching rows)</span>
          <button className="ws-tool" disabled={!current || (index + 1) * pageSize >= current.count} onClick={() => setIndex(index + 1)}>Next</button>
        </footer>
      )}
    </section>
  );
}
