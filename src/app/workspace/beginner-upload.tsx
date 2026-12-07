"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { beginnerAccept, inspectUploads, inspectUploadTable, type UploadTable } from "@/lib/data/beginner-import";
import { type BeginnerGoal } from "@/lib/data/beginner-semantics";
import { review } from "@/lib/data/cleaning";
import { discard, ensureTable } from "@/lib/data/engine";
import { emptyModel, validateModel } from "@/lib/data/modeling";
import { newTransform, runPipeline } from "@/lib/data/pipeline";
import { inspectIssueRows } from "@/lib/data/profiling";
import {
  readBeginnerUpload,
  readDataset,
  writeBeginnerUpload,
  type BeginnerUploadDraft,
  type Dataset,
} from "@/lib/data/catalog";
import type { ModelRelationship } from "@/lib/data/types";
import {
  proposeWorkbookImprovements,
  type DatasetCleanAction,
  type WorkbookImprovements,
} from "@/lib/data/workbook-analytics";
import { beginnerUrl, type BeginnerPage } from "./beginner-pages";
import { BeginnerHeader, errorText, shortDatasetLabel } from "./beginner-ui";
import { ResultTable } from "./chart";
import { useDatasets } from "./datasets";
import { Glyph } from "./glyph";
import { LoadingState } from "./workspace-state";

const GOAL_OPTIONS: { id: BeginnerGoal; title: string; note?: string }[] = [
  { id: "complete", title: "Complete analysis", note: "Recommended" },
  { id: "clean", title: "Clean my data" },
  { id: "understand", title: "Analyze my data" },
  { id: "dashboard", title: "Create a dashboard" },
  { id: "report", title: "Create a report" },
];

function roleBadge(item: UploadTable) {
  if (!item.data) return "Empty";
  if (item.tableRole === "exercise") return "Exercise / check";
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
    item.data ? `${item.data.rowCount.toLocaleString()} records · ${item.data.columns.length} columns` : item.error,
    item.range ? `Range ${item.range}` : "",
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
      {(item.preview || (item.sheet && item.sheet.data.some(row => row.length))) && (
        <details open={Boolean(item.ambiguous && item.data)}>
          <summary>Preview data and headers</summary>
          {item.preview && <div className="bn-preview"><ResultTable result={item.preview} nullLabel="—" /></div>}
          {item.sheet && (
            <form className="bn-inline-form" onSubmit={event => {
              event.preventDefault();
              update(Number(new FormData(event.currentTarget).get("header")));
            }}>
              <label>Header row <input type="number" name="header" defaultValue={item.headerRow ?? 0} min={0} max={item.sheet.data.length} required /></label>
              <button type="submit" className="ws-tool" disabled={disabled}>Update preview</button>
              <span className="bn-soft">Use 0 if the sheet has no column headers.</span>
            </form>
          )}
        </details>
      )}
    </article>
  );
}

function CleanProposalCard({ item, checked, toggle, disabled }: {
  item: DatasetCleanAction; checked: boolean; toggle: () => void; disabled: boolean;
}) {
  const [samples, setSamples] = useState<{ beforeAfter?: string[][]; rows?: Awaited<ReturnType<typeof inspectIssueRows>> }>();
  const [loading, setLoading] = useState(false);

  async function loadPreview() {
    if (samples || loading) return;
    setLoading(true);
    try {
      const [rev, rawRows] = await Promise.all([
        review(item.dataset, item.steps[0]).catch(() => undefined),
        item.previewSqlHint ? inspectIssueRows(item.dataset, item.previewSqlHint, 4).catch(() => undefined) : Promise.resolve(undefined),
      ]);
      setSamples({ beforeAfter: rev?.rows.slice(0, 4), rows: rawRows });
    } finally {
      setLoading(false);
    }
  }

  return (
    <article className="bn-item">
      <div className="bn-line">
        <label className="bn-check">
          <input type="checkbox" checked={checked} disabled={disabled} onChange={toggle} />
          <span><strong>{item.title}</strong></span>
        </label>
        <span className="ws-badge">{item.affectedCount.toLocaleString()} affected</span>
      </div>
      <p className="bn-soft">{item.explanation} {item.consequence}</p>
      <details onToggle={e => { if ((e.currentTarget as HTMLDetailsElement).open) void loadPreview(); }}>
        <summary>Before & after preview</summary>
        {loading && <p className="bn-soft">Loading preview…</p>}
        {samples?.beforeAfter && samples.beforeAfter.length > 0 && (
          <div className="bn-preview">
            <ResultTable nullLabel="—" result={{ columns: ["Before", "After"], rows: samples.beforeAfter }} />
          </div>
        )}
        {!samples?.beforeAfter?.length && samples?.rows && (
          <div className="bn-preview"><ResultTable nullLabel="—" result={samples.rows} /></div>
        )}
      </details>
    </article>
  );
}

function targetRoute(goal: BeginnerGoal): BeginnerPage {
  switch (goal) {
    case "clean": return "data";
    case "dashboard": return "dashboards";
    case "report": return "reports";
    default: return "insights";
  }
}

function makeCleanedDataset(
  src: Dataset,
  outputDataset: Dataset,
  goal: BeginnerGoal,
  label: string,
  affected: number,
  transforms: ReturnType<typeof newTransform>[],
): Dataset {
  const now = Date.now();
  return {
    ...outputDataset,
    name: `${src.name} · Cleaned`,
    parentId: src.id,
    rootOriginalId: src.rootOriginalId ?? src.id,
    workbookName: src.workbookName,
    workbookSheetIndex: src.workbookSheetIndex,
    workbookRange: src.workbookRange,
    workbookTableName: src.workbookTableName ?? src.sheet ?? shortDatasetLabel(src),
    workbookTableRole: src.workbookTableRole,
    dependsOn: [src.id],
    qualityRules: src.qualityRules,
    beginnerGoal: goal,
    beginnerDomain: src.beginnerDomain,
    step: { label, affected, at: now },
    transformStep: { id: crypto.randomUUID(), kind: "cleaning", datasetId: src.id, label, createdAt: now, params: { steps: transforms } },
  };
}

export function BeginnerUpload() {
  const router = useRouter();
  const { save, select, project, datasets, updateProject, refreshAll } = useDatasets();
  const projectId = project!.id;

  const [stage, setStage] = useState<"upload" | "understand" | "review">("upload");
  const [items, setItems] = useState<UploadTable[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [doneMap, setDoneMap] = useState<Record<string, string>>({});
  const [goal, setGoal] = useState<BeginnerGoal>("complete");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragged, setDragged] = useState(false);
  const [loadingDraft, setLoadingDraft] = useState(true);
  const [hasDraft, setHasDraft] = useState(false);

  const [proposals, setProposals] = useState<WorkbookImprovements>();
  const [approvedFixes, setApprovedFixes] = useState<string[]>([]);
  const [approvedLinks, setApprovedLinks] = useState<string[]>([]);
  const [savedTables, setSavedTables] = useState<Dataset[]>([]);

  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const temporary = useRef(new Set<string>());
  const draft = useRef<BeginnerUploadDraft>({ files: [], headers: {}, excluded: [], included: [], goal: "complete", stage: "upload" });

  useEffect(() => {
    mounted.current = true;
    const tables = temporary.current;
    return () => {
      mounted.current = false;
      for (const id of tables) void discard(id).catch(() => {});
      tables.clear();
    };
  }, []);

  async function persist(next: BeginnerUploadDraft) {
    draft.current = next;
    try {
      await writeBeginnerUpload(projectId, next.files.length ? next : undefined);
    } catch {
      // Non-fatal in-tab storage limit notice
    }
  }

  async function runInspection(files: File[], resume = false) {
    if ((!files.length && !resume) || busy) return;
    setError("");
    setBusy("Reading your workbook locally…");
    try {
      const entries = resume ? draft.current.files : files.map(file => ({ id: crypto.randomUUID(), file }));
      if (!resume) await persist({ ...draft.current, files: [...draft.current.files, ...entries], stage: "understand" });
      const next: UploadTable[] = [];
      const restoredIds: Record<string, string> = { ...(draft.current.savedIds ?? {}) };

      for (const entry of entries) {
        const parsed = await inspectUploads([entry.file]);
        for (const [index, source] of parsed.entries()) {
          const key = `${entry.id}:${index}`;
          const saved = datasets.find(data => data.beginnerImportKey === key || data.id === restoredIds[key]);
          if (saved) {
            if (source.data) void discard(source.data.id).catch(() => {});
            next.push({ ...source, key, data: saved });
            restoredIds[key] = saved.id;
            continue;
          }
          const header = draft.current.headers[key];
          const item = { ...source, key };
          if (header !== undefined && header !== source.headerRow) {
            const revised = await inspectUploadTable({ ...item, headerNote: "Header set by you." }, header);
            if (source.data) void discard(source.data.id).catch(() => {});
            next.push(revised);
          } else {
            next.push(item);
          }
        }
      }

      for (const item of next) {
        if (item.data && !restoredIds[item.key]) {
          if (!mounted.current) void discard(item.data.id).catch(() => {});
          else temporary.current.add(item.data.id);
        }
      }
      if (!mounted.current) return;

      setHasDraft(false);
      setItems(old => (resume ? next : [...old, ...next]));
      setDoneMap(restoredIds);
      const includedSet = new Set(draft.current.included ?? []);
      const autoKeys = next.flatMap(item => {
        if (!item.data) return [];
        if (draft.current.excluded.includes(item.key)) return [];
        if (item.defaultSelected || includedSet.has(item.key)) return [item.key];
        return [];
      });
      setSelected(old => (resume ? autoKeys : [...old, ...autoKeys]));
      setStage("understand");
    } catch (failure) {
      if (mounted.current) setError(errorText(failure));
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  useEffect(() => {
    let live = true;
    void readBeginnerUpload(projectId).then(previous => {
      if (!live) return;
      if (previous?.files.length) {
        draft.current = { included: [], ...previous };
        setGoal(previous.goal);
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
    setBusy("Loading sample workbook…");
    setError("");
    try {
      const { launchGuidedSampleProject } = await import("@/lib/data/sample-project");
      await launchGuidedSampleProject();
      await refreshAll();
      router.push(beginnerUrl("insights"));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy("");
    }
  }

  async function handleContinueFromUnderstand() {
    const tables = items.filter(item => item.data && selected.includes(item.key));
    if (!tables.length || busy) return;
    setError("");
    setBusy("Checking data quality and table relationships…");
    try {
      const committed: Dataset[] = [];
      const nextDone = { ...doneMap };

      for (const item of tables) {
        const existingId = nextDone[item.key];
        const existing = existingId ? datasets.find(d => d.id === existingId) : datasets.find(d => d.beginnerImportKey === item.key);
        if (existing) {
          committed.push(existing);
          nextDone[item.key] = existing.id;
          continue;
        }
        const dataset: Dataset = { ...item.data!, beginnerGoal: goal, beginnerImportKey: item.key };
        try { await save(dataset, item.file); }
        catch (failure) { if (!await readDataset(dataset.id)) throw failure; }
        temporary.current.delete(dataset.id);
        committed.push(dataset);
        nextDone[item.key] = dataset.id;
      }

      if (!mounted.current) return;
      setDoneMap(nextDone);
      setSavedTables(committed);
      await select(committed[0].id);

      const imp = await proposeWorkbookImprovements(committed, project?.model?.relationships ?? []);
      if (!mounted.current) return;

      if (!imp.needsReview) {
        await persist({ files: [], headers: {}, excluded: [], included: [], goal, stage: "upload" });
        router.push(beginnerUrl(targetRoute(goal)));
        return;
      }

      setProposals(imp);
      setApprovedFixes(imp.cleanActions.filter(a => !a.requiresDecision).map(a => a.id));
      setApprovedLinks(imp.connections.filter(c => c.safe && !c.alreadySaved).map(c => c.id));
      await persist({ ...draft.current, savedIds: nextDone, goal, stage: "review" });
      setStage("review");
    } catch (failure) {
      if (mounted.current) setError(errorText(failure));
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  async function handleApplyAndFinish(applySelected: boolean) {
    if (busy || !savedTables.length) return;
    setError("");
    setBusy(applySelected ? "Applying approved improvements and building your results…" : "Opening results…");
    try {
      const idRemap = new Map<string, string>();
      const datasetById = new Map(savedTables.map(t => [t.id, t]));
      const nextDatasets = [...datasets, ...savedTables.filter(s => !datasets.some(d => d.id === s.id))];

      if (applySelected && proposals) {
        // Group approved cleaning actions by source dataset ID
        const fixesByTable = new Map<string, DatasetCleanAction[]>();
        for (const action of proposals.cleanActions) {
          if (!approvedFixes.includes(action.id)) continue;
          const list = fixesByTable.get(action.dataset.id) ?? [];
          list.push(action);
          fixesByTable.set(action.dataset.id, list);
        }

        for (const [dsId, actions] of fixesByTable.entries()) {
          const src = datasetById.get(dsId);
          if (!src) continue;
          const orderedSteps = actions
            .flatMap(a => a.steps)
            .sort((a, b) => Number(b.op === "Remove duplicates") - Number(a.op === "Remove duplicates"));
          const transforms = orderedSteps.map(cleaning => ({ ...newTransform(src), action: "Clean" as const, cleaning }));
          await ensureTable(src);
          const result = await runPipeline(src, nextDatasets, transforms, true);
          if (!result.output) continue;
          const label = actions.length === 1 ? actions[0].title : `${actions.length} approved improvements`;
          const affected = result.changes.reduce((s, n) => s + n, 0);
          const cleanedDataset = makeCleanedDataset(src, result.output.dataset, goal, label, affected, transforms);
          await save(cleanedDataset, result.output.file);
          nextDatasets.push(cleanedDataset);
          idRemap.set(src.id, cleanedDataset.id);
        }

        // Save approved relationships pointing to latest active table ID (cleaned if created, otherwise original)
        const linksToAdd = proposals.connections.filter(c => c.safe && !c.alreadySaved && approvedLinks.includes(c.id));
        if (linksToAdd.length) {
          await updateProject(current => {
            const base = current.model ?? emptyModel;
            const added: ModelRelationship[] = linksToAdd.map(link => ({
              id: crypto.randomUUID(),
              fromDatasetId: idRemap.get(link.left.id) ?? link.left.id,
              fromColumns: [link.leftColumn],
              toDatasetId: idRemap.get(link.right.id) ?? link.right.id,
              toColumns: [link.rightColumn],
              cardinality: link.cardinality,
              direction: "single",
              active: true,
            }));
            const nextModel = { ...base, relationships: [...base.relationships, ...added] };
            const errs = validateModel(nextModel, nextDatasets);
            if (errs.length) throw new Error(errs.join(" "));
            return { model: nextModel };
          });
        }
      }

      const primaryId = idRemap.get(savedTables[0].id) ?? savedTables[0].id;
      await select(primaryId);
      await persist({ files: [], headers: {}, excluded: [], included: [], goal, stage: "upload" });
      await refreshAll();
      router.push(beginnerUrl(targetRoute(goal)));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy("");
    }
  }

  function resetAll() {
    for (const id of temporary.current) void discard(id).catch(() => {});
    temporary.current.clear();
    setItems([]);
    setSelected([]);
    setDoneMap({});
    setSavedTables([]);
    setProposals(undefined);
    setHasDraft(false);
    setError("");
    setStage("upload");
    void persist({ files: [], headers: {}, excluded: [], included: [], goal, stage: "upload" });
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

  if (stage === "upload") {
    return (
      <div className="bn-page">
        <BeginnerHeader
          title="What would you like to analyze?"
          stage="upload"
          description="Upload an Excel workbook or CSV file. Everything is read safely on your device."
        />
        {hasDraft && (
          <section className="bn-panel bn-line">
            <div>
              <h2>Unfinished analysis saved</h2>
              <p className="bn-soft">Continue inspecting your previously uploaded file or start fresh.</p>
            </div>
            <div className="bn-actions">
              <button className="ws-primary" disabled={Boolean(busy)} onClick={() => void runInspection([], true)}>Resume analysis</button>
              <button className="ws-tool" disabled={Boolean(busy)} onClick={resetAll}>Start fresh</button>
            </div>
          </section>
        )}
        {!hasDraft && (
          <section
            className="bn-upload"
            data-dragged={dragged}
            aria-label="File upload"
            onDragOver={event => { event.preventDefault(); if (!busy) setDragged(true); }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragged(false); }}
            onDrop={event => { event.preventDefault(); setDragged(false); void runInspection(Array.from(event.dataTransfer.files)); }}
          >
            <div className="bn-upload-icon"><Glyph name="import-data" /></div>
            <h2>Drop your file here</h2>
            <p className="bn-soft">All processing happens privately inside your browser.</p>
            <input
              ref={input}
              className="sr-only"
              tabIndex={-1}
              aria-label="Data files"
              type="file"
              multiple
              accept={beginnerAccept}
              onChange={event => { void runInspection(Array.from(event.target.files ?? [])); event.target.value = ""; }}
            />
            <div className="bn-actions">
              <button className="ws-primary" disabled={Boolean(busy) || loadingDraft} onClick={() => input.current?.click()}>Choose file</button>
              <button className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleSample()}>Try sample data</button>
            </div>
          </section>
        )}
        {busy && <LoadingState>{busy}</LoadingState>}
        {error && <p role="alert" className="bn-message">{error}</p>}
      </div>
    );
  }

  if (stage === "understand") {
    return (
      <div className="bn-page">
        <BeginnerHeader
          title="Your workbook is ready."
          stage="understand"
          description={selectedTables.length
            ? `${selectedTables.length} primary ${selectedTables.length === 1 ? "table" : "tables"} ready · ${totalSelectedRecords.toLocaleString()} total records.`
            : "Choose at least one table to continue."}
        >
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={resetAll}>Back</button>
        </BeginnerHeader>

        {busy && <LoadingState>{busy}</LoadingState>}
        {error && <p role="alert" className="bn-message">{error}</p>}

        {fileGroups.map(group => {
          const primary = group.items.filter(i => i.defaultSelected || i.tableRole === "primary" || i.tableRole === "secondary" || !i.tableRole || !i.data);
          const excludedRegions = group.items.filter(i => i.data && i.tableRole && ["exercise", "note", "summary", "reference"].includes(i.tableRole) && !i.defaultSelected);
          return (
            <section key={group.fileName} className="bn-panel bn-stack" aria-labelledby="bn-upload-review">
              <div className="bn-line">
                <div>
                  <h2 id="bn-upload-review">{group.fileName}</h2>
                  <p className="bn-soft">
                    {anyAmbiguous
                      ? "Multiple possible table blocks were found. Confirm which tables belong in your analysis."
                      : "Reliable tables are selected automatically. Supporting notes and lookup blocks stay separate."}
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
                  <summary>Other regions on worksheets ({excludedRegions.length} kept separate)</summary>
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
          <section className="bn-panel bn-stack" aria-labelledby="bn-upload-goal">
            <h2 id="bn-upload-goal">What would you like to do?</h2>
            <fieldset className="bn-goals" aria-labelledby="bn-upload-goal" disabled={Boolean(busy)}>
              {GOAL_OPTIONS.map(opt => (
                <label className="bn-choice" key={opt.id}>
                  <input
                    type="radio"
                    name="goal"
                    value={opt.id}
                    checked={goal === opt.id}
                    onChange={() => {
                      setGoal(opt.id);
                      void persist({ ...draft.current, goal: opt.id });
                    }}
                  />
                  <span>{opt.title}</span>
                  {opt.note && <small>{opt.note}</small>}
                </label>
              ))}
            </fieldset>
            <div className="bn-actions">
              <button className="ws-primary" disabled={Boolean(busy)} onClick={() => void handleContinueFromUnderstand()}>
                Continue
              </button>
              <Link href="/workspace/import-data" className="bn-text-link">Advanced import options</Link>
            </div>
          </section>
        )}
      </div>
    );
  }

  // Screen 3 — Review Improvements
  const safeClean = proposals?.cleanActions.filter(a => !a.requiresDecision) ?? [];
  const decisionClean = proposals?.cleanActions.filter(a => a.requiresDecision) ?? [];
  const safeLinks = proposals?.connections.filter(c => c.safe && !c.alreadySaved) ?? [];
  const unsafeLinks = proposals?.connections.filter(c => !c.safe) ?? [];

  return (
    <div className="bn-page">
      <BeginnerHeader
        title="Review improvements"
        stage="review"
        description="Approve cleanup steps or sheet connections below. Nothing changes until you confirm."
      >
        <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => setStage("understand")}>Back</button>
      </BeginnerHeader>

      {busy && <LoadingState>{busy}</LoadingState>}
      {error && <p role="alert" className="bn-message">{error}</p>}

      {safeClean.length > 0 && (
        <section className="bn-panel bn-stack">
          <div>
            <h2>Recommended cleanups</h2>
            <p className="bn-soft">Each fix creates a cleaned copy while keeping your original tables intact.</p>
          </div>
          {safeClean.map(action => (
            <CleanProposalCard
              key={action.id}
              item={action}
              checked={approvedFixes.includes(action.id)}
              disabled={Boolean(busy)}
              toggle={() => setApprovedFixes(prev => prev.includes(action.id) ? prev.filter(x => x !== action.id) : [...prev, action.id])}
            />
          ))}
        </section>
      )}

      {decisionClean.length > 0 && (
        <section className="bn-panel bn-stack">
          <div>
            <h2>Left untouched by default (your choice)</h2>
            <p className="bn-soft">Missing entries and extreme values are preserved automatically unless you decide to change them.</p>
          </div>
          {decisionClean.map(action => (
            <CleanProposalCard
              key={action.id}
              item={action}
              checked={approvedFixes.includes(action.id)}
              disabled={Boolean(busy)}
              toggle={() => setApprovedFixes(prev => prev.includes(action.id) ? prev.filter(x => x !== action.id) : [...prev, action.id])}
            />
          ))}
        </section>
      )}

      {(safeLinks.length > 0 || unsafeLinks.length > 0 || (proposals?.independentNotes.length ?? 0) > 0) && (
        <section className="bn-panel bn-stack">
          <div>
            <h2>Validated workbook connections</h2>
            <p className="bn-soft">Checked automatically for matching keys and duplicate-row safety.</p>
          </div>
          {safeLinks.map(link => (
            <article key={link.id} className="bn-item">
              <div className="bn-line">
                <label className="bn-check">
                  <input
                    type="checkbox"
                    checked={approvedLinks.includes(link.id)}
                    disabled={Boolean(busy)}
                    onChange={() => setApprovedLinks(prev => prev.includes(link.id) ? prev.filter(x => x !== link.id) : [...prev, link.id])}
                  />
                  <span><strong>Connect {shortDatasetLabel(link.left)} ↔ {shortDatasetLabel(link.right)}</strong></span>
                </label>
                <span className="ws-badge">Validated</span>
              </div>
              <p className="bn-soft">{link.explanation}</p>
            </article>
          ))}
          {unsafeLinks.map(link => (
            <article key={link.id} className="bn-item">
              <div className="bn-line">
                <strong>{shortDatasetLabel(link.left)} ↔ {shortDatasetLabel(link.right)} (kept separate)</strong>
                <span className="ws-badge">Not auto-linked</span>
              </div>
              <p className="bn-soft">{link.explanation}</p>
            </article>
          ))}
          {proposals?.independentNotes.map(note => (
            <p key={note} className="bn-soft">{note}</p>
          ))}
        </section>
      )}

      <div className="bn-actions">
        <button className="ws-primary" disabled={Boolean(busy)} onClick={() => void handleApplyAndFinish(true)}>
          Review and apply selected improvements
        </button>
        <button className="ws-tool" disabled={Boolean(busy)} onClick={() => void handleApplyAndFinish(false)}>
          Continue without changes
        </button>
      </div>
    </div>
  );
}
