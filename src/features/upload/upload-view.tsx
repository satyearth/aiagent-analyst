"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { excelAccept, inspectUploads, inspectUploadTable, type UploadTable } from "@/lib/parsing/file-import";
import { database, discard } from "@/lib/database/engine";
import {
  listAllCatalogWorkbooks,
  readBeginnerUpload,
  writeBeginnerUpload,
  type BeginnerUploadDraft,
  type Dataset,
} from "@/lib/storage/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { shortDatasetLabel } from "@/components/ui/workbook-tabs";
import { errorText } from "@/hooks/use-async-resource";
import { ResultTable } from "@/components/ui/chart";
import { useDatasets } from "@/providers/dataset-provider";
import { Glyph } from "@/components/ui/glyph";
import { LoadingState } from "@/components/ui/state-notice";

function roleBadge(item: UploadTable) {
  if (item.error) return "Skipped";
  if (!item.data) return "Empty";
  if (item.tableRole === "exercise") return "Helper / exercise";
  if (item.tableRole === "note") return "Notes";
  if (item.tableRole === "summary") return "Summary";
  if (item.tableRole === "reference") return "Reference";
  if (item.tableRole === "secondary") return "Additional table";
  return "Primary table";
}

function SheetPreviewCard({ item, checked, toggle, update, disabled }: {
  item: UploadTable; checked: boolean; toggle: () => void; update: (row: number) => void; disabled: boolean;
}) {
  const id = useId();
  const shortTitle = item.tableName ?? item.title;
  const metaParts = [
    item.data ? `${item.data.rowCount.toLocaleString()} rows · ${item.data.columns.length} columns` : item.error,
    item.range ? `Range ${item.range}` : "",
    item.formulaCount ? `${item.formulaCount} formula${item.formulaCount === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" · ");

  return (
    <article className="bn-worksheet">
      <div className="bn-line">
        <label className="bn-check" htmlFor={id}>
          <input id={id} type="checkbox" checked={checked} disabled={disabled || !item.data} onChange={toggle} />
          <span><strong>{shortTitle}</strong><small>{metaParts}</small></span>
        </label>
        <span className="ws-badge">{roleBadge(item)}</span>
      </div>
      {item.summaryNote && <p className="bn-soft">{item.summaryNote}</p>}
      {Boolean(item.missingCacheCount) && (
        <p className="bn-soft">
          Note: {item.missingCacheCount} formula cell{item.missingCacheCount === 1 ? "" : "s"} had no saved cached result in Excel.
        </p>
      )}
      {(item.preview || (item.sheet && item.sheet.data.some(row => row.length))) && (
        <details open={Boolean(item.ambiguous && item.data)}>
          <summary>Preview rows and header row</summary>
          {item.preview && <div className="bn-preview"><ResultTable result={item.preview} nullLabel="" /></div>}
          {item.sheet && (
            <form className="bn-inline-form" onSubmit={event => {
              event.preventDefault();
              update(Number(new FormData(event.currentTarget).get("header")));
            }}>
              <label>Header row <input type="number" name="header" defaultValue={item.headerRow ?? 0} min={0} max={item.sheet.data.length} required /></label>
              <button type="submit" className="ws-tool" disabled={disabled}>Update preview</button>
              <span className="bn-soft">Use 0 if the sheet does not contain headers.</span>
            </form>
          )}
        </details>
      )}
    </article>
  );
}

export function UploadView() {
  const router = useRouter();
  const { openProjectDataset, saveUpload, project, datasets, refreshAll } = useDatasets();
  const projectId = project!.id;
  const [recent,setRecent] = useState<Dataset[]>([]);
  useEffect(()=>{
    let live=true;
    void listAllCatalogWorkbooks().then(({projects,allDatasets})=>{
      if(!live)return;
      const seen=new Set<string>();
      const items=projects.sort((a,b)=>b.opened-a.opened).flatMap(p=>
        allDatasets.filter(d=>d.projectId===p.id).sort((a,b)=>Number(b.id===p.active)-Number(a.id===p.active))
      ).filter(d=>{
        const key=JSON.stringify([d.projectId,d.workbookName,d.fingerprint??d.rootOriginalId??d.id]);
        if(seen.has(key))return false;
        seen.add(key);
        return true;
      });
      setRecent(items.slice(0,3));
    }).catch(()=>setRecent([]));
    return ()=>{live=false;};
  },[projectId]);
  async function resume(item:Dataset){
    if(!item.projectId)return;
    setBusy("Opening workbook…");
    try{
      await openProjectDataset(item.projectId,item.id);
      router.push(item.parentId?"/cleaned":"/preview");
    }catch(e){setError(errorText(e));setBusy("");}
  }

  const [step, setStep] = useState<"drop" | "select">("drop");
  const [items, setItems] = useState<UploadTable[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [doneMap, setDoneMap] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragged, setDragged] = useState(false);
  const [loadingDraft, setLoadingDraft] = useState(true);
  const [hasDraft, setHasDraft] = useState(false);

  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const reviewIdBase = useId();
  const temporary = useRef(new Set<string>());
  const inspectorAbort = useRef<AbortController | null>(null);
  const draft = useRef<BeginnerUploadDraft>({ files: [], headers: {}, excluded: [], included: [], goal: "complete", stage: "upload" });

  useEffect(() => {
    mounted.current = true;
    router.prefetch("/preview");
    // Overlap the local worker and Wasm startup with the file picker.
    void database().catch(() => {});
    const tables = temporary.current;
    return () => {
      mounted.current = false;
      inspectorAbort.current?.abort();
      for (const id of tables) void discard(id).catch(() => {});
      tables.clear();
    };
  }, [router]);

  async function persist(next: BeginnerUploadDraft) {
    draft.current = next;
    try {
      await writeBeginnerUpload(projectId, next.files.length ? next : undefined);
    } catch {
      // Non-fatal storage limit notice
    }
  }

  function cancelInspection() {
    inspectorAbort.current?.abort();
    inspectorAbort.current = null;
    setBusy("");
    setError("Workbook inspection cancelled.");
  }

  async function commitSelectedTables(allItems: UploadTable[], keysToSave: string[]) {
    const tables = allItems.filter(item => item.data && keysToSave.includes(item.key));
    if (!tables.length) return;
    setBusy("Opening Original Workbook…");
    const prepared = tables.map(item => ({
      dataset: {
        ...item.data!,
        retailDemo: false,
        beginnerGoal: "complete" as const,
        beginnerImportKey: item.key,
      } satisfies Dataset,
      file: item.file,
    }));

    const title = tables[0].file.name;
    await saveUpload(title, prepared);
    for (const item of prepared) temporary.current.delete(item.dataset.id);
    draft.current = { files: [], headers: {}, excluded: [], included: [], goal: "complete", stage: "upload" };
    if (!mounted.current) return;
    router.push("/preview");
  }

  async function runInspection(files: File[], resume = false) {
    if ((!files.length && !resume) || busy) return;
    setError("");
    inspectorAbort.current?.abort();
    const controller = new AbortController();
    inspectorAbort.current = controller;
    setBusy("Inspecting Excel workbook locally…");
    const createdIds: string[] = [];

    try {
      if (!resume) {
        for (const id of temporary.current) void discard(id).catch(() => {});
        temporary.current.clear();
        draft.current = { files: [], headers: {}, excluded: [], included: [], goal: "complete", stage: "upload" };
      }

      const entries = resume ? draft.current.files : files.map(file => ({ id: crypto.randomUUID(), file }));
      const next: UploadTable[] = [];
      const restoredIds: Record<string, string> = resume ? { ...(draft.current.savedIds ?? {}) } : {};

      for (const entry of entries) {
        controller.signal.throwIfAborted();
        const parsed = await inspectUploads([entry.file], {
          excelOnly: true,
          signal: controller.signal,
          onProgress: msg => { if (mounted.current) setBusy(msg); },
        });
        for (const [index, source] of parsed.entries()) {
          controller.signal.throwIfAborted();
          const key = `${entry.id}:${index}`;
          const saved = resume
            ? datasets.find(data => data.beginnerImportKey === key || data.id === restoredIds[key])
            : undefined;
          if (saved) {
            if (source.data) void discard(source.data.id).catch(() => {});
            next.push({ ...source, key, data: saved });
            restoredIds[key] = saved.id;
            continue;
          }
          const header = resume ? draft.current.headers[key] : undefined;
          const item = { ...source, key };
          if (header !== undefined && header !== source.headerRow) {
            const revised = await inspectUploadTable({ ...item, headerNote: "Header set by you." }, header);
            if (source.data) void discard(source.data.id).catch(() => {});
            if (revised.data) createdIds.push(revised.data.id);
            next.push(revised);
          } else {
            if (item.data) createdIds.push(item.data.id);
            next.push(item);
          }
        }
      }

      if (controller.signal.aborted) {
        for (const id of createdIds) void discard(id).catch(() => {});
        return;
      }

      for (const id of createdIds) {
        if (!mounted.current) void discard(id).catch(() => {});
        else temporary.current.add(id);
      }
      if (!mounted.current) return;

      const failedOnly = next.filter(i => i.error && !i.data);
      const validTables = next.filter(i => Boolean(i.data));
      if (!resume && validTables.length === 0 && failedOnly.length > 0) {
        setError(failedOnly.map(f => f.error).join(" "));
        return;
      }

      if (!resume) {
        await persist({ files: entries, headers: {}, excluded: [], included: [], goal: "complete", stage: "understand" });
      }

      setHasDraft(false);
      setItems(next);
      setDoneMap(restoredIds);
      const includedSet = new Set(resume ? (draft.current.included ?? []) : []);
      const autoKeys = next.flatMap(item => {
        if (!item.data) return [];
        if (resume && draft.current.excluded.includes(item.key)) return [];
        // Retain side lookups only when a main table actually references their key.
        const lookup = item.tableRole === "reference" && item.data.columns.some(c=>
          /\b(id|sku|code)$/i.test(c.name) && next.some(other=>other.defaultSelected && other.data?.columns.some(k=>k.name===c.name)));
        if (lookup || item.defaultSelected || includedSet.has(item.key)) return [item.key];
        return [];
      });

      const needsDisambiguation = next.some(i => i.ambiguous);
      if (!resume && !needsDisambiguation && autoKeys.length > 0) {
        await commitSelectedTables(next, autoKeys);
        return;
      }

      setSelected(autoKeys);
      setStep("select");
    } catch (failure) {
      for (const id of createdIds) void discard(id).catch(() => {});
      if (!mounted.current) return;
      if (failure instanceof Error && failure.name === "AbortError") {
        setError("Workbook inspection cancelled.");
      } else {
        setError(errorText(failure));
      }
    } finally {
      if (inspectorAbort.current === controller) inspectorAbort.current = null;
      if (mounted.current) setBusy("");
    }
  }

  useEffect(() => {
    let live = true;
    void readBeginnerUpload(projectId).then(previous => {
      if (!live) return;
      if (previous?.files.length) {
        draft.current = { included: [], ...previous };
        setHasDraft(true);
      }
    }).finally(() => { if (live) setLoadingDraft(false); });
    return () => { live = false; };
  }, [projectId]);

  async function updateHeader(item: UploadTable, row: number) {
    setBusy("Updating preview…");
    const revised = await inspectUploadTable({ ...item, headerNote: "Header set by you." }, row);
    if (revised.data) {
      if (!mounted.current) { await discard(revised.data.id).catch(() => {}); return; }
      temporary.current.add(revised.data.id);
    }
    if (mounted.current) {
      if (item.data) {
        temporary.current.delete(item.data.id);
        void discard(item.data.id).catch(() => {});
      }
      setItems(prev => prev.map(c => c.key === item.key ? revised : c));
      setSelected(prev => revised.data ? [...new Set([...prev, item.key])] : prev.filter(k => k !== item.key));
      await persist({
        ...draft.current,
        headers: { ...draft.current.headers, [item.key]: row },
        excluded: draft.current.excluded.filter(k => k !== item.key),
        included: [...new Set([...(draft.current.included ?? []), item.key])],
      });
      setBusy("");
    }
  }

  async function handleSample() {
    setBusy("Preparing example Excel workbook…");
    setError("");
    try {
      const { launchGuidedSampleProject } = await import("@/lib/storage/sample-project");
      await launchGuidedSampleProject();
      await refreshAll();
      router.push("/preview");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy("");
    }
  }

  async function handleOpenOriginalWorkbook() {
    if (!selected.length || busy) return;
    setError("");
    try {
      await commitSelectedTables(items, selected);
    } catch (failure) {
      if (mounted.current) setError(errorText(failure));
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  async function resetAll() {
    setBusy("Discarding draft…");
    try {
      await writeBeginnerUpload(projectId, undefined);
    } catch {
      setError("Could not discard the saved draft. Try again.");
      return;
    } finally {
      setBusy("");
    }
    inspectorAbort.current?.abort();
    for (const id of temporary.current) void discard(id).catch(() => {});
    temporary.current.clear();
    setItems([]);
    setSelected([]);
    setDoneMap({});
    setHasDraft(false);
    setError("");
    setStep("drop");
    draft.current = { files: [], headers: {}, excluded: [], included: [], goal: "complete", stage: "upload" };
  }

  const fileGroups = useMemo(() => {
    const groups: { fileName: string; items: UploadTable[] }[] = [];
    for (const item of items) {
      const fileName = item.file.name;
      const existing = groups.find(g => g.fileName === fileName);
      if (existing) existing.items.push(item);
      else groups.push({ fileName, items: [item] });
    }
    return groups;
  }, [items]);

  const anyAmbiguous = items.some(i => i.ambiguous);
  const selectedTables = items.filter(i => i.data && selected.includes(i.key));
  const totalSelectedRecords = selectedTables.reduce((s, t) => s + (t.data?.rowCount ?? 0), 0);

  if (step === "drop") {
    return (
      <div className="entry-page">
        <header className="entry-heading">
          <h1>Upload your Excel workbook</h1>
          <p>Preview the sheets before making any changes.</p>
        </header>
        {hasDraft && !busy && (
          <section className="bn-panel bn-line">
            <div>
              <h2>Unfinished upload ready</h2>
              <p className="bn-soft">Resume inspecting your previously selected workbook or upload a new file.</p>
            </div>
            <div className="bn-actions">
              <button className="ws-primary" disabled={Boolean(busy)} onClick={() => void runInspection([], true)}>Resume saved work</button>
              <button className="ws-tool" disabled={Boolean(busy)} onClick={resetAll}>Discard draft</button>
            </div>
          </section>
        )}

        {!hasDraft && !busy && (
          <section
            className="bn-upload"
            data-dragged={dragged}
            aria-label="Excel workbook upload"
            onDragOver={event => { event.preventDefault(); if (!busy) setDragged(true); }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragged(false); }}
            onDrop={event => { event.preventDefault(); setDragged(false); void runInspection(Array.from(event.dataTransfer.files)); }}
          >
            <div className="bn-upload-icon"><Glyph name="spreadsheet" /></div>
            <h2>{dragged ? "Release to open your workbook" : "Drop an Excel workbook here"}</h2>
            <p className="bn-soft">Excel (.xlsx) only · File size depends on available memory and browser storage.</p>
            <input
              ref={input}
              className="sr-only"
              tabIndex={-1}
              aria-label="Choose Excel workbook"
              type="file"
              accept={excelAccept}
              onChange={event => { void runInspection(Array.from(event.target.files ?? [])); event.target.value = ""; }}
            />
            <div className="bn-actions">
              <button className="ws-primary" disabled={Boolean(busy) || loadingDraft} onClick={() => input.current?.click()}>Choose Excel file</button>
              <button className="entry-link" aria-label="Try an example workbook" disabled={Boolean(busy)} onClick={() => void handleSample()}>Try an example workbook</button>
            </div>
          </section>
        )}

        {busy && (
          <div className="bn-upload upload-progress">
            <div role="status">
              <h2>{busy}</h2>
              <progress aria-label="Processing workbook" />
            </div>
            <button type="button" className="ws-tool" onClick={cancelInspection}>Cancel</button>
          </div>
        )}
        {error && <p role="alert" className="bn-message">{error}</p>}
        <p className="entry-meta">Your workbook is processed and saved in this browser. <Link href="/sources">All data sources</Link></p>
        {recent.length>0 && !busy && !error && <section className="entry-recent">
          <h2>Recent workbooks</h2>
          {recent.map(item=><div key={item.id}>
            <span>{item.retailDemo?"Sample · ":""}{item.workbookName ?? shortDatasetLabel(item)}</span>
            <button className="ws-tool" onClick={()=>void resume(item)}>Continue</button>
          </div>)}
        </section>}
      </div>
    );
  }

  return (
    <div className="bn-page">
      <PageHeader
        title="Confirm detected tables"
        description={selectedTables.length
          ? `${selectedTables.length} ${selectedTables.length === 1 ? "table" : "tables"} selected · ${totalSelectedRecords.toLocaleString()} total rows.`
          : "Select at least one table to open the workbook."}
      >
        <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={resetAll}>Choose another workbook</button>
      </PageHeader>

      {busy && (
        <div className="bn-panel bn-line">
          <LoadingState>{busy}</LoadingState>
          <button type="button" className="ws-tool" onClick={cancelInspection}>Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="bn-message">{error}</p>}

      {fileGroups.map((group, groupIdx) => {
        const headingId = `${reviewIdBase}-group-${groupIdx}`;
        const primary = group.items.filter(i => i.defaultSelected || i.tableRole === "primary" || i.tableRole === "secondary" || !i.tableRole || !i.data);
        const excludedRegions = group.items.filter(i => i.data && i.tableRole && ["exercise", "note", "summary", "reference"].includes(i.tableRole) && !i.defaultSelected);
        return (
          <section key={group.fileName} className="bn-panel bn-stack" aria-labelledby={headingId}>
            <div className="bn-line">
              <div>
                <h2 id={headingId}>{group.fileName}</h2>
                <p className="bn-soft">
                  {anyAmbiguous
                    ? "Multiple blocks were detected on a worksheet. Confirm which tables belong in your analysis."
                    : "Data tables are selected automatically. Notes, summary footers, and helper blocks stay separate."}
                </p>
              </div>
            </div>
            <div className="bn-worksheets">
              {primary.map(item => (
                <SheetPreviewCard
                  key={`${item.key}:${item.headerRow ?? ""}`}
                  item={item}
                  checked={selected.includes(item.key)}
                  disabled={Boolean(busy) || Boolean(doneMap[item.key])}
                  toggle={() => {
                    const next = selected.includes(item.key) ? selected.filter(k => k !== item.key) : [...selected, item.key];
                    setSelected(next);
                    void persist({ ...draft.current, excluded: items.filter(c => !next.includes(c.key)).map(c => c.key), included: next });
                  }}
                  update={row => void updateHeader(item, row)}
                />
              ))}
            </div>
            {excludedRegions.length > 0 && (
              <details open={excludedRegions.some(s => s.ambiguous)}>
                <summary>Other worksheet blocks ({excludedRegions.length} kept separate)</summary>
                <div className="bn-worksheets">
                  {excludedRegions.map(item => (
                    <SheetPreviewCard
                      key={`${item.key}:${item.headerRow ?? ""}`}
                      item={item}
                      checked={selected.includes(item.key)}
                      disabled={Boolean(busy) || Boolean(doneMap[item.key])}
                      toggle={() => {
                        const next = selected.includes(item.key) ? selected.filter(k => k !== item.key) : [...selected, item.key];
                        setSelected(next);
                        void persist({ ...draft.current, excluded: items.filter(c => !next.includes(c.key)).map(c => c.key), included: next });
                      }}
                      update={row => void updateHeader(item, row)}
                    />
                  ))}
                </div>
              </details>
            )}
          </section>
        );
      })}

      {selected.length > 0 && (
        <div className="bn-actions">
          <button className="ws-primary" disabled={Boolean(busy)} onClick={() => void handleOpenOriginalWorkbook()}>
            Open Original Workbook
          </button>
        </div>
      )}
    </div>
  );
}
