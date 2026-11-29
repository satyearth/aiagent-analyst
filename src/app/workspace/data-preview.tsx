"use client";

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
import { useDatasets } from "./datasets";

const typeBadge = (type: string) => {
  if (/INT|DOUBLE|FLOAT|DECIMAL|REAL/i.test(type)) return "#";
  if (/DATE|TIME/i.test(type)) return "Cal";
  if (/BOOL/i.test(type)) return "T/F";
  return "Aa";
};

export function DataPreview() {
  const { active, ready } = useDatasets();
  return <>
    <h1>Data Preview</h1>
    {active && <p><Link href="/workspace/cleaning-studio">Open Cleaning Studio</Link> · <Link href="/workspace/analytics">Explore analytics</Link> · <Link href="/workspace/sql-editor">Open SQL Editor</Link></p>}
    {active ? <DataGrid key={active.id} data={active} /> : (
      <section className="ws-empty ws-placeholder">
        <p>{ready ? "Select a dataset to explore its rows." : "Opening local workspace…"}</p>
        <Link className="ws-primary" href="/workspace/import-data">Import dataset</Link>
      </section>
    )}
  </>;
}

export function DataGrid({ data, sample = false }: { data: Dataset; sample?: boolean }) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<ColumnFiltersState>([]);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [index, setIndex] = useState(0);
  const [pageSize, setPageSize] = useState(sample ? 100 : 25);
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>(() => data.columns.map((_, i) => String(i)));
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>({});
  const [pinnedCol, setPinnedCol] = useState<string>("");
  const [showCols, setShowCols] = useState(false);
  const [colStat, setColStat] = useState<{ name: string; min: string; max: string; nulls: string; distinct: string }>();
  const [scrollTop, setScrollTop] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  const options = useMemo(() => ({ search, filters, sorting, offset: index * pageSize, limit: pageSize }), [search, filters, sorting, index, pageSize]);
  const [result, setResult] = useState<{ options: typeof options; rows: (string | null)[][]; count: number; error?: string }>();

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
  const virtualize = !sample && allRows.length > 50;
  const rowHeight = density === "compact" ? 30 : 38;
  const startRow = virtualize ? Math.max(0, Math.floor(scrollTop / rowHeight) - 5) : 0;
  const endRow = virtualize ? Math.min(allRows.length, startRow + 30) : allRows.length;
  const visibleRows = virtualize ? allRows.slice(startRow, endRow) : allRows;

  return (
    <section className="ws-panel ws-data">
      <div className="ws-bar">
        <div>
          <h2 style={{ border: 0, padding: 0 }}>{data.name}{data.sheet && " · " + data.sheet}</h2>
          <p>{data.rowCount.toLocaleString()} rows · {columns.length} columns{sample && " · First 100 rows"}</p>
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

      {colStat && (
        <div className="ws-bar">
          <span><strong>{colStat.name}</strong> · Distinct: {colStat.distinct} · Nulls: {colStat.nulls} · Min: {colStat.min} · Max: {colStat.max}</span>
          <button className="ws-tool" onClick={() => setColStat(undefined)}>Close</button>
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
        <table style={!sample ? { width: table.getCenterTotalSize() } : undefined}>
          <thead>
            <tr>
              {table.getFlatHeaders().map((h) => {
                const colIdx = Number(h.id);
                const meta = data.columns[colIdx];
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
            {visibleRows.map(row => (
              <tr key={row.id}>
                {row.getVisibleCells().map(cell => (
                  <td key={cell.id} className={pinnedCol === cell.column.id ? "ws-sticky-col" : undefined}>
                    {cell.getValue<string | null>() ?? <em>NULL</em>}
                  </td>
                ))}
              </tr>
            ))}
            {virtualize && endRow < allRows.length && <tr aria-hidden="true"><td colSpan={table.getVisibleLeafColumns().length} style={{ height: (allRows.length - endRow) * rowHeight, padding: 0, border: 0 }} /></tr>}
          </tbody>
        </table>
      </div>

      {current?.error ? <p role="alert">{current.error}</p> : !current ? <p role="status">Reading rows…</p> : !current.count && <p>No matching rows.</p>}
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
