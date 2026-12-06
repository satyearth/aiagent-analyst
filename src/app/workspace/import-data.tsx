"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { replaceDatasetFile, type Dataset } from "@/lib/data/catalog";
import type { ColumnConfig, ImportOptions } from "@/lib/data/engine";
import { rowsToCsvBytes, type WorkbookSheet, type EncodingOption } from "@/lib/data/import-parsers";
import type { CombineMode } from "@/lib/data/combine";
import type { ImportTemplate } from "@/lib/data/types";
import { sampleCatalog, type SampleSpec } from "@/lib/data/samples";
import { DataGrid } from "./data-preview";
import { useDatasets } from "./datasets";
import { Glyph } from "./glyph";

type ImportTab = "upload" | "paste" | "blank" | "samples" | "combine";
const importTypes = ["VARCHAR", "DOUBLE", "BIGINT", "DATE", "BOOLEAN"];
const supportedExts = /\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx|ods|xml|pdf|zip)$/i;
const formatBadges = ["Excel .xlsx", "ODS", "CSV", "TSV", "TXT", "JSON / JSONL", "Parquet", "XML", "PDF Tables", "ZIP"];

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ImportData() {
  const { confirm } = useWorkspaceDialog();
  const store = useDatasets();
  const router = useRouter();
  const [tab, setTab] = useState<ImportTab>("upload");

  // Single-file wizard state
  const [source, setSource] = useState<File>();
  const [queue, setQueue] = useState<File[]>([]);
  const [sheets, setSheets] = useState<WorkbookSheet[]>([]);
  const [selectedSheets, setSelectedSheets] = useState<string[]>([]);
  const [draft, setDraft] = useState<Dataset>();
  const [datasetName, setDatasetName] = useState("");
  const [description, setDescription] = useState("");
  const [detected, setDetected] = useState<{ encoding?: string; delimiter?: string; hasHeader?: boolean }>({});
  const [configs, setConfigs] = useState<ColumnConfig[]>([]);
  const [customized, setCustomized] = useState(false);
  const [options, setOptions] = useState<ImportOptions>({ delimiter: "auto", encoding: "auto", headerRow: 1, jsonArrayMode: "stringify" });
  const [templateName, setTemplateName] = useState("");
  const [editPdfGrid, setEditPdfGrid] = useState(false);

  // Replace-source state
  const [replaceTargetId, setReplaceTargetId] = useState("");
  const [compatReport, setCompatReport] = useState<{ compatible: boolean; missingColumns: string[]; addedColumns: string[]; typeChanges: { name: string; from: string; to: string }[] }>();
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Paste & Blank Table state
  const [pasteName, setPasteName] = useState("Pasted dataset");
  const [pasteText, setPasteText] = useState("");
  const [blankName, setBlankName] = useState("Custom table");
  const [blankCols, setBlankCols] = useState<{ name: string; type: string }[]>([
    { name: "Item", type: "VARCHAR" },
    { name: "Category", type: "VARCHAR" },
    { name: "Value", type: "DOUBLE" },
  ]);
  const [blankRows, setBlankRows] = useState<string[][]>([
    ["Item 1", "General", "10"],
    ["Item 2", "General", "20"],
    ["", "", ""],
  ]);

  // Samples & Combine state
  const [sampleCat, setSampleCat] = useState("All");
  const [leftId, setLeftId] = useState(store.datasets[0]?.id ?? "");
  const [rightId, setRightId] = useState(store.datasets[1]?.id ?? store.datasets[0]?.id ?? "");
  const [combineMode, setCombineMode] = useState<CombineMode>("append");
  const [leftKey, setLeftKey] = useState("");
  const [rightKey, setRightKey] = useState("");
  const [combineName, setCombineName] = useState("");
  const [combinePreview, setCombinePreview] = useState<{ columns: string[]; rows: (string | null)[][]; totalRows: number }>();

  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drag, setDrag] = useState(false);
  const owned = useRef<string | undefined>(undefined);
  const generation = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  function clearTable() {
    const id = owned.current;
    owned.current = undefined;
    if (id) void import("@/lib/data/engine").then(engine => engine.discard(id)).catch(() => {});
  }

  useEffect(() => () => { generation.current++; abortRef.current?.abort(); clearTable(); }, []);

  function syncConfigs(data: Dataset) {
    setConfigs(data.columns.map(c => ({ source: c.name, name: c.name, type: c.type, include: true })));
    setDatasetName(data.name);
    setCustomized(false);
  }

  function cancelWork() {
    generation.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    setProgress("");
  }

  async function handleSelection(files: FileList | File[]) {
    const rawArr = Array.from(files);
    if (!rawArr.length) return;
    setError(""); setNotice("");

    const expanded: File[] = [];
    for (const f of rawArr) {
      if (!f.size) { setError(`"${f.name}" is empty.`); return; }
      if (f.size > 250 * 1024 * 1024) { setError(`"${f.name}" exceeds the 250 MB browser limit.`); return; }
      if (!supportedExts.test(f.name)) {
        if (rawArr.length === 1) { setError("Choose an XLSX, ODS, CSV, TSV, TXT, JSON, JSONL, Parquet, XML, PDF, or ZIP file."); return; }
        continue;
      }
      if (/\.zip$/i.test(f.name)) {
        setProgress(`Extracting ${f.name}…`);
        try {
          const { extractZipDatasetFiles } = await import("@/lib/data/import-parsers");
          const inner = await extractZipDatasetFiles(f);
          expanded.push(...inner);
        } catch (e) {
          setProgress("");
          setError(e instanceof Error ? e.message : String(e));
          return;
        }
        setProgress("");
      } else {
        expanded.push(f);
      }
    }

    if (!expanded.length) { setError("No supported dataset files found."); return; }
    if (expanded.length === 1) {
      setQueue([]);
      await prepare(expanded[0]);
      return;
    }
    clearTable();
    setDraft(undefined);
    setSource(undefined);
    setSheets([]);
    setCompatReport(undefined);
    setQueue(expanded);
  }

  async function prepare(file: File, sheet?: WorkbookSheet, customOpts?: ImportOptions, preserveSheets = false) {
    if (customized && draft && !(await confirm("Replace the current staged import preview?", "Replace preview"))) return;
    const token = ++generation.current;
    const ac = new AbortController();
    abortRef.current = ac;
    clearTable();
    setDraft(undefined); setError(""); setNotice(""); setSource(file); setDetected({}); setCompatReport(undefined);
    if (!sheet && !preserveSheets) {
      setSheets([]);
      setSelectedSheets([]);
      setDescription("");
      setEditPdfGrid(false);
    }
    const activeOpts = customOpts ?? (preserveSheets ? options : { delimiter: "auto", encoding: "auto", headerRow: 1, jsonArrayMode: "stringify" });
    if (!preserveSheets && !customOpts) { setOptions(activeOpts); setAdvancedOpen(false); }

    setProgress("Validating file…");
    try {
      if (!file.size) throw new Error("The file is empty.");
      if (file.size > 250 * 1024 * 1024) throw new Error("Choose a local file under 250 MB for browser processing.");
      if (!supportedExts.test(file.name)) throw new Error("Choose an XLSX, ODS, CSV, TSV, TXT, JSON, JSONL, Parquet, XML, or PDF file.");

      const ext = file.name.split(".").pop()!.toLowerCase();
      const engine = await import("@/lib/data/engine");
      if (["xlsx", "ods", "xml", "pdf"].includes(ext) && !sheet) {
        setProgress(`Extracting ${ext.toUpperCase()} structure…`);
        const choices = await engine.workbook(file, ext);
        if (!choices.length) throw new Error(`No worksheets or tables found in ${ext.toUpperCase()} file.`);
        if (token !== generation.current || ac.signal.aborted) return;
        setSheets(choices);
        sheet = choices[0];
        setSelectedSheets([choices[0].sheet]);
      }

      setProgress("Detecting schema and previewing rows…");
      const hasCustom = Boolean(
        (activeOpts.delimiter && activeOpts.delimiter !== "auto") ||
        (activeOpts.encoding && activeOpts.encoding !== "auto") ||
        (activeOpts.headerRow !== undefined && activeOpts.headerRow !== 1) ||
        activeOpts.startRow || activeOpts.maxRows || activeOpts.colStart || activeOpts.colEnd ||
        (activeOpts.jsonArrayMode && activeOpts.jsonArrayMode !== "stringify"),
      );
      const res = await engine.inspectWithMeta(file, sheet, hasCustom ? activeOpts : undefined);
      if (token !== generation.current || ac.signal.aborted) { await engine.discard(res.dataset.id); return; }
      owned.current = res.dataset.id;
      setDraft(res.dataset);
      setDetected(res.detected);
      syncConfigs(res.dataset);

      if (replaceTargetId) {
        const target = store.datasets.find(d => d.id === replaceTargetId);
        if (target) {
          const { checkSchemaCompatibility } = await import("@/lib/data/import-parsers");
          setCompatReport(checkSchemaCompatibility(target.columns, res.dataset.columns));
        }
      }
    } catch (e) {
      if (token === generation.current && !ac.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (token === generation.current) setProgress("");
      abortRef.current = null;
    }
  }

  async function applyPdfCellEdit(rowIdx: number, colIdx: number, val: string) {
    if (!draft?.sheet) return;
    setSheets(prev => prev.map(s => {
      if (s.sheet !== draft.sheet) return s;
      const nextData = s.data.map((r, ri) => ri === rowIdx ? r.map((c, ci) => ci === colIdx ? val : c) : r);
      return { ...s, data: nextData };
    }));
  }

  async function commitEditedPdfSheet() {
    if (!source || !draft?.sheet) return;
    const editedSheet = sheets.find(s => s.sheet === draft.sheet);
    if (editedSheet) {
      const csvBytes = rowsToCsvBytes(editedSheet.data);
      const cleanName = source.name.replace(/\.pdf$/i, ".csv");
      await prepare(new File([new Uint8Array(csvBytes)], cleanName, { type: "text/csv" }), undefined, options, false);
      setEditPdfGrid(false);
    }
  }

  async function save() {
    if (!draft || !source) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setError(""); setProgress("Saving locally to OPFS / IndexedDB…");
    const engine = await import("@/lib/data/engine");
    const finalName = datasetName.trim() || draft.name;
    const desc = description.trim() || undefined;
    try {
      const hasCustom = Boolean(
        (options.delimiter && options.delimiter !== "auto") ||
        (options.encoding && options.encoding !== "auto") ||
        (options.headerRow !== undefined && options.headerRow !== 1) ||
        options.startRow || options.maxRows || options.colStart || options.colEnd ||
        (options.jsonArrayMode && options.jsonArrayMode !== "stringify"),
      );
      const schemaEdited = configs.some(c => !c.include || c.name.trim() !== c.source || c.type !== draft.columns.find(col => col.name === c.source)?.type);

      if (replaceTargetId) {
        if (compatReport && !compatReport.compatible && !(await confirm(`The new file is missing ${compatReport.missingColumns.length} column(s).`, "Replace source", true))) {
          setProgress(""); return;
        }
        let fileToStore = source;
        let meta = draft;
        if (schemaEdited || hasCustom) {
          fileToStore = await engine.materializeConfigured(draft, configs);
          meta = await engine.inspect(fileToStore);
        }
        await engine.discard(draft.id);
        await engine.discard(replaceTargetId).catch(() => {});
        owned.current = undefined;
        await replaceDatasetFile(replaceTargetId, {
          format: meta.format,
          sheet: meta.sheet,
          columns: meta.columns,
          rowCount: meta.rowCount,
          fingerprint: draft.fingerprint,
          workbookName: draft.workbookName,
          description: desc ?? store.datasets.find(d => d.id === replaceTargetId)?.description,
        }, fileToStore);
        await store.select(replaceTargetId);
        setReplaceTargetId("");
        router.push("/workspace/data-preview");
        return;
      }

      if (sheets.length > 1 && selectedSheets.length > 1) {
        for (let i = 0; i < selectedSheets.length; i++) {
          if (ac.signal.aborted) throw new Error("Import cancelled.");
          const sheetName = selectedSheets[i];
          const sheetObj = sheets.find(s => s.sheet === sheetName);
          if (!sheetObj) continue;
          setProgress(`Importing ${i + 1} of ${selectedSheets.length}: ${sheetName}…`);
          const sub = await engine.inspect(source, sheetObj, hasCustom ? options : undefined);
          try {
            const subFile = await engine.materializeConfigured(sub, sub.columns.map(c => ({ source: c.name, name: c.name, type: c.type, include: true })));
            const finalSub = await engine.inspect(subFile);
            await store.save({ ...finalSub, name: `${finalName.replace(/\.[^.]+$/, "")} · ${sheetName}`, sheet: sheetName, workbookName: source.name, description: desc }, subFile);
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

      if (schemaEdited || hasCustom) {
        const preparedFile = await engine.materializeConfigured(draft, configs);
        const finalDataset = await engine.inspect(preparedFile);
        await engine.discard(draft.id);
        owned.current = undefined;
        await store.save({ ...finalDataset, name: finalName, sheet: draft.sheet, workbookName: draft.workbookName, fingerprint: draft.fingerprint, description: desc }, preparedFile);
      } else {
        await store.save({ ...draft, name: finalName, description: desc }, source);
        owned.current = undefined;
      }
      router.push("/workspace/data-preview");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setProgress(""); }
    finally { abortRef.current = null; }
  }

  async function saveQueue() {
    if (!queue.length) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setError("");
    const engine = await import("@/lib/data/engine");
    try {
      for (let i = 0; i < queue.length; i++) {
        if (ac.signal.aborted) throw new Error("Multi-file import cancelled.");
        const f = queue[i];
        setProgress(`Importing file ${i + 1} of ${queue.length}: ${f.name}…`);
        const ext = f.name.split(".").pop()!.toLowerCase();
        const sheet = ["xlsx", "ods", "xml", "pdf"].includes(ext) ? (await engine.workbook(f, ext))[0] : undefined;
        const inspected = await engine.inspect(f, sheet);
        await store.save(inspected, f);
      }
      setQueue([]);
      router.push("/workspace/data-preview");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setProgress(""); }
    finally { abortRef.current = null; }
  }

  async function saveTemplate() {
    const label = templateName.trim();
    if (!label) { setError("Enter a template name."); return; }
    const tpl: ImportTemplate = { id: crypto.randomUUID(), name: label, ...options };
    await store.updateProject(p => ({ importTemplates: [...(p.importTemplates ?? []).filter(t => t.name !== label), tpl] }));
    setTemplateName("");
    setNotice(`Saved import template "${label}".`);
  }

  async function applyTemplate(tpl: ImportTemplate) {
    const next: ImportOptions = {
      delimiter: tpl.delimiter ?? "auto",
      encoding: tpl.encoding ?? "auto",
      headerRow: tpl.headerRow ?? 1,
      startRow: tpl.startRow,
      maxRows: tpl.maxRows,
      colStart: tpl.colStart,
      colEnd: tpl.colEnd,
      jsonArrayMode: tpl.jsonArrayMode ?? "stringify",
    };
    setOptions(next);
    if (source) await prepare(source, activeSheet, next, true);
  }

  async function previewPasted() {
    if (!pasteText.trim()) { setError("Paste CSV, TSV, JSON, or XML data first."); return; }
    const { detectPastedFormat } = await import("@/lib/data/import-parsers");
    const ext = detectPastedFormat(pasteText);
    const name = (pasteName.trim() || "Pasted dataset").replace(/\.[^.]+$/, "") + "." + ext;
    const file = new File([pasteText], name, { type: "text/plain" });
    setTab("upload");
    await prepare(file);
  }

  async function createBlank() {
    if (!blankCols.length) { setError("Add at least one column."); return; }
    setError(""); setProgress("Creating table locally…");
    try {
      const { dedupeHeaders } = await import("@/lib/data/import-parsers");
      const headers = dedupeHeaders(blankCols.map(c => c.name));
      const nonEmpty = blankRows.filter(r => r.some(cell => cell.trim() !== ""));
      if (!nonEmpty.length) throw new Error("Enter at least one non-empty row in your table.");
      const bytes = rowsToCsvBytes([headers, ...nonEmpty.map(r => headers.map((_, i) => r[i] ?? ""))]);
      const safeTitle = (blankName.trim() || "Custom table").replace(/\.[^.]+$/, "");
      const file = new File([new Uint8Array(bytes)], safeTitle + ".csv", { type: "text/csv" });
      const engine = await import("@/lib/data/engine");
      const inspected = await engine.inspect(file);
      const configsForBlank = inspected.columns.map((c, i) => ({ source: c.name, name: c.name, type: blankCols[i]?.type || c.type, include: true }));
      const needsCast = configsForBlank.some((c, i) => c.type !== inspected.columns[i].type);
      if (needsCast) {
        const parquet = await engine.materializeConfigured(inspected, configsForBlank);
        const finalDs = await engine.inspect(parquet);
        await engine.discard(inspected.id);
        await store.save({ ...finalDs, name: safeTitle + ".csv" }, parquet);
      } else {
        await store.save(inspected, file);
      }
      router.push("/workspace/data-preview");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setProgress(""); }
  }

  async function importSample(sample: SampleSpec) {
    setError(""); setProgress(`Loading ${sample.title}…`);
    try {
      const res = await fetch(sample.path);
      if (!res.ok) throw new Error(`Could not open ${sample.title}.`);
      const file = new File([await res.blob()], sample.filename, { type: "text/csv" });
      const engine = await import("@/lib/data/engine");
      const data = await engine.inspect(file);
      await store.save({ ...data, description: sample.description, retailDemo: sample.id === "sales-clean" }, file);
      router.push("/workspace/data-preview");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setProgress(""); }
  }

  async function importRetailMultiProject() {
    setError(""); setProgress("Loading Retail Multi-Table Project (4 files)…");
    try {
      const engine = await import("@/lib/data/engine");
      const files = [
        { url: "/samples/retail-project/January_Sales.xlsx", name: "January_Sales.xlsx" },
        { url: "/samples/retail-project/February_Sales.xlsx", name: "February_Sales.xlsx" },
        { url: "/samples/retail-project/Customers.xlsx", name: "Customers.xlsx", allSheets: true },
        { url: "/samples/retail-project/Products.csv", name: "Products.csv" },
      ];
      for (const spec of files) {
        const res = await fetch(spec.url);
        if (!res.ok) throw new Error(`Missing ${spec.name}`);
        const f = new File([await res.blob()], spec.name);
        const ext = spec.name.split(".").pop()!.toLowerCase();
        if (ext === "xlsx") {
          const sheetsList = await engine.workbook(f, "xlsx");
          const targetSheets = spec.allSheets ? sheetsList : [sheetsList[0]];
          for (const sh of targetSheets) {
            const ds = await engine.inspect(f, sh);
            await store.save({ ...ds, name: targetSheets.length > 1 ? `${spec.name.replace(/\.xlsx$/i, "")} · ${sh.sheet}` : spec.name }, f);
          }
        } else {
          const ds = await engine.inspect(f);
          await store.save(ds, f);
        }
      }
      router.push("/workspace/data-preview");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setProgress(""); }
  }

  async function runCombinePreview() {
    const left = store.datasets.find(d => d.id === leftId);
    const right = store.datasets.find(d => d.id === rightId);
    if (!left || !right) { setError("Select two datasets from this project."); return; }
    setError(""); setProgress("Computing combined preview…");
    try {
      const { previewCombine } = await import("@/lib/data/combine");
      setCombinePreview(await previewCombine(left, right, combineMode, leftKey || left.columns[0]?.name, rightKey || right.columns[0]?.name));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setProgress(""); }
  }

  async function saveCombined() {
    const left = store.datasets.find(d => d.id === leftId);
    const right = store.datasets.find(d => d.id === rightId);
    if (!left || !right) { setError("Select two datasets from this project."); return; }
    setError(""); setProgress("Saving combined Parquet dataset…");
    try {
      const { materializeCombine } = await import("@/lib/data/combine");
      const { file, dataset } = await materializeCombine(left, right, combineMode, leftKey || left.columns[0]?.name, rightKey || right.columns[0]?.name, combineName);
      await store.save({ ...dataset, isDerived: true, dependsOn: [left.id, right.id] }, file);
      router.push("/workspace/data-preview");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setProgress(""); }
  }

  const busy = !!progress || !store.ready;
  const ext = source?.name.split(".").pop()?.toLowerCase() ?? "";
  const isTabularSheet = ["xlsx", "ods", "xml", "pdf"].includes(ext);
  const isDelimited = ["csv", "tsv", "txt"].includes(ext);
  const isJson = ["json", "jsonl", "ndjson"].includes(ext);
  const activeSheet = sheets.find(s => s.sheet === draft?.sheet);
  const duplicateMatch = draft?.fingerprint ? store.datasets.find(d => d.fingerprint === draft.fingerprint && d.id !== replaceTargetId) : undefined;
  const categories = ["All", ...Array.from(new Set(sampleCatalog.map(s => s.category)))];
  const visibleSamples = sampleCat === "All" ? sampleCatalog : sampleCatalog.filter(s => s.category === sampleCat);
  const leftDs = store.datasets.find(d => d.id === leftId) ?? store.datasets[0];
  const rightDs = store.datasets.find(d => d.id === rightId) ?? store.datasets[1] ?? store.datasets[0];
  const templates = store.project?.importTemplates ?? [];
  const history = store.project?.importHistory ?? [];

  return <>
    <header className="ws-page-head">
      <div>
        <h1>Import Data</h1>
        <p>Bring local files, folders, ZIPs, pasted data, blank tables, or sample datasets into Cleanlytics — 100% inside your browser.</p>
      </div>
    </header>

    <ol className="ws-import-progress" aria-label="Import steps"><li aria-current={!draft ? "step" : undefined}>Select a source</li><li aria-current={draft ? "step" : undefined}>Review preview</li><li>Import</li></ol>
    <div className="ws-segmented ws-import-tabs" role="tablist" aria-label="Import sources" onKeyDown={event => {
      const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      const current = tabs.findIndex(button => button === event.target);
      if (current < 0) return;
      const positions: Partial<Record<string, number>> = {
        ArrowLeft: (current - 1 + tabs.length) % tabs.length,
        ArrowRight: (current + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      };
      const next = positions[event.key];
      if (next === undefined) return;
      event.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    }}>
      {([
        ["upload", "Upload Files"],
        ["paste", "Paste Data"],
        ["blank", "Blank Table"],
        ["samples", `Sample Datasets (${sampleCatalog.length})`],
        ["combine", "Combine Datasets"],
      ] as [ImportTab, string][]).map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => { setTab(id); setError(""); setNotice(""); }}>{label}</button>
      ))}
    </div>

    {tab === "upload" && <>
      {replaceTargetId && (
        <div className="ws-bar" style={{ background: "var(--tint-blue)", marginTop: 12, borderRadius: 12, border: "1px solid var(--line)" }}>
          <span>Replacing source for <strong>{store.datasets.find(d => d.id === replaceTargetId)?.name ?? replaceTargetId}</strong></span>
          <button className="ws-tool" onClick={() => { setReplaceTargetId(""); setCompatReport(undefined); }}>Cancel replace</button>
        </div>
      )}

      <section className="ws-empty ws-drop" data-drag={drag}
        onDragOver={e => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); if (!busy) void handleSelection(e.dataTransfer.files); }}>
        <span className="ws-tile"><Glyph name="import-data" /></span>
        <h2>Drop files here or browse your device</h2>
        <p>Review the detected format and preview your records before importing.</p>
        <input hidden multiple ref={picker} type="file"
          accept=".csv,.tsv,.txt,.json,.jsonl,.ndjson,.parquet,.xlsx,.ods,.xml,.pdf,.zip"
          onChange={e => { if (e.target.files?.length) void handleSelection(e.target.files); e.target.value = ""; }} />
        <div className="ws-empty-actions">
          <button className="ws-primary" disabled={busy} onClick={() => picker.current?.click()}>Choose file</button>
          <button className="ws-tool" disabled={busy} onClick={() => {
            const input = document.createElement("input");
            input.type = "file";
            input.multiple = true;
            if (!("webkitdirectory" in input)) {
              setError("Folder import is not supported in this browser; select multiple files or a ZIP archive instead.");
              return;
            }
            input.setAttribute("webkitdirectory", "");
            input.onchange = () => {
              if (input.files?.length) void handleSelection(input.files);
            };
            input.click();
          }}>Browse folder</button>
          <button className="ws-tool" disabled={busy} onClick={async () => {
            setProgress("Opening sample…");
            try {
              const response = await fetch("/samples/retail-sales.csv");
              if (!response.ok) throw new Error("Could not open the sample.");
              await prepare(new File([await response.blob()], "Sample retail sales.csv"));
            } catch (e) { setError(String(e)); setProgress(""); }
          }}>Load sample dataset</button>
        </div>
        <div className="ws-format-chips" aria-label="Supported formats">
          {formatBadges.map(b => <span key={b}>{b}</span>)}
        </div>
        <div className="ws-privacy-note"><Glyph name="shield" /><span>Processed locally in your browser · Files never leave this device</span></div>
      </section>

      {queue.length > 1 && (
        <section className="ws-panel ws-data ws-controls">
          <h2>Multi-file import queue ({queue.length} files)</h2>
          <div className="ws-queue">
            {queue.map((f, i) => (
              <div key={f.name + i} className="ws-queue-item">
                <span><strong>{f.name}</strong> · {f.name.split(".").pop()?.toUpperCase()} · {formatBytes(f.size)}</span>
                <button className="ws-tool" disabled={busy} onClick={() => setQueue(q => q.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
          </div>
          <fieldset>
            <button className="ws-primary" disabled={busy} onClick={() => void saveQueue()}>Import {queue.length} files</button>
            <button disabled={busy} onClick={() => setQueue([])}>Clear queue</button>
          </fieldset>
        </section>
      )}

      {source && draft && (
        <section className="ws-panel ws-data ws-controls">
          <div className="ws-bar">
            <div>
              <h2 style={{ border: 0, padding: 0 }}>Ready to import · {source.name}</h2>
              <p>
                {ext.toUpperCase()} · {formatBytes(source.size)} · {draft.rowCount.toLocaleString()} rows × {draft.columns.length} columns
                {draft.sheet && ` · Sheet: ${draft.sheet}`}
                {detected.encoding && ` · ${detected.encoding.toUpperCase()}`}
                {detected.delimiter && ` · Delimiter: ${detected.delimiter === "\t" ? "Tab" : detected.delimiter}`}
              </p>
            </div>
            <span className="ws-badge ws-badge-ok">Auto-detected</span>
          </div>

          {duplicateMatch && (
            <div className="ws-bar" role="status" style={{ background: "var(--tint-blue)" }}>
              <span>Duplicate file fingerprint detected: matches <strong>{duplicateMatch.name}</strong>.</span>
              <div className="ws-bar-group">
                <button className="ws-tool" onClick={() => { void store.select(duplicateMatch.id).then(() => router.push("/workspace/data-preview")); }}>Open existing</button>
                <button className="ws-tool" onClick={() => {
                  setReplaceTargetId(duplicateMatch.id);
                  if (draft) {
                    void import("@/lib/data/import-parsers").then(({ checkSchemaCompatibility }) =>
                      setCompatReport(checkSchemaCompatibility(duplicateMatch.columns, draft.columns)));
                  }
                }}>Replace existing</button>
              </div>
            </div>
          )}

          {compatReport && (
            <div className="ws-bar" role="status">
              <span>
                Schema check: {compatReport.compatible ? "Compatible" : `Missing ${compatReport.missingColumns.join(", ")}`}
                {compatReport.addedColumns.length > 0 && ` · Added: ${compatReport.addedColumns.join(", ")}`}
                {compatReport.typeChanges.length > 0 && ` · Type changes: ${compatReport.typeChanges.map(t => `${t.name} (${t.from}→${t.to})`).join(", ")}`}
              </span>
            </div>
          )}

          <fieldset disabled={busy}>
            <legend>Dataset identity</legend>
            <label>Dataset name<input value={datasetName} onChange={e => setDatasetName(e.target.value)} /></label>
            <label>Notes (optional)<input placeholder="Optional dataset description" value={description} onChange={e => setDescription(e.target.value)} /></label>
            {sheets.length > 0 && (
              <label className="ws-sheet-picker" style={{ padding: 0 }}>Worksheet
                <select disabled={busy} value={draft.sheet} onChange={e => void prepare(source, sheets[e.target.selectedIndex], options, true)}>
                  {sheets.map(s => <option key={s.sheet}>{s.sheet}</option>)}
                </select>
              </label>
            )}
            {ext === "pdf" && activeSheet && (
              <button type="button" onClick={() => setEditPdfGrid(v => !v)}>{editPdfGrid ? "Hide PDF cell editor" : "Inspect & edit PDF table"}</button>
            )}
          </fieldset>

          {ext === "pdf" && editPdfGrid && activeSheet && (
            <div style={{ padding: "0 1rem 1rem" }}>
              <p>Digitally generated PDF table extraction. Inspect or correct cells below before importing:</p>
              <div className="ws-grid-scroll">
                <table>
                  <tbody>
                    {activeSheet.data.slice(0, 40).map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx}><input aria-label={`PDF R${rIdx + 1}C${cIdx + 1}`} value={String(cell ?? "")} onChange={e => void applyPdfCellEdit(rIdx, cIdx, e.target.value)} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button className="ws-tool" style={{ marginTop: 8 }} onClick={() => void commitEditedPdfSheet()}>Apply PDF edits to preview</button>
            </div>
          )}

          <details open={advancedOpen} onToggle={e => setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}>
            <summary>Advanced import options (collapsed by default)</summary>
            {sheets.length > 1 && (
              <fieldset disabled={busy}>
                <legend>Import multiple worksheets as separate datasets</legend>
                {sheets.map(s => (
                  <label key={s.sheet}>
                    <input type="checkbox" checked={selectedSheets.includes(s.sheet)}
                      onChange={e => setSelectedSheets(prev => e.target.checked ? [...prev, s.sheet] : prev.filter(x => x !== s.sheet))} />
                    {s.sheet} ({Math.max(0, s.data.length - 1)} rows)
                  </label>
                ))}
              </fieldset>
            )}

            {(isDelimited || isTabularSheet || isJson) && (
              <fieldset disabled={busy}>
                <legend>Parsing, header &amp; range options</legend>
                {isJson && (
                  <label>Nested JSON arrays<select value={options.jsonArrayMode ?? "stringify"}
                    onChange={e => setOptions({ ...options, jsonArrayMode: e.target.value as "stringify" | "expand" })}>
                    <option value="stringify">Keep as JSON text</option>
                    <option value="expand">Expand arrays into rows</option>
                  </select></label>
                )}
                {isDelimited && <>
                  <label>Delimiter<select value={options.delimiter ?? "auto"}
                    onChange={e => setOptions({ ...options, delimiter: e.target.value as ImportOptions["delimiter"] })}>
                    <option value="auto">Auto-detect</option>
                    <option value=",">Comma (,)</option>
                    <option value={"\t"}>Tab (\t)</option>
                    <option value=";">Semicolon (;)</option>
                    <option value="|">Pipe (|)</option>
                  </select></label>
                  <label>Encoding<select value={options.encoding ?? "auto"}
                    onChange={e => setOptions({ ...options, encoding: e.target.value as EncodingOption })}>
                    <option value="auto">Auto-detect</option>
                    <option value="utf-8">UTF-8</option>
                    <option value="windows-1252">Windows-1252 / Latin-1</option>
                    <option value="utf-16le">UTF-16 LE</option>
                  </select></label>
                </>}
                {!isJson && <>
                  <label>Header row (0 = none)<input type="number" min={0} max={100} value={options.headerRow ?? 1}
                    onChange={e => setOptions({ ...options, headerRow: Math.max(0, Number(e.target.value)) })} /></label>
                  <label>Start data row<input type="number" min={1} placeholder="Auto" value={options.startRow ?? ""}
                    onChange={e => setOptions({ ...options, startRow: e.target.value ? Number(e.target.value) : undefined })} /></label>
                  <label>Max rows<input type="number" min={1} placeholder="All" value={options.maxRows ?? ""}
                    onChange={e => setOptions({ ...options, maxRows: e.target.value ? Number(e.target.value) : undefined })} /></label>
                </>}
                {isTabularSheet && <>
                  <label>Start col<input type="number" min={1} placeholder="1" value={options.colStart ?? ""}
                    onChange={e => setOptions({ ...options, colStart: e.target.value ? Number(e.target.value) : undefined })} /></label>
                  <label>End col<input type="number" min={1} placeholder="All" value={options.colEnd ?? ""}
                    onChange={e => setOptions({ ...options, colEnd: e.target.value ? Number(e.target.value) : undefined })} /></label>
                </>}
                <button onClick={() => void prepare(source, activeSheet, options, true)}>Re-detect with options</button>
              </fieldset>
            )}

            <fieldset disabled={busy}>
              <legend>Import templates</legend>
              <input aria-label="Import template name" placeholder="Template name" value={templateName} onChange={e => setTemplateName(e.target.value)} />
              <button type="button" onClick={() => void saveTemplate()}>Save template</button>
              {templates.map(t => (
                <span key={t.id} className="ws-col-chip">
                  <button type="button" onClick={() => void applyTemplate(t)}>Apply {t.name}</button>
                  <button type="button" aria-label={`Delete template ${t.name}`} onClick={() => void store.updateProject(p => ({ importTemplates: (p.importTemplates ?? []).filter(x => x.id !== t.id) }))}>×</button>
                </span>
              ))}
            </fieldset>

            {configs.length > 0 && (
              <div className="ws-grid-scroll" style={{ margin: "0 1rem 1rem" }}>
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
            )}
          </details>
        </section>
      )}

      {history.length > 0 && (
        <section className="ws-panel ws-data ws-controls">
          <h2>Recent imports</h2>
          <div className="ws-queue">
            {history.slice(0, 6).map(h => {
              const stillExists = store.datasets.some(d => d.id === h.datasetId);
              return (
                <div key={h.id} className="ws-queue-item">
                  <span><strong>{h.datasetName}</strong> · {h.format.toUpperCase()} · {h.rows.toLocaleString()} × {h.columns} · {new Date(h.importedAt).toLocaleString()}</span>
                  {stillExists && (
                    <div className="ws-bar-group">
                      <button className="ws-tool" onClick={() => { void store.select(h.datasetId).then(() => router.push("/workspace/data-preview")); }}>Open</button>
                      <button className="ws-tool" onClick={() => { setReplaceTargetId(h.datasetId); picker.current?.click(); }}>Replace source</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </>}

    {tab === "paste" && (
      <section className="ws-panel ws-data ws-controls">
        <h2>Paste CSV, TSV, JSON, or XML</h2>
        <fieldset disabled={busy}>
          <label>Dataset name<input value={pasteName} onChange={e => setPasteName(e.target.value)} /></label>
        </fieldset>
        <div style={{ padding: "0 1rem" }}>
          <textarea className="ws-paste" aria-label="Paste tabular data" placeholder={"Region\tProduct\tSales\nNorth\tNotebook\t420"} value={pasteText} onChange={e => setPasteText(e.target.value)} />
        </div>
        <fieldset disabled={busy}>
          <button className="ws-primary" onClick={() => void previewPasted()}>Preview pasted data</button>
        </fieldset>
      </section>
    )}

    {tab === "blank" && (
      <section className="ws-panel ws-data ws-controls">
        <h2>Create blank table</h2>
        <fieldset disabled={busy}>
          <label>Table name<input value={blankName} onChange={e => setBlankName(e.target.value)} /></label>
          <button type="button" onClick={() => {
            const idx = blankCols.length + 1;
            setBlankCols(c => [...c, { name: `Column_${idx}`, type: "VARCHAR" }]);
            setBlankRows(rs => rs.map(r => [...r, ""]));
          }}>+ Add column</button>
          <button type="button" onClick={() => setBlankRows(rs => [...rs, new Array(blankCols.length).fill("")])}>+ Add row</button>
        </fieldset>
        <div className="ws-grid-scroll" style={{ margin: "0 1rem" }}>
          <table>
            <thead>
              <tr>
                {blankCols.map((col, cIdx) => (
                  <th key={cIdx}>
                    <input aria-label={`Blank column ${cIdx + 1} name`} value={col.name}
                      onChange={e => setBlankCols(cs => cs.map((c, j) => j === cIdx ? { ...c, name: e.target.value } : c))} />
                    <select aria-label={`Blank column ${cIdx + 1} type`} value={col.type}
                      onChange={e => setBlankCols(cs => cs.map((c, j) => j === cIdx ? { ...c, type: e.target.value } : c))}>
                      {importTypes.map(t => <option key={t}>{t}</option>)}
                    </select>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {blankRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {blankCols.map((_, cIdx) => (
                    <td key={cIdx}>
                      <input aria-label={`Row ${rIdx + 1} Col ${cIdx + 1}`} value={row[cIdx] ?? ""}
                        onChange={e => setBlankRows(rs => rs.map((r, ri) => ri === rIdx ? r.map((v, ci) => ci === cIdx ? e.target.value : v) : r))} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <fieldset disabled={busy}>
          <button className="ws-primary" onClick={() => void createBlank()}>Create &amp; preview table</button>
        </fieldset>
      </section>
    )}

    {tab === "samples" && (
      <section className="ws-panel ws-data ws-controls">
        <div className="ws-bar" style={{ background: "var(--tint-blue)" }}>
          <div>
            <strong>Multi-Table Retail Project</strong>
            <p>Imports 4 related tables (<code>January_Sales.xlsx</code>, <code>February_Sales.xlsx</code>, <code>Customers.xlsx</code> [2 sheets], <code>Products.csv</code>) for Append, Join &amp; Data Modeling.</p>
          </div>
          <button className="ws-primary" disabled={busy} onClick={() => void importRetailMultiProject()}>Import multi-table retail project</button>
        </div>
        <div className="ws-bar">
          <div>
            <h2 style={{ border: 0, padding: 0 }}>Curated Sample Datasets</h2>
            <p>One-click synthetic datasets across 10 domains (clean and intentionally messy).</p>
          </div>
          <div className="ws-bar-group">
            {categories.map(cat => (
              <button key={cat} className="ws-tool" aria-pressed={sampleCat === cat} onClick={() => setSampleCat(cat)}>{cat}</button>
            ))}
          </div>
        </div>
        <div className="ws-sample-grid">
          {visibleSamples.map(s => (
            <article key={s.id} className="ws-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span className="ws-badge">{s.category}</span>
                <span className={`ws-badge ${s.quality === "Messy" ? "ws-badge-warn" : "ws-badge-ok"}`}>{s.quality}</span>
              </div>
              <strong>{s.title}</strong>
              <p>{s.description}</p>
              <small>{s.rows} rows × {s.columns} columns</small>
              <button className="ws-primary" style={{ marginTop: "auto" }} disabled={busy} onClick={() => void importSample(s)}>Import sample</button>
            </article>
          ))}
        </div>
      </section>
    )}

    {tab === "combine" && (
      <section className="ws-panel ws-data ws-controls">
        <h2>Append, merge &amp; join local datasets</h2>
        {store.datasets.length < 1 ? (
          <p style={{ padding: "1rem" }}>Import at least one dataset in this project before combining.</p>
        ) : (
          <>
            <fieldset disabled={busy}>
              <legend>Combine configuration</legend>
              <label>Operation<select value={combineMode} onChange={e => { setCombineMode(e.target.value as CombineMode); setCombinePreview(undefined); }}>
                <option value="append">Append (Stack rows)</option>
                <option value="inner">Inner join</option>
                <option value="left">Left join</option>
                <option value="right">Right join</option>
                <option value="full">Full outer join</option>
              </select></label>
              <label>First dataset<select aria-label="First dataset" value={leftDs?.id ?? ""} onChange={e => { setLeftId(e.target.value); setCombinePreview(undefined); }}>
                {store.datasets.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select></label>
              <label>Second dataset<select aria-label="Second dataset" value={rightDs?.id ?? ""} onChange={e => { setRightId(e.target.value); setCombinePreview(undefined); }}>
                {store.datasets.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select></label>
              {combineMode !== "append" && leftDs && rightDs && <>
                <label>First key<select aria-label="First join key" value={leftKey || leftDs.columns[0]?.name} onChange={e => setLeftKey(e.target.value)}>
                  {leftDs.columns.map(c => <option key={c.name}>{c.name}</option>)}
                </select></label>
                <label>Second key<select aria-label="Second join key" value={rightKey || rightDs.columns[0]?.name} onChange={e => setRightKey(e.target.value)}>
                  {rightDs.columns.map(c => <option key={c.name}>{c.name}</option>)}
                </select></label>
              </>}
              <label>Output name<input placeholder="Combined dataset" value={combineName} onChange={e => setCombineName(e.target.value)} /></label>
              <button type="button" onClick={() => void runCombinePreview()}>Preview combined</button>
              <button className="ws-primary" type="button" onClick={() => void saveCombined()}>Save combined dataset</button>
            </fieldset>
            {combinePreview && (
              <>
                <p style={{ padding: "0 1rem" }}>Previewing {combinePreview.rows.length} of {combinePreview.totalRows.toLocaleString()} combined rows</p>
                <div className="ws-grid-scroll">
                  <table>
                    <thead><tr>{combinePreview.columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
                    <tbody>{combinePreview.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v ?? <em>NULL</em>}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              </>
            )}
          </>
        )}
      </section>
    )}

    {progress && <p role="status"><progress /> {progress} <button className="ws-tool" onClick={cancelWork}>Cancel</button></p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className="ws-data-error" role="alert">{error}</p>}
    {tab === "upload" && draft && <>
      <DataGrid key={draft.id} data={draft} sample />
      <button disabled={busy || (sheets.length > 1 && selectedSheets.length === 0)} className="ws-primary" onClick={save}>
        {replaceTargetId ? "Confirm source replacement" : sheets.length > 1 && selectedSheets.length > 1 ? `Import ${selectedSheets.length} worksheets` : "Import dataset"}
      </button>
    </>}
  </>;
}
