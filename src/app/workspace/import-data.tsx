"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Dataset } from "@/lib/data/catalog";
import type { ColumnConfig, ImportOptions, workbook } from "@/lib/data/engine";
import { DataGrid } from "./data-preview";
import { useDatasets } from "./datasets";
import { Glyph } from "./glyph";

type Sheets = Awaited<ReturnType<typeof workbook>>;
const importTypes = ["VARCHAR", "DOUBLE", "BIGINT", "DATE", "BOOLEAN"];

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ImportData() {
  const store = useDatasets();
  const router = useRouter();
  const [source, setSource] = useState<File>();
  const [sheets, setSheets] = useState<Sheets>([]);
  const [selectedSheets, setSelectedSheets] = useState<string[]>([]);
  const [draft, setDraft] = useState<Dataset>();
  const [configs, setConfigs] = useState<ColumnConfig[]>([]);
  const [customized, setCustomized] = useState(false);
  const [options, setOptions] = useState<ImportOptions>({ delimiter: "auto", headerRow: 1 });
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const owned = useRef<string | undefined>(undefined);
  const generation = useRef(0);
  const picker = useRef<HTMLInputElement>(null);

  function clearTable() {
    const id = owned.current;
    owned.current = undefined;
    if (id) void import("@/lib/data/engine").then(engine => engine.discard(id)).catch(() => {});
  }
  useEffect(() => () => { generation.current++; clearTable(); }, []);

  function syncConfigs(data: Dataset) {
    setConfigs(data.columns.map(c => ({ source: c.name, name: c.name, type: c.type, include: true })));
    setCustomized(false);
  }

  async function prepare(file: File, sheet?: Sheets[number], customOpts?: ImportOptions, preserveSheets = false) {
    if (customized && draft && !confirm("Replace the current staged import configuration?")) return;
    const token = ++generation.current;
    clearTable();
    setDraft(undefined); setError(""); setSource(file);
    if (!sheet && !preserveSheets) {
      setSheets([]);
      setSelectedSheets([]);
    }
    const activeOpts = customOpts ?? (preserveSheets ? options : { delimiter: "auto", headerRow: 1 });
    if (!preserveSheets && !customOpts) setOptions(activeOpts);

    setProgress("Validating file…");
    try {
      if (!file.size) throw new Error("The file is empty.");
      if (file.size > 250 * 1024 * 1024) throw new Error("Choose a local file under 250 MB for browser processing.");
      if (!/\.(csv|json|xlsx|parquet)$/i.test(file.name)) throw new Error("Choose a CSV, XLSX, JSON or Parquet file.");
      const engine = await import("@/lib/data/engine");
      if (/\.xlsx$/i.test(file.name) && !sheet) {
        const choices = await engine.workbook(file);
        if (!choices.length) throw new Error("The workbook contains no sheets.");
        if (token !== generation.current) return;
        setSheets(choices);
        sheet = choices[0];
        setSelectedSheets([choices[0].sheet]);
      }
      setProgress("Reading rows and detecting schema…");
      const hasCustomRange = Boolean(
        (activeOpts.delimiter && activeOpts.delimiter !== "auto") ||
        (activeOpts.headerRow !== undefined && activeOpts.headerRow !== 1) ||
        activeOpts.startRow || activeOpts.maxRows || activeOpts.colStart || activeOpts.colEnd,
      );
      const data = await engine.inspect(file, sheet, hasCustomRange ? activeOpts : undefined);
      if (token !== generation.current) { await engine.discard(data.id); return; }
      owned.current = data.id;
      setDraft(data);
      syncConfigs(data);
    } catch (e) {
      if (token === generation.current) setError(e instanceof Error ? e.message : String(e));
    } finally { if (token === generation.current) setProgress(""); }
  }

  async function save() {
    if (!draft || !source) return;
    setError(""); setProgress("Saving locally to OPFS / IndexedDB…");
    const engine = await import("@/lib/data/engine");
    try {
      const hasCustomRange = Boolean(
        (options.delimiter && options.delimiter !== "auto") ||
        (options.headerRow !== undefined && options.headerRow !== 1) ||
        options.startRow || options.maxRows || options.colStart || options.colEnd,
      );
      const schemaEdited = configs.some(c => !c.include || c.name.trim() !== c.source || c.type !== draft.columns.find(col => col.name === c.source)?.type);

      // Multi-worksheet batch import
      if (sheets.length > 1 && selectedSheets.length > 1) {
        for (let i = 0; i < selectedSheets.length; i++) {
          const sheetName = selectedSheets[i];
          const sheetObj = sheets.find(s => s.sheet === sheetName);
          if (!sheetObj) continue;
          setProgress(`Importing worksheet ${i + 1} of ${selectedSheets.length}: ${sheetName}…`);
          const sub = await engine.inspect(source, sheetObj, hasCustomRange ? options : undefined);
          try {
            const subFile = await engine.materializeConfigured(sub, sub.columns.map(c => ({ source: c.name, name: c.name, type: c.type, include: true })));
            const finalSub = await engine.inspect(subFile);
            await store.save({ ...finalSub, name: `${source.name.replace(/\.[^.]+$/, "")} · ${sheetName}`, sheet: sheetName }, subFile);
            await engine.discard(sub.id);
          } catch (err) {
            await engine.discard(sub.id).catch(() => {});
            throw err;
          }
        }
        await engine.discard(draft.id).catch(() => {});
        owned.current = undefined;
        router.push("/workspace/data-preview");
        return;
      }

      if (schemaEdited || hasCustomRange) {
        const preparedFile = await engine.materializeConfigured(draft, configs);
        const finalDataset = await engine.inspect(preparedFile);
        await engine.discard(draft.id);
        owned.current = undefined;
        await store.save({ ...finalDataset, name: draft.name, sheet: draft.sheet }, preparedFile);
      } else {
        await store.save(draft, source);
        owned.current = undefined;
      }
      router.push("/workspace/data-preview");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setProgress(""); }
  }

  const busy = !!progress || !store.ready;
  const activeSheet = sheets.find(s => s.sheet === draft?.sheet);

  return <>
    <h1>Import Data</h1>
    <p className="ws-description">Step 1: Choose a local file · Step 2: Configure sheets, range &amp; columns · Step 3: Preview &amp; save locally.</p>
    <section className="ws-empty ws-drop" data-drag={drag} onDragOver={e => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false);
        if (busy) return;
        if (e.dataTransfer.files.length !== 1) { setError("Drop one file at a time."); return; }
        void prepare(e.dataTransfer.files[0]);
      }}>
      <span className="ws-tile"><Glyph name="import-data" /></span>
      <h2>Drop your local file here</h2>
      <p>Supports CSV, Excel (.xlsx), JSON, and Parquet (up to 250 MB · processed 100% in browser)</p>
      <input hidden ref={picker} type="file" accept=".csv,.xlsx,.json,.parquet" onChange={e => {
        const file = e.target.files?.[0]; e.target.value = ""; if (file) void prepare(file);
      }} />
      <button className="ws-primary" disabled={busy} onClick={() => picker.current?.click()}>Choose file</button>
      <button className="ws-tool" disabled={busy} onClick={async () => {
        setProgress("Opening sample…");
        try {
          const response = await fetch("/samples/retail-sales.csv");
          if (!response.ok) throw new Error("Could not open the sample.");
          await prepare(new File([await response.blob()], "Sample retail sales.csv"));
        } catch (e) { setError(String(e)); setProgress(""); }
      }}>Load sample dataset</button>
      <button className="ws-tool" disabled={busy} onClick={async () => {
        setProgress("Opening messy retail demo…");
        try {
          const response = await fetch("/samples/retail-messy-demo.csv");
          if (!response.ok) throw new Error("Could not open the messy sample.");
          await prepare(new File([await response.blob()], "Raw retail transactions (messy).csv"));
        } catch (e) { setError(String(e)); setProgress(""); }
      }}>Load messy demo dataset</button>
    </section>

    {source && <section className="ws-panel ws-data ws-controls">
      <h2>Source identity · {source.name}</h2>
      <dl className="ws-statistics">
        <div><dt>File size</dt><dd>{formatBytes(source.size)}</dd></div>
        <div><dt>Format</dt><dd>{source.name.split(".").pop()?.toUpperCase()}</dd></div>
        {draft && <div><dt>Detected rows</dt><dd>{draft.rowCount.toLocaleString()}</dd></div>}
        {draft && <div><dt>Detected columns</dt><dd>{draft.columns.length}</dd></div>}
        {draft?.sheet && <div><dt>Active worksheet</dt><dd>{draft.sheet}</dd></div>}
      </dl>

      {sheets.length > 0 && <div className="ws-controls">
        <label className="ws-sheet-picker">Worksheet <select disabled={busy} value={draft?.sheet} onChange={e => void prepare(source, sheets[e.target.selectedIndex], options, true)}>
          {sheets.map(s => <option key={s.sheet}>{s.sheet}</option>)}</select></label>
        {sheets.length > 1 && <fieldset disabled={busy}><legend>Multi-worksheet import (creates separate datasets)</legend>
          {sheets.map(s => <label key={s.sheet}><input type="checkbox" checked={selectedSheets.includes(s.sheet)}
            onChange={e => setSelectedSheets(prev => e.target.checked ? [...prev, s.sheet] : prev.filter(x => x !== s.sheet))} /> {s.sheet} ({Math.max(0, s.data.length - 1)} rows)</label>)}
        </fieldset>}
      </div>}

      {(source.name.toLowerCase().endsWith(".csv") || source.name.toLowerCase().endsWith(".xlsx")) && (
        <details>
          <summary>Import options (header row, data range &amp; delimiter)</summary>
          <fieldset disabled={busy}>
            {source.name.toLowerCase().endsWith(".csv") && <label>Delimiter<select value={options.delimiter ?? "auto"}
              onChange={e => setOptions({ ...options, delimiter: e.target.value as ImportOptions["delimiter"] })}>
              <option value="auto">Auto / Comma (,)</option>
              <option value=";">Semicolon (;)</option>
              <option value={"\t"}>Tab (\t)</option>
              <option value="|">Pipe (|)</option>
            </select></label>}
            <label>Header row (0 = none)<input type="number" min={0} max={100} value={options.headerRow ?? 1}
              onChange={e => setOptions({ ...options, headerRow: Math.max(0, Number(e.target.value)) })} /></label>
            <label>Start data row<input type="number" min={1} placeholder="Auto" value={options.startRow ?? ""}
              onChange={e => setOptions({ ...options, startRow: e.target.value ? Number(e.target.value) : undefined })} /></label>
            <label>Max rows<input type="number" min={1} placeholder="All" value={options.maxRows ?? ""}
              onChange={e => setOptions({ ...options, maxRows: e.target.value ? Number(e.target.value) : undefined })} /></label>
            {source.name.toLowerCase().endsWith(".xlsx") && <>
              <label>Start col<input type="number" min={1} placeholder="1" value={options.colStart ?? ""}
                onChange={e => setOptions({ ...options, colStart: e.target.value ? Number(e.target.value) : undefined })} /></label>
              <label>End col<input type="number" min={1} placeholder="All" value={options.colEnd ?? ""}
                onChange={e => setOptions({ ...options, colEnd: e.target.value ? Number(e.target.value) : undefined })} /></label>
            </>}
            <button onClick={() => void prepare(source, activeSheet, options, true)}>Apply import options</button>
          </fieldset>
        </details>
      )}

      {configs.length > 0 && (
        <details>
          <summary>Column naming &amp; type configuration ({configs.filter(c => c.include).length} of {configs.length} included)</summary>
          <div className="ws-grid-scroll">
            <table>
              <thead><tr><th>Include</th><th>Source column</th><th>Dataset column name</th><th>Type</th></tr></thead>
              <tbody>
                {configs.map((col, idx) => <tr key={col.source}>
                  <td><input aria-label={`Include ${col.source}`} type="checkbox" checked={col.include}
                    onChange={e => { setCustomized(true); setConfigs(cs => cs.map((c, j) => j === idx ? { ...c, include: e.target.checked } : c)); }} /></td>
                  <td>{col.source}</td>
                  <td><input aria-label={`Name for ${col.source}`} value={col.name}
                    onChange={e => { setCustomized(true); setConfigs(cs => cs.map((c, j) => j === idx ? { ...c, name: e.target.value } : c)); }} /></td>
                  <td><select aria-label={`Type for ${col.source}`} value={importTypes.includes(col.type) ? col.type : "VARCHAR"}
                    onChange={e => { setCustomized(true); setConfigs(cs => cs.map((c, j) => j === idx ? { ...c, type: e.target.value } : c)); }}>
                    {Array.from(new Set([...importTypes, col.type])).map(t => <option key={t}>{t}</option>)}
                  </select></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>}

    {progress && <p role="status"><progress /> {progress}</p>}
    {error && <p className="ws-data-error" role="alert">{error}</p>}
    {draft && <>
      <DataGrid key={draft.id} data={draft} sample />
      <button disabled={busy || (sheets.length > 1 && selectedSheets.length === 0)} className="ws-primary" onClick={save}>
        {sheets.length > 1 && selectedSheets.length > 1 ? `Import ${selectedSheets.length} worksheets` : "Import dataset"}
      </button>
    </>}
  </>;
}
