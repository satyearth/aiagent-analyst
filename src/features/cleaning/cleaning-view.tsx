"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { checkQuality, type BeginnerQualityItem, type QualityFixChoice } from "@/lib/analytics/data-analysis";
import { type Dataset } from "@/lib/storage/catalog";
import { review, type Step } from "@/lib/cleaning/cleaning";
import { ensureTable } from "@/lib/database/engine";
import { emptyModel, validateModel } from "@/lib/analytics/modeling";
import { newTransform, runPipeline } from "@/lib/cleaning/pipeline";
import { inspectIssueRows } from "@/lib/cleaning/profiling";
import { activeProjectTables, proposeWorkbookImprovements, type ConnectionProposal } from "@/lib/analytics/workbook-analytics";
import { PageHeader, PendingState } from "@/components/ui/page-header";
import { shortDatasetLabel } from "@/components/ui/workbook-tabs";
import { errorText, useAsyncResource } from "@/hooks/use-async-resource";
import { useDatasets } from "@/providers/dataset-provider";
import { ResultTable } from "@/components/ui/chart";
import { useWorkspaceDialog } from "@/components/ui/dialogs";

function IssueItem({ data, item, selectedChoiceIds, onToggleChoice, disabled }: {
  data: Dataset;
  item: BeginnerQualityItem;
  selectedChoiceIds: string[];
  onToggleChoice: (choice: QualityFixChoice) => void;
  disabled: boolean;
}) {
  const [samples, setSamples] = useState<{
    rows?: Awaited<ReturnType<typeof inspectIssueRows>>;
    beforeAfter?: string[][];
  }>();
  const [waiting, setWaiting] = useState(false);
  const [failure, setFailure] = useState("");

  async function loadExamples() {
    if (samples || waiting) return;
    setWaiting(true);
    setFailure("");
    try {
      const chosenStep = item.choices.find(c => selectedChoiceIds.includes(c.id))?.step ?? item.choices[0]?.step;
      const [rawRows, rev] = await Promise.all([
        item.issue.kind !== "pii" ? inspectIssueRows(data, item.issue.whereSql, 5).catch(() => undefined) : Promise.resolve(undefined),
        chosenStep ? review(data, chosenStep).catch(() => undefined) : Promise.resolve(undefined),
      ]);
      setSamples({
        rows: rawRows,
        beforeAfter: rev?.rows.slice(0, 5),
      });
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setWaiting(false);
    }
  }

  return (
    <article className="bn-item">
      <div className="bn-line">
        <h3>{item.title}</h3>
        <span className="ws-badge">
          {item.issue.affectedCount.toLocaleString()} {item.issue.kind === "inconsistent_categories" ? "variants" : item.issue.kind === "fuzzy_duplicates" ? "candidates" : "affected"}
        </span>
      </div>
      <p className="bn-soft">{item.explanation}</p>
      {item.choices.length > 0 && (
        <div className="bn-stack" style={{ gap: "var(--space-2)" }}>
          {item.choices.map(choice => {
            const checked = selectedChoiceIds.includes(choice.id);
            return (
              <div key={choice.id} className="bn-choice-wrap">
                <label className="bn-check">
                  <input type="checkbox" checked={checked} disabled={disabled} onChange={() => onToggleChoice(choice)} />
                  <span>{choice.label}</span>
                </label>
                {choice.consequence && (
                  <p className="bn-soft" style={{ marginInlineStart: "1.5rem" }}>{choice.consequence}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {item.issue.kind !== "pii" && (
        <details onToggle={e => { if ((e.currentTarget as HTMLDetailsElement).open) void loadExamples(); }}>
          <summary>Before & after preview</summary>
          {waiting && <p className="bn-soft">Loading preview…</p>}
          {samples?.beforeAfter && samples.beforeAfter.length > 0 && (
            <div className="bn-preview">
              <ResultTable result={{ columns: ["Before", "After"], rows: samples.beforeAfter }} nullLabel="" />
            </div>
          )}
          {!samples?.beforeAfter?.length && samples?.rows && (
            <div className="bn-preview"><ResultTable result={samples.rows} nullLabel="" /></div>
          )}
          {failure && <p role="alert">{failure}</p>}
        </details>
      )}
    </article>
  );
}

export function CleaningView({ data }: { data: Dataset }) {
  const { datasets, project, save, select, updateProject, refreshAll } = useDatasets();
  const dialog = useWorkspaceDialog();
  const quality = useAsyncResource(data, checkQuality);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [seededForId, setSeededForId] = useState<string>("");
  const [headerEdits, setHeaderEdits] = useState<Record<string, string>>({});
  const [connections, setConnections] = useState<ConnectionProposal[]>([]);
  const [approvedLinks, setApprovedLinks] = useState<string[]>([]);
  const [redoTargetId, setRedoTargetId] = useState<string>();
  const [plan, setPlan] = useState<{
    choices: QualityFixChoice[];
    steps: Step[];
    checks: (Awaited<ReturnType<typeof review>> | undefined)[];
    batch: Awaited<ReturnType<typeof runPipeline>>;
  }>();
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState("");

  const siblings = useMemo(() => activeProjectTables(data, datasets), [data, datasets]);
  const childVersion = useMemo(() => {
    if (redoTargetId) {
      const target = datasets.find(d => d.id === redoTargetId);
      if (target) return target;
    }
    return datasets.find(d => d.parentId === data.id);
  }, [datasets, data.id, redoTargetId]);

  // Seed ONLY lossless safe formatting fixes once per dataset scan
  useEffect(() => {
    if (!quality.data || seededForId === data.id) return;
    const preselected: string[] = [];
    for (const item of quality.data.items) {
      if (item.category !== "safe" && item.category !== "format") continue;
      const safeChoice = item.choices.find(c => c.recommended && !c.requiresDecision);
      if (safeChoice) preselected.push(safeChoice.id);
    }
    queueMicrotask(() => {
      setSelectedIds(preselected);
      setSeededForId(data.id);
      setPlan(undefined);
      setSaved("");
    });
  }, [quality.data, data.id, seededForId]);

  // Check validated workbook connections separately (explicit confirmation — never preselected!)
  useEffect(() => {
    let live = true;
    if (siblings.length < 2) {
      queueMicrotask(() => { if (live) setConnections([]); });
      return;
    }
    void proposeWorkbookImprovements(siblings, project?.model?.relationships ?? [])
      .then(imp => {
        if (!live) return;
        setConnections(imp.connections.filter(c => c.safe && !c.alreadySaved));
      })
      .catch(() => {});
    return () => { live = false; };
  }, [siblings, project?.model?.relationships]);

  const recipe = (steps: Step[]) => steps.map(cleaning => ({ ...newTransform(data), action: "Clean" as const, cleaning }));

  function toggleChoice(item: BeginnerQualityItem, choice: QualityFixChoice) {
    setSaved("");
    setPlan(undefined);
    const siblingsChoices = item.choices.map(c => c.id);
    setSelectedIds(prev => {
      if (prev.includes(choice.id)) return prev.filter(id => id !== choice.id);
      return [...prev.filter(id => !siblingsChoices.includes(id)), choice.id];
    });
  }

  function buildChosenSteps(): { choices: QualityFixChoice[]; steps: Step[] } {
    const allChoices = (quality.data?.items ?? []).flatMap(item => item.choices.map(choice => ({ item, choice })));
    const chosen = allChoices
      .filter(({ choice }) => selectedIds.includes(choice.id))
      .sort((a, b) => Number(b.choice.step.op === "Remove duplicates") - Number(a.choice.step.op === "Remove duplicates"));

    const renameSteps: Step[] = Object.entries(headerEdits)
      .map(([column, value]) => ({ column, value: value.trim() }))
      .filter(({ column, value }) => value && value !== column)
      .map(({ column, value }) => ({ column, op: "Rename column", value, replacement: "" }));

    const choices = [
      ...chosen.map(c => c.choice),
      ...renameSteps.map(step => ({
        id: `rename:${step.column}`,
        label: `Rename "${step.column}" to "${step.value}"`,
        consequence: "Gives this column a clearer header label in Cleaned Data and Dashboard.",
        step,
      })),
    ];
    return { choices, steps: choices.map(c => c.step) };
  }

  async function reviewAndClean() {
    if (busy) return;
    setFailure("");
    setSaved("");

    const { choices, steps } = buildChosenSteps();
    const linksToAdd = connections.filter(c => approvedLinks.includes(c.id));

    if (!steps.length && !linksToAdd.length) return;

    setBusy("Checking your selected cleaning plan…");
    try {
      let nextPlan = plan;
      if (steps.length) {
        const changes = recipe(steps);
        const checks: (Awaited<ReturnType<typeof review>> | undefined)[] = [];
        for (const step of steps) {
          try { checks.push(await review(data, step)); }
          catch { checks.push(undefined); }
        }
        const batch = await runPipeline(data, datasets, changes);
        nextPlan = { choices, steps, checks, batch };
        setPlan(nextPlan);
      }

      const summaryParts: string[] = [];
      if (nextPlan) {
        summaryParts.push(
          `Apply ${nextPlan.steps.length} ${nextPlan.steps.length === 1 ? "cleanup" : "cleanups"} to "${shortDatasetLabel(data)}" (${data.rowCount.toLocaleString()} → ${nextPlan.batch.count.toLocaleString()} rows).`,
        );
      }
      if (linksToAdd.length) {
        summaryParts.push(`Save ${linksToAdd.length} confirmed workbook ${linksToAdd.length === 1 ? "connection" : "connections"}.`);
      }
      summaryParts.push("Your original file always stays saved separately.");

      setBusy("Waiting for confirmation…");
      const confirmed = await dialog.confirm(summaryParts.join(" "), "Confirm & Clean");
      if (!confirmed) {
        setBusy("");
        return;
      }

      let targetDatasetId = data.id;
      let createdCleaned: Dataset | undefined;
      if (nextPlan && steps.length) {
        setBusy("Saving cleaned copy locally…");
        await ensureTable(data);
        const checked = await runPipeline(data, datasets, recipe(steps), true);
        if (!checked.output) throw new Error("A cleaned copy could not be saved.");
        const { dataset, file } = checked.output;
        const label = choices.length === 1 ? choices[0].label : `${choices.length} fixes applied`;
        const affected = checked.changes.reduce((count, current) => count + current, 0);
        const cleanedDataset: Dataset = {
          ...dataset,
          name: `${data.name} · Cleaned`,
          projectId: data.projectId,
          retailDemo: data.retailDemo,
          parentId: data.id,
          rootOriginalId: data.rootOriginalId ?? data.id,
          workbookName: data.workbookName,
          workbookSheetIndex: data.workbookSheetIndex,
          workbookRange: data.workbookRange,
          workbookTableName: data.workbookTableName ?? data.sheet ?? shortDatasetLabel(data),
          workbookTableRole: data.workbookTableRole,
          dependsOn: [data.id],
          qualityRules: data.qualityRules,
          beginnerGoal: data.beginnerGoal,
          beginnerDomain: data.beginnerDomain,
          step: { label, affected, at: Date.now() },
          transformStep: { id: crypto.randomUUID(), kind: "cleaning", datasetId: data.id, label, createdAt: Date.now(), params: { steps: recipe(steps) } },
        };
        await save(cleanedDataset, file);
        createdCleaned = cleanedDataset;
        targetDatasetId = cleanedDataset.id;
        setRedoTargetId(undefined);
      }

      if (linksToAdd.length) {
        setBusy("Saving confirmed sheet connections…");
        const remap = (id: string) => (id === data.id ? targetDatasetId : id);
        const validDatasets = createdCleaned ? [...datasets, createdCleaned] : [...datasets];
        await updateProject(current => {
          const base = current.model ?? emptyModel;
          const added = linksToAdd.map(link => ({
            id: crypto.randomUUID(),
            fromDatasetId: remap(link.left.id),
            fromColumns: [link.leftColumn],
            toDatasetId: remap(link.right.id),
            toColumns: [link.rightColumn],
            cardinality: link.cardinality,
            direction: "single" as const,
            active: true,
          }));
          const nextModel = { ...base, relationships: [...base.relationships, ...added] };
          const errs = validateModel(nextModel, validDatasets);
          if (errs.length) throw new Error(errs.join(" "));
          return { model: nextModel };
        });
        setApprovedLinks([]);
      }

      if (targetDatasetId !== data.id) {
        await select(targetDatasetId);
      }
      await refreshAll();
      setSaved("Cleaned version saved locally. Your original spreadsheet remains intact.");
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy("");
    }
  }

  async function undoCleanup() {
    if (!data.parentId || busy) return;
    setRedoTargetId(data.id);
    await select(data.parentId);
  }

  async function redoCleanup() {
    if (!childVersion || busy) return;
    setRedoTargetId(undefined);
    await select(childVersion.id);
  }

  const safeAndFormat = (quality.data?.items ?? []).filter(i => i.category === "safe" || i.category === "format");
  const decisions = (quality.data?.items ?? []).filter(i => i.category === "decision" || i.category === "notice");
  const hasAnyEdits =
    selectedIds.length > 0
    || Object.entries(headerEdits).some(([col, val]) => val.trim() && val.trim() !== col)
    || approvedLinks.length > 0;
  const noIssuesFound =
    Boolean(quality.data)
    && quality.data!.items.length === 0
    && quality.data!.genericHeaders.length === 0
    && connections.length === 0;

  return (
    <div className="bn-page">
      <PageHeader
        title="Clean your data"
        data={data}
        description="Safe spacing and formatting fixes are preselected. Duplicates, missing values, category merges, and connections stay untouched unless you confirm them."
      >
        {data.parentId && (
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void undoCleanup()}>
            Undo last clean
          </button>
        )}
        {childVersion && (
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void redoCleanup()}>
            Redo
          </button>
        )}
        <Link className={hasAnyEdits && !saved ? "ws-tool" : "ws-primary"} href="/preview">
          Proceed to Cleaned Data
        </Link>
      </PageHeader>

      {data.parentId && (
        <div className="bn-message bn-line">
          <p role="status">
            Viewing cleaned version ({data.step?.label ?? "Saved copy"}). Your original file is still preserved.
          </p>
          <button type="button" className="ws-tool" onClick={() => void undoCleanup()}>Switch to previous version</button>
        </div>
      )}

      {!quality.data && <PendingState error={quality.error} retry={quality.retry} busy="Scanning columns and rows for issues…" />}

      {quality.data && (
        <section className="bn-panel bn-stack">
          <div className="bn-line">
            <div>
              <h2>{noIssuesFound ? "Your data is ready" : "Review detected issues"}</h2>
              <p className="bn-soft">
                {data.rowCount.toLocaleString()} rows checked across {data.columns.length} columns in {shortDatasetLabel(data)}.
              </p>
            </div>
            {!noIssuesFound && hasAnyEdits && !saved && (
              <button type="button" className="ws-primary" disabled={Boolean(busy)} onClick={() => void reviewAndClean()}>
                Review &amp; Clean
              </button>
            )}
          </div>

          {noIssuesFound && (
            <div className="bn-actions">
              <Link className="ws-primary" href="/preview">Proceed to Cleaned Data</Link>
              <Link className="ws-tool" href="/dashboard">Skip to Dashboard</Link>
            </div>
          )}

          {safeAndFormat.length > 0 && (
            <div className="bn-stack">
              <h3>Safe formatting improvements (preselected)</h3>
              <p className="bn-soft">Lossless fixes like trimming stray spaces or converting clean text numbers — uncheck any item to skip it.</p>
              {safeAndFormat.map(item => (
                <IssueItem
                  key={item.issue.id}
                  data={data}
                  item={item}
                  selectedChoiceIds={selectedIds}
                  onToggleChoice={choice => toggleChoice(item, choice)}
                  disabled={Boolean(busy)}
                />
              ))}
            </div>
          )}

          {decisions.length > 0 && (
            <div className="bn-stack">
              <h3>Items requiring your confirmation (left unchanged by default)</h3>
              <p className="bn-soft">Review before/after previews and check only the changes you want to apply.</p>
              {decisions.map(item => (
                <IssueItem
                  key={item.issue.id}
                  data={data}
                  item={item}
                  selectedChoiceIds={selectedIds}
                  onToggleChoice={choice => toggleChoice(item, choice)}
                  disabled={Boolean(busy)}
                />
              ))}
            </div>
          )}

          {quality.data.genericHeaders.length > 0 && (
            <div className="bn-stack">
              <h3>Automatic column names</h3>
              <p className="bn-soft">Give generic labels clearer names before previewing or building your dashboard.</p>
              <div className="bn-worksheets">
                {quality.data.genericHeaders.map(col => (
                  <label key={col} className="bn-item bn-line">
                    <span><strong>{col}</strong></span>
                    <input
                      type="text"
                      placeholder={`Rename ${col}…`}
                      value={headerEdits[col] ?? ""}
                      disabled={Boolean(busy)}
                      onChange={e => {
                        setSaved("");
                        setPlan(undefined);
                        setHeaderEdits(prev => ({ ...prev, [col]: e.target.value }));
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {connections.length > 0 && (
            <div className="bn-stack">
              <h3>Suggested sheet connections (optional)</h3>
              <p className="bn-soft">We noticed matching IDs across your uploaded sheets. Sheets remain separate unless you confirm a connection.</p>
              {connections.map(link => (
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
                    <span className="ws-badge">Match verified</span>
                  </div>
                  <p className="bn-soft">{link.explanation}</p>
                </article>
              ))}
            </div>
          )}

          {!noIssuesFound && (
            <div className="bn-actions">
              {hasAnyEdits && !saved && (
                <button type="button" className="ws-primary" disabled={Boolean(busy)} onClick={() => void reviewAndClean()}>
                  Review &amp; Clean
                </button>
              )}
              <Link className={saved || !hasAnyEdits ? "ws-primary" : "ws-tool"} href="/preview">
                Proceed to Cleaned Data
              </Link>
            </div>
          )}
        </section>
      )}

      {plan && (
        <section className="bn-panel bn-stack">
          <h2>Cleaning summary</h2>
          <p className="bn-soft">{data.rowCount.toLocaleString()} input rows → {plan.batch.count.toLocaleString()} rows after selected changes.</p>
          {plan.steps.map((step, index) => {
            const check = plan.checks[index];
            return (
              <article className="bn-item" key={`${step.op}:${step.column}:${index}`}>
                <h3>{plan.choices[index]?.label ?? step.op}</h3>
                <p className="bn-soft">{(plan.batch.changes[index] ?? check?.affected ?? 0).toLocaleString()} cells/rows affected</p>
              </article>
            );
          })}
        </section>
      )}

      {busy && <p role="status" className="bn-message">{busy}</p>}
      {failure && <p role="alert" className="bn-message">{failure}</p>}
      {saved && <p role="status" className="bn-message">{saved}</p>}
    </div>
  );
}
