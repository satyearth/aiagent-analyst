"use client";

import Link from "next/link";
import { useState } from "react";
import { checkQuality, type BeginnerQualityItem, type QualityFixChoice } from "@/lib/data/beginner-analysis";
import type { Dataset } from "@/lib/data/catalog";
import { review, type Step } from "@/lib/data/cleaning";
import { newTransform, runPipeline } from "@/lib/data/pipeline";
import { inspectIssueRows } from "@/lib/data/profiling";
import { BeginnerHeader, BeginnerLink, BeginnerPending, errorText, shortDatasetLabel, useBeginnerResource } from "./beginner-ui";
import { useDatasets } from "./datasets";
import { ResultTable } from "./chart";
import { useWorkspaceDialog } from "./workspace-dialog";

function IssueItem({ data, item, selectedChoiceIds, onToggleChoice, disabled }: {
  data: Dataset;
  item: BeginnerQualityItem;
  selectedChoiceIds: string[];
  onToggleChoice: (choice: QualityFixChoice) => void;
  disabled: boolean;
}) {
  const [examples, setExamples] = useState<Awaited<ReturnType<typeof inspectIssueRows>>>();
  const [failure, setFailure] = useState("");
  const [waiting, setWaiting] = useState(false);

  async function sample() {
    setWaiting(true);
    setFailure("");
    try { setExamples(await inspectIssueRows(data, item.issue.whereSql, 5)); }
    catch (error) { setFailure(errorText(error)); }
    finally { setWaiting(false); }
  }

  return <article className="bn-item">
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
          return <div key={choice.id} className="bn-choice-wrap">
            <label className="bn-check">
              <input type="checkbox" checked={checked} disabled={disabled} onChange={() => onToggleChoice(choice)} />
              <span>{choice.label}</span>
            </label>
            {choice.consequence && <p className="bn-soft" style={{ marginInlineStart: "1.5rem" }}>{choice.consequence}</p>}
          </div>;
        })}
      </div>
    )}
    {item.issue.kind !== "pii" && <details>
      <summary>Examples</summary>
      {!examples && <button className="ws-tool" disabled={waiting} onClick={() => void sample()}>{waiting ? "Reading examples…" : "Load examples"}</button>}
      {examples && <div className="bn-preview"><ResultTable result={examples} /></div>}
      {failure && <p role="alert">{failure}</p>}
    </details>}
  </article>;
}

export function BeginnerQuality({ data }: { data: Dataset }) {
  const { datasets, save, select } = useDatasets();
  const dialog = useWorkspaceDialog();
  const quality = useBeginnerResource(data, checkQuality);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [plan, setPlan] = useState<{
    choices: QualityFixChoice[];
    steps: Step[];
    checks: (Awaited<ReturnType<typeof review>> | undefined)[];
    batch: Awaited<ReturnType<typeof runPipeline>>;
  }>();
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState("");

  const recipe = (steps: Step[]) => steps.map(cleaning => ({ ...newTransform(data), action: "Clean" as const, cleaning }));

  function toggleChoice(item: BeginnerQualityItem, choice: QualityFixChoice) {
    setSaved("");
    setPlan(undefined);
    const siblings = item.choices.map(c => c.id);
    setSelectedIds(prev => {
      if (prev.includes(choice.id)) return prev.filter(id => id !== choice.id);
      // For mutually exclusive choices on the same column issue (e.g. drop missing vs fill missing), replace sibling
      return [...prev.filter(id => !siblings.includes(id)), choice.id];
    });
  }

  async function previewFixes() {
    setBusy("Checking the selected changes…");
    setFailure("");
    try {
      const allChoices = (quality.data?.items ?? []).flatMap(item => item.choices.map(choice => ({ item, choice })));
      const chosen = allChoices
        .filter(({ choice }) => selectedIds.includes(choice.id))
        .sort((a, b) => Number(b.choice.step.op === "Remove duplicates") - Number(a.choice.step.op === "Remove duplicates"));

      const steps = chosen.map(c => c.choice.step);
      const changes = recipe(steps);
      const checks: (Awaited<ReturnType<typeof review>> | undefined)[] = [];
      for (const step of steps) {
        try { checks.push(await review(data, step)); }
        catch { checks.push(undefined); }
      }
      setPlan({ choices: chosen.map(c => c.choice), steps, checks, batch: await runPipeline(data, datasets, changes) });
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(""); }
  }

  async function applyFixes() {
    if (!plan || busy) return;
    setBusy("Waiting for confirmation…");
    setFailure("");
    try {
      const changesText = plan.steps.length === 1 ? "this change" : `these ${plan.steps.length} changes`;
      if (!await dialog.confirm(`Save ${changesText} as a new version? Your original data remains available in My Data.`, "Save cleaned version")) return;
      setBusy("Saving a reversible version…");
      const steps = recipe(plan.steps);
      const checked = await runPipeline(data, datasets, steps, true);
      if (!checked.output) throw new Error("A cleaned version could not be created.");
      const { dataset, file } = checked.output;
      const label = plan.steps.length === 1 ? plan.choices[0].label : `${plan.steps.length} fixes applied`;
      const affected = checked.changes.reduce((count, current) => count + current, 0);
      await save({
        ...dataset,
        name: `${data.name} · Cleaned`,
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
        transformStep: { id: crypto.randomUUID(), kind: "cleaning", datasetId: data.id, label, createdAt: Date.now(), params: { steps } },
      }, file);
      setSaved("Cleaned version saved. The original version remains untouched in My Data.");
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(""); }
  }

  const safeAndFormat = (quality.data?.items ?? []).filter(i => i.category === "safe" || i.category === "format");
  const decisions = (quality.data?.items ?? []).filter(i => i.category === "decision" || i.category === "notice");

  return <div className="bn-page">
    <BeginnerHeader
      title="Fix Problems"
      stage="review"
      data={data}
      description="Review data issues grouped in plain language. Nothing is modified until you confirm."
    >
      <BeginnerLink to="insights" primary>Continue to insights</BeginnerLink>
      <Link className="ws-tool" href="/workspace/cleaning-studio">Advanced cleaning</Link>
    </BeginnerHeader>
    {data.parentId && <div className="bn-message bn-line">
      <p role="status">You are viewing a saved cleaned version. The earlier version is still available.</p>
      <button className="ws-tool" onClick={() => void select(data.parentId!)}>Open previous version</button>
    </div>}
    {!quality.data && <BeginnerPending error={quality.error} retry={quality.retry} busy="Checking data quality…" />}
    {quality.data && <section className="bn-panel bn-stack">
      <div>
        <h2>{quality.data.items.length || quality.data.genericHeaders.length ? "We found a few things worth reviewing" : "Your data is ready"}</h2>
        <p className="bn-soft">
          {data.rowCount.toLocaleString()} records checked in {shortDatasetLabel(data)}.
          {quality.data.blankRows > 0 ? ` ${quality.data.blankRows} completely blank rows found.` : ""}
          {quality.data.genericHeaders.length > 0 ? ` ${quality.data.genericHeaders.length} automatic column labels (${quality.data.genericHeaders.join(", ")}) may need clearer names in Advanced Cleaning.` : ""}
        </p>
      </div>
      {safeAndFormat.length > 0 && <div className="bn-stack">
        <h3>Safe & formatting improvements</h3>
        {safeAndFormat.map(item => <IssueItem key={item.issue.id} data={data} item={item} selectedChoiceIds={selectedIds}
          onToggleChoice={choice => toggleChoice(item, choice)} disabled={Boolean(busy)} />)}
      </div>}
      {decisions.length > 0 && <div className="bn-stack">
        <h3>Items that need your judgment (not changed automatically)</h3>
        {decisions.map(item => <IssueItem key={item.issue.id} data={data} item={item} selectedChoiceIds={selectedIds}
          onToggleChoice={choice => toggleChoice(item, choice)} disabled={Boolean(busy)} />)}
      </div>}
      {selectedIds.length > 0 && <div><button className="ws-tool" onClick={() => void previewFixes()} disabled={Boolean(busy)}>Preview selected fixes</button></div>}
    </section>}
    {plan && <section className="bn-panel bn-stack">
      <h2>Review the cleaning plan</h2>
      <p className="bn-soft">{data.rowCount.toLocaleString()} input records · {plan.batch.count.toLocaleString()} records after all changes. A record can be affected by several fixes.</p>
      {plan.steps.map((step, index) => {
        const check = plan.checks[index];
        return <article className="bn-item" key={`${step.op}:${step.column}:${index}`}>
          <h3>{step.op === "Remove duplicates" ? "Remove copies of identical records" : `${plan.choices[index]?.label ?? step.op}`}</h3>
          <p>{(plan.batch.changes[index] ?? check?.affected ?? 0).toLocaleString()} affected at this step</p>
          {!!check?.rows.length && <div className="bn-preview"><ResultTable result={{ columns: ["Before in source", "After this fix"], rows: check.rows.slice(0, 4) }} /></div>}
        </article>;
      })}
      <div><button className="ws-primary" onClick={() => void applyFixes()} disabled={Boolean(busy) || Boolean(saved)}>Save cleaned version</button></div>
    </section>}
    {busy && <p role="status" className="bn-message">{busy}</p>}
    {failure && <p role="alert" className="bn-message">{failure}</p>}
    {saved && <p role="status" className="bn-message">{saved}</p>}
  </div>;
}
