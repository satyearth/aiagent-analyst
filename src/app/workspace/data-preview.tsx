"use client";

import {ExportControls} from "./export-controls";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { getCoreRowModel, useReactTable, type ColumnFiltersState, type SortingState } from "@tanstack/react-table";
import type { Dataset } from "@/lib/data/catalog";
import { useDatasets } from "./datasets";

export function DataPreview() {
  const { active, ready } = useDatasets();
  return <><h1>Data Preview</h1>{active && <p><Link href="/workspace/analytics">Explore analytics</Link> · <Link href="/workspace/sql-editor">Open SQL Editor</Link></p>}{active ? <DataGrid key={active.id} data={active} /> :
    <section className="ws-empty ws-placeholder"><p>{ready ? "Select a dataset to explore its rows." : "Opening local workspace…"}</p>
      <Link href="/workspace/import-data">Import dataset</Link></section>}</>;
}
export function DataGrid({ data, sample = false }: { data: Dataset; sample?: boolean }) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<ColumnFiltersState>([]);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [index, setIndex] = useState(0);
  const size = sample ? 100 : 25;
  const options = useMemo(() => ({search, filters, sorting, offset: index * size, limit: size}), [search, filters, sorting, index, size]);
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
  const columns = useMemo(() => data.columns.map((c,i) => ({
    id: String(i), header: c.name, accessorFn: (row: (string | null)[]) => row[i],
  })), [data]);
  const current = result?.options === options ? result : undefined;
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack v8 owns its mutable table instance.
  const table = useReactTable({ columns, data: current?.rows ?? [], getCoreRowModel: getCoreRowModel(),
    state: { sorting, columnFilters: filters }, manualSorting: true, manualFiltering: true, manualPagination: true,
    onSortingChange: change => { setIndex(0); setSorting(change); },
    onColumnFiltersChange: change => { setIndex(0); setFilters(change); },
  });
  return <section className="ws-panel ws-data"><h2>{data.name}{data.sheet && " · " + data.sheet}</h2>
    <p>{data.rowCount.toLocaleString()} rows · {columns.length} columns{sample && " · First 100 rows"}</p>
    {!sample && <label>Search all columns <input type="search" value={search} onChange={e => { setIndex(0); setSearch(e.target.value); }} /></label>}
    <div className="ws-grid-scroll"><table><thead><tr>{table.getFlatHeaders().map((h,i) => <th key={h.id} scope="col">
      {sample ? data.columns[i].name : <button onClick={h.column.getToggleSortingHandler()}>{data.columns[i].name} {h.column.getIsSorted() === "asc" ? "↑" : h.column.getIsSorted() === "desc" ? "↓" : "↕"}</button>}
      <small>{data.columns[i].type}</small>
      {!sample && <input aria-label={"Filter " + data.columns[i].name} placeholder="Filter…" value={String(h.column.getFilterValue() ?? "")} onChange={e => h.column.setFilterValue(e.target.value)} />}
    </th>)}</tr></thead><tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell => <td key={cell.id}>{cell.getValue<string | null>() ?? <em>NULL</em>}</td>)}</tr>)}</tbody></table></div>
    {current?.error ? <p role="alert">{current.error}</p> : !current ? <p role="status">Reading rows…</p> : !current.count && <p>No matching rows.</p>}
    {!sample && <ExportControls data={data} options={options}/>}
    {!sample && <footer><button className="ws-tool" disabled={!index} onClick={() => setIndex(index-1)}>Previous</button>
      <span>Page {index + 1}{current && " of " + Math.max(1, Math.ceil(current.count / size))}</span>
      <button className="ws-tool" disabled={!current || (index+1)*size >= current.count} onClick={() => setIndex(index+1)}>Next</button></footer>}
  </section>;
}
