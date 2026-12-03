"use client";

import { useEffect, useRef, useState } from "react";
import type { Dataset } from "@/lib/data/catalog";
import type { PageOptions } from "@/lib/data/engine";
import { download } from "@/lib/data/download";
import { exportScopedDataset } from "@/lib/data/report-export";

export function ExportControls({
  data,
  options,
  statement,
}: {
  data: Dataset;
  options?: PageOptions;
  statement?: string;
}) {
  const [format, setFormat] = useState<"csv" | "tsv" | "xlsx" | "json" | "parquet">("csv");
  const [filename, setFilename] = useState("");
  const [selectedCols, setSelectedCols] = useState<string[]>(() => data.columns.map(c => c.name));
  const [startRow, setStartRow] = useState("");
  const [endRow, setEndRow] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const ref = useRef<AbortController | null>(null);

  useEffect(() => () => ref.current?.abort(), []);

  async function run() {
    const c = new AbortController();
    ref.current = c;
    setStatus("Writing local file…");
    setError("");
    try {
      const hasSlice = startRow.trim() !== "" || endRow.trim() !== "";
      const s = startRow.trim() ? Number(startRow) : 1;
      const e = endRow.trim() ? Number(endRow) : data.rowCount;
      if (hasSlice && (!Number.isInteger(s) || !Number.isInteger(e) || s < 1 || e < s)) {
        throw new Error("Row range must be positive integers with end row >= start row.");
      }
      const cols = statement ? undefined : selectedCols;
      if (!statement && cols && !cols.length) {
        throw new Error("Select at least one column to export.");
      }
      const blob = await exportScopedDataset(data, {
        format,
        columns: cols,
        startRow: hasSlice ? s : undefined,
        endRow: hasSlice ? e : undefined,
        pageOptions: options,
        statement,
        signal: c.signal,
        progress: setStatus,
      });
      c.signal.throwIfAborted();
      const defaultStem = data.name.replace(/\.[^.]+$/, "") + (statement ? "-query" : "");
      const stem = (filename.trim() || defaultStem).replace(/[<>:"/\\|?*]+/g, "_");
      download(blob, `${stem}.${format}`);
    } catch (e) {
      setError(c.signal.aborted ? "Export cancelled." : String(e));
    } finally {
      setStatus("");
      ref.current = null;
    }
  }

  return (
    <section className="ws-export ws-no-print" aria-label={statement ? "Export query result" : "Export dataset view"}>
      <div className="ws-export-bar">
        <span className="ws-export-title">{statement ? "Export query result" : "Export dataset view"}</span>
        <div className="ws-export-actions">
          <select
            aria-label="Export format"
            value={format}
            onChange={e => setFormat(e.target.value as typeof format)}
          >
            {["csv", "tsv", "xlsx", "json", "parquet"].map(f => (
              <option key={f} value={f}>{f.toUpperCase()}</option>
            ))}
          </select>
          <button className="ws-tool" disabled={!!status} onClick={() => void run()}>
            Download data
          </button>
          {status && (
            <>
              <span className="ws-inline-status" role="status">{status}</span>
              <button className="ws-tool" onClick={() => ref.current?.abort()}>Cancel export</button>
            </>
          )}
        </div>
      </div>
      {error && <p className="ws-inline-error" role="alert">{error}</p>}
      <details className="ws-export-options">
        <summary>Export options (columns, row range, custom filename · {data.rowCount.toLocaleString()} total rows)</summary>
        <div className="ws-export-body">
          <div className="ws-export-fields">
            <label>
              <span>Filename stem</span>
              <input
                aria-label="Export filename"
                placeholder={data.name.replace(/\.[^.]+$/, "")}
                value={filename}
                onChange={e => setFilename(e.target.value)}
              />
            </label>
            <label>
              <span>Start row</span>
              <input aria-label="Export start row" type="number" min={1} placeholder="1" value={startRow} onChange={e => setStartRow(e.target.value)} />
            </label>
            <label>
              <span>End row</span>
              <input aria-label="Export end row" type="number" min={1} placeholder={String(data.rowCount)} value={endRow} onChange={e => setEndRow(e.target.value)} />
            </label>
          </div>
          {!statement && (
            <div className="ws-export-cols">
              <small>Columns ({selectedCols.length}/{data.columns.length})</small>
              {data.columns.map(col => (
                <label key={col.name} className="ws-check-pill">
                  <input
                    type="checkbox"
                    checked={selectedCols.includes(col.name)}
                    onChange={e =>
                      setSelectedCols(prev =>
                        e.target.checked ? [...prev, col.name] : prev.filter(c => c !== col.name),
                      )
                    }
                  />
                  {col.name}
                </label>
              ))}
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
