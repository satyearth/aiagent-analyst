"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Dataset } from "@/lib/data/catalog";
import type { workbook } from "@/lib/data/engine";
import { DataGrid } from "./data-preview";
import { useDatasets } from "./datasets";
import { Glyph } from "./glyph";

type Sheets = Awaited<ReturnType<typeof workbook>>;
export function ImportData() {
  const store = useDatasets();
  const router = useRouter();
  const [source, setSource] = useState<File>();
  const [sheets, setSheets] = useState<Sheets>([]);
  const [draft, setDraft] = useState<Dataset>();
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
  async function prepare(file: File, sheet?: Sheets[number]) {
    const token = ++generation.current;
    clearTable();
    setDraft(undefined); setError(""); setSource(file);
    if (!sheet) setSheets([]);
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
        setSheets(choices); sheet = choices[0];
      }
      setProgress("Reading rows and detecting schema…");
      const data = await engine.inspect(file, sheet);
      if (token !== generation.current) { await engine.discard(data.id); return; }
      owned.current = data.id; setDraft(data);
    } catch (e) {
      if (token === generation.current) setError(e instanceof Error ? e.message : String(e));
    } finally { if (token === generation.current) setProgress(""); }
  }
  async function save() {
    if (!draft || !source) return;
    setError(""); setProgress("Saving original locally…");
    try {
      await store.save(draft, source);
      owned.current = undefined;
      router.push("/workspace/data-preview");
    } catch (e) { setError(String(e)); setProgress(""); }
  }
  const busy = !!progress || !store.ready;
  return <><h1>Import Data</h1><p className="ws-description">Open a local file to review its schema and rows.</p>
    <section className="ws-empty ws-drop" data-drag={drag} onDragOver={e => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false);
        if (busy) return;
        if (e.dataTransfer.files.length !== 1) { setError("Drop one file at a time."); return; }
        void prepare(e.dataTransfer.files[0]);
      }}>
      <span className="ws-tile"><Glyph name="import-data" /></span><h2>Drop your file here</h2><p>CSV, XLSX, JSON or Parquet</p>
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
    </section>
    {sheets.length > 0 && source && <label className="ws-sheet-picker">Worksheet <select disabled={busy} value={draft?.sheet} onChange={e => void prepare(source, sheets[e.target.selectedIndex])}>
      {sheets.map(s => <option key={s.sheet}>{s.sheet}</option>)}</select></label>}
    {progress && <p role="status"><progress /> {progress}</p>}
    {error && <p className="ws-data-error" role="alert">{error}</p>}
    {draft && <><DataGrid key={draft.id} data={draft} sample /><button disabled={busy} className="ws-primary" onClick={save}>Import dataset</button></>}
  </>;
}
