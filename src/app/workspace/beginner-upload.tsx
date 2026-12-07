"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { beginnerAccept, inspectUploads, inspectUploadTable, type UploadTable } from "@/lib/data/beginner-import";
import { beginnerGoals, type BeginnerGoal } from "@/lib/data/beginner-semantics";
import { discard } from "@/lib/data/engine";
import { readBeginnerUpload, readDataset, writeBeginnerUpload, type BeginnerUploadDraft } from "@/lib/data/catalog";
import { beginnerUrl, type BeginnerPage } from "./beginner-pages";
import { BeginnerHeader, errorText } from "./beginner-ui";
import { ResultTable } from "./chart";
import { useDatasets } from "./datasets";
import { Glyph } from "./glyph";
import { LoadingState } from "./workspace-state";

function roleLabel(item: UploadTable) {
  if (!item.data) return "Skipped";
  if (item.tableRole === "exercise") return "Helper / exercise";
  if (item.tableRole === "note") return "Notes";
  if (item.tableRole === "summary") return "Summary block";
  if (item.tableRole === "reference") return "Reference table";
  if (item.tableRole === "secondary") return "Additional table";
  return "Ready to import";
}

function Worksheet({ item, checked, toggle, update, disabled }: {
  item: UploadTable; checked: boolean; toggle: () => void; update: (row: number) => void; disabled: boolean;
}) {
  const id = useId();
  const shortTitle = item.tableName ?? item.title;
  const metaParts = [
    item.data ? `${item.data.rowCount.toLocaleString()} records · ${item.data.columns.length} columns` : item.error,
    item.range ? `Range ${item.range}` : "",
  ].filter(Boolean).join(" · ");

  return <article className="bn-worksheet">
    <div className="bn-line">
      <label className="bn-check" htmlFor={id}>
        <input id={id} type="checkbox" checked={checked} disabled={disabled || !item.data} onChange={toggle} />
        <span><strong>{shortTitle}</strong><small>{metaParts}</small></span>
      </label>
      <span className="ws-badge">{roleLabel(item)}</span>
    </div>
    {item.headerNote && item.headerNote !== item.error && (
      <p className="bn-soft">
        {item.headerNote}{item.headerRow ? ` Row ${item.headerRow}.` : ""}
        {item.regionReason && item.tableRole && item.tableRole !== "primary" ? ` ${item.regionReason}` : ""}
      </p>
    )}
    {item.summaryNote && <p className="bn-soft">{item.summaryNote}</p>}
    {Boolean(item.blanks || item.duplicateHeaders || item.blankColumns) && <p className="bn-soft">
      {[item.blanks ? `${item.blanks} blank separator rows skipped` : "", item.blankColumns ? `${item.blankColumns} blank columns skipped` : "",
        item.duplicateHeaders ? `${item.duplicateHeaders} duplicate column labels renamed` : ""].filter(Boolean).join(" · ")}
    </p>}
    {(item.preview || (item.sheet && item.sheet.data.some(row => row.length))) && <details open={Boolean(item.ambiguous && item.data)}>
      <summary>Preview and header settings</summary>
      {item.preview && <div className="bn-preview"><ResultTable result={item.preview} /></div>}
      {item.data && <p className="bn-soft">{item.data.columns.map(column => `${column.name} (${column.type})`).join(" · ")}</p>}
      {item.sheet && <form className="bn-inline-form" onSubmit={event => {
        event.preventDefault();
        update(Number(new FormData(event.currentTarget).get("header")));
      }}>
        <label>Header row <input type="number" name="header" defaultValue={item.headerRow ?? 0} min={0} max={item.sheet.data.length} required /></label>
        <button type="submit" className="ws-tool" disabled={disabled}>Update preview</button>
        <span className="bn-soft">Use 0 to keep every row.</span>
      </form>}
    </details>}
  </article>;
}

export function BeginnerUpload() {
  const router = useRouter();
  const { save, select, project, datasets } = useDatasets();
  const projectId = project!.id;
  const [items, setItems] = useState<UploadTable[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [done, setDone] = useState<string[]>([]);
  const [goal, setGoal] = useState<BeginnerGoal>("complete");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragged, setDragged] = useState(false);
  const [loadingDraft, setLoadingDraft] = useState(true);
  const [hasDraft, setHasDraft] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const temporary = useRef(new Set<string>());
  const draft = useRef<BeginnerUploadDraft>({ files: [], headers: {}, excluded: [], included: [], goal: "complete" });

  useEffect(() => {
    mounted.current = true;
    const tables = temporary.current;
    return () => {
      mounted.current = false;
      for (const id of tables) void discard(id).catch(() => {});
      tables.clear();
    };
  }, []);

  useEffect(() => {
    let live = true;
    void readBeginnerUpload(projectId).then(previous => {
      if (!live) return;
      if (previous?.files.length) {
        draft.current = { included: [], ...previous };
        setHasDraft(true);
        setGoal(previous.goal);
      }
    }, failure => { if (live) setError(errorText(failure)); }).finally(() => { if (live) setLoadingDraft(false); });
    return () => { live = false; };
  }, [projectId]);

  async function persist(next: BeginnerUploadDraft) {
    draft.current = next;
    try { await writeBeginnerUpload(projectId, next.files.length ? next : undefined); }
    catch (failure) {
      if (mounted.current) setError("This upload could not be saved for later. You can continue in this tab. " + errorText(failure));
    }
  }

  async function inspect(files: File[], resume = false) {
    if ((!files.length && !resume) || busy || loadingDraft) return;
    setError("");
    setBusy("Reading your files on this device…");
    try {
      const entries = resume ? draft.current.files : files.map(file => ({ id: crypto.randomUUID(), file }));
      if (!resume) await persist({ ...draft.current, files: [...draft.current.files, ...entries] });
      const next: UploadTable[] = [];
      const restored: string[] = [];
      for (const entry of entries) {
        const parsed = await inspectUploads([entry.file]);
        for (const [index, source] of parsed.entries()) {
          const key = `${entry.id}:${index}`;
          const saved = datasets.find(data => data.beginnerImportKey === key);
          if (saved) {
            if (source.data) void discard(source.data.id).catch(() => {});
            next.push({ ...source, key, data: saved });
            restored.push(key);
            continue;
          }
          const header = draft.current.headers[key];
          const item = { ...source, key };
          if (header !== undefined && header !== source.headerRow) {
            const revised = await inspectUploadTable({ ...item, headerNote: "Header set by you." }, header);
            if (source.data) void discard(source.data.id).catch(() => {});
            next.push(revised);
          } else next.push(item);
        }
      }
      for (const item of next) if (item.data) {
        if (!restored.includes(item.key)) {
          if (!mounted.current) void discard(item.data.id).catch(() => {});
          else temporary.current.add(item.data.id);
        }
      }
      if (!mounted.current) return;
      setHasDraft(false);
      setItems(old => [...old, ...next]);
      setDone(old => [...old, ...restored]);
      const includedSet = new Set(draft.current.included ?? []);
      const autoKeys = next.flatMap(item => {
        if (!item.data) return [];
        if (draft.current.excluded.includes(item.key)) return [];
        if (item.defaultSelected || includedSet.has(item.key)) return [item.key];
        return [];
      });
      setSelected(old => [...old, ...autoKeys]);
    } catch (failure) { if (mounted.current) setError(errorText(failure)); }
    finally { if (mounted.current) setBusy(""); }
  }

  async function updateHeader(item: UploadTable, row: number) {
    setBusy("Checking the new header…");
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
      setItems(previous => previous.map(candidate => candidate.key === item.key ? revised : candidate));
      setSelected(previous => revised.data ? [...new Set([...previous, item.key])] : previous.filter(key => key !== item.key));
      await persist({
        ...draft.current,
        headers: { ...draft.current.headers, [item.key]: row },
        excluded: draft.current.excluded.filter(key => key !== item.key),
        included: [...new Set([...(draft.current.included ?? []), item.key])],
      });
      setBusy("");
    }
  }

  async function importSelected() {
    const tables = items.filter(item => item.data && selected.includes(item.key));
    if (!tables.length || busy) return;
    setError("");
    setBusy("Saving selected tables…");
    try {
      for (const item of tables) {
        if (done.includes(item.key)) continue;
        const dataset = { ...item.data!, beginnerGoal: goal, beginnerImportKey: item.key };
        try { await save(dataset, item.file); }
        catch (failure) { if (!await readDataset(dataset.id)) throw failure; }
        temporary.current.delete(dataset.id);
        if (!mounted.current) return;
        setDone(previous => [...previous, item.key]);
      }
      if (!mounted.current) return;
      await select(tables[0].data!.id);
      await persist({ files: [], headers: {}, excluded: [], included: [], goal });
      const targets: Record<BeginnerGoal, BeginnerPage> = { clean: "fix", complete: "insights", understand: "insights", dashboard: "dashboards", report: "reports" };
      if (mounted.current) router.push(beginnerUrl(targets[goal]));
    } catch (failure) {
      if (mounted.current) setError(errorText(failure) + " Tables already saved are available in My Data.");
    } finally { if (mounted.current) setBusy(""); }
  }

  function clear() {
    for (const id of temporary.current) void discard(id).catch(() => {});
    temporary.current.clear();
    setItems([]);
    setSelected([]);
    setDone([]);
    setHasDraft(false);
    setError("");
    void persist({ files: [], headers: {}, excluded: [], included: [], goal });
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

  return <div className="bn-page">
    <BeginnerHeader
      title="Upload Data"
      stage="upload"
      description="Open a spreadsheet or data file. Cleanlytics reads worksheets locally in your browser."
    />
    {hasDraft && <section className="bn-panel bn-line">
      <div><h2>Resume your upload</h2><p className="bn-soft">This project has an unfinished upload saved in this browser.</p></div>
      <div className="bn-actions">
        <button className="ws-primary" disabled={Boolean(busy)} onClick={() => void inspect([], true)}>Resume upload</button>
        <button className="ws-tool" disabled={Boolean(busy)} onClick={clear}>Discard upload</button>
      </div>
    </section>}
    {!hasDraft && <section className="bn-upload" data-dragged={dragged} data-staged={items.length > 0} aria-label="File upload"
      onDragOver={event => { event.preventDefault(); if (!busy) setDragged(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragged(false); }}
      onDrop={event => { event.preventDefault(); setDragged(false); void inspect(Array.from(event.dataTransfer.files)); }}>
      <div className="bn-upload-icon"><Glyph name="import-data" /></div>
      <h2>{items.length ? "Add another file" : "Drop your file here"}</h2>
      <p>Excel (.xlsx), CSV, or JSON — all processed offline in this browser</p>
      <input ref={input} className="sr-only" tabIndex={-1} aria-label="Data files" type="file" multiple accept={beginnerAccept}
        onChange={event => { void inspect(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
      <button className="ws-primary" disabled={Boolean(busy) || loadingDraft} onClick={() => input.current?.click()}>Choose files</button>
      <details className="bn-formats-disclosure">
        <summary>Other supported formats & options</summary>
        <p className="bn-soft">Also reads ODS, TSV, TXT, JSONL, Parquet, XML tables, PDF tables, and ZIP. <Link href="/workspace/import-data" className="bn-text-link">Advanced import options</Link></p>
      </details>
    </section>}
    {busy && <LoadingState>{busy}</LoadingState>}
    {error && <p role="alert" className="bn-message">{error}</p>}
    {items.length > 0 && <section className="bn-panel bn-stack" aria-labelledby="bn-upload-review">
      <div className="bn-line">
        <div>
          <h2 id="bn-upload-review">Review your tables</h2>
          <p className="bn-soft">
            {anyAmbiguous
              ? "Multiple table blocks or uncertain headers were found. Confirm which tables you want to analyze."
              : "Clean data tables are selected automatically. Empty sheets and helper blocks stay unchecked unless you need them."}
          </p>
        </div>
        <button className="ws-tool" disabled={Boolean(busy)} onClick={clear}>Clear preview</button>
      </div>
      {fileGroups.map(group => {
        const primary = group.items.filter(i => i.defaultSelected || i.tableRole === "primary" || i.tableRole === "secondary" || !i.tableRole || !i.data);
        const secondary = group.items.filter(i => i.data && i.tableRole && ["exercise", "note", "summary", "reference"].includes(i.tableRole) && !i.defaultSelected);
        return <div key={group.fileName} className="bn-wb-group">
          {group.items.length > 1 && (
            <div className="bn-wb-group-head">
              <strong>{group.fileName}</strong>
              <small>{group.items.filter(i => selected.includes(i.key)).length} selected of {group.items.length} detected regions</small>
            </div>
          )}
          <div className="bn-worksheets">
            {primary.map(item => <Worksheet key={`${item.key}:${item.headerRow ?? ""}`}
              item={item} checked={selected.includes(item.key)} disabled={Boolean(busy) || done.includes(item.key)}
              toggle={() => {
                const next = selected.includes(item.key) ? selected.filter(key => key !== item.key) : [...selected, item.key];
                setSelected(next);
                void persist({
                  ...draft.current,
                  excluded: items.filter(c => !next.includes(c.key)).map(c => c.key),
                  included: next,
                });
              }}
              update={row => void updateHeader(item, row)} />)}
          </div>
          {secondary.length > 0 && (
            <details open={secondary.some(s => s.ambiguous)}>
              <summary>Other blocks detected in {group.fileName} ({secondary.length} skipped by default)</summary>
              <div className="bn-worksheets">
                {secondary.map(item => <Worksheet key={`${item.key}:${item.headerRow ?? ""}`}
                  item={item} checked={selected.includes(item.key)} disabled={Boolean(busy) || done.includes(item.key)}
                  toggle={() => {
                    const next = selected.includes(item.key) ? selected.filter(key => key !== item.key) : [...selected, item.key];
                    setSelected(next);
                    void persist({
                      ...draft.current,
                      excluded: items.filter(c => !next.includes(c.key)).map(c => c.key),
                      included: next,
                    });
                  }}
                  update={row => void updateHeader(item, row)} />)}
              </div>
            </details>
          )}
        </div>;
      })}
    </section>}
    {selected.length > 0 && <section className="bn-panel bn-stack" aria-labelledby="bn-upload-goal">
      <h2 id="bn-upload-goal">What would you like to do with your data?</h2>
      <fieldset className="bn-goals" aria-labelledby="bn-upload-goal" disabled={Boolean(busy) || done.length > 0}>
        {(Object.entries(beginnerGoals) as [BeginnerGoal, string][]).map(([value, title]) => <label className="bn-choice" key={value}>
          <input type="radio" name="goal" value={value} checked={goal === value} onChange={() => {
            setGoal(value);
            void persist({ ...draft.current, goal: value });
          }} />
          <span>{title}</span>{value === "complete" && <small>Recommended</small>}
        </label>)}
      </fieldset>
      <div><button className="ws-primary" disabled={Boolean(busy)} onClick={() => void importSelected()}>
        {done.length ? "Continue import" : selected.length === 1 ? "Import table" : `Import ${selected.length} tables`}
      </button></div>
    </section>}
  </div>;
}
