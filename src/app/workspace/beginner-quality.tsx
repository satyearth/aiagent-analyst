"use client";

import Link from "next/link";
import { useState } from "react";
import { checkQuality } from "@/lib/data/beginner-analysis";
import type { Dataset } from "@/lib/data/catalog";
import { review, type Step } from "@/lib/data/cleaning";
import { newTransform, runPipeline } from "@/lib/data/pipeline";
import { inspectIssueRows, type ProfilingIssue } from "@/lib/data/profiling";
import { BeginnerHeader, BeginnerLink, BeginnerPending, errorText, useBeginnerResource } from "./beginner-ui";
import { useDatasets } from "./datasets";
import { ResultTable } from "./chart";
import { useWorkspaceDialog } from "./workspace-dialog";

function issueLabel(issue: ProfilingIssue) {
  switch (issue.kind) {
    case "duplicates": return "Identical records";
    case "fuzzy_duplicates": return "Possibly repeated records in the sample";
    case "missing": return "Missing values in " + issue.column;
    case "whitespace": return "Extra spaces in " + issue.column;
    case "inconsistent_categories": return "Similar category labels in " + issue.column;
    case "inconsistent_type": return "Mixed formats in " + issue.column;
    case "outliers": return "Unusually high or low values in " + issue.column;
    case "empty_column": return "Empty field · " + issue.column;
    case "pii": return "Possible personal information in " + issue.column;
  }
}

function IssueRow({ data, issue, checked, change, disabled }: {
  data: Dataset; issue: ProfilingIssue; checked: boolean; change: () => void; disabled: boolean;
}) {
  const [examples, setExamples] = useState<Awaited<ReturnType<typeof inspectIssueRows>>>();
  const [failure, setFailure] = useState("");
  const [waiting, setWaiting] = useState(false);
  async function sample() {
    setWaiting(true);
    setFailure("");
    try { setExamples(await inspectIssueRows(data, issue.whereSql, 5)); }
    catch (error) { setFailure(errorText(error)); }
    finally { setWaiting(false); }
  }
  const canFix = issue.kind === "whitespace" || issue.kind === "duplicates";
  return <article className="bn-item">
    <div className="bn-line">
      <h3>{issueLabel(issue)}</h3>
      <span className="ws-badge">{issue.affectedCount.toLocaleString()} {issue.kind === "inconsistent_categories" ? "label variants" : issue.kind === "fuzzy_duplicates" ? "candidates" : "affected"}</span>
    </div>
    <p className="bn-soft">{issue.kind === "duplicates" ? "These records match in every field. Confirm that repeated records are unintended before removing them." : issue.description}</p>
    {canFix && <label className="bn-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={change} />
      <span>{issue.kind === "duplicates" ? "Remove extra copies" : "Trim leading and trailing spaces"}</span>
    </label>}
    {issue.kind !== "pii" && <details>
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
  const [selected, setSelected] = useState<string[]>([]);
  const [plan, setPlan] = useState<{ steps: Step[]; checks: Awaited<ReturnType<typeof review>>[]; batch: Awaited<ReturnType<typeof runPipeline>> }>();
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState("");
  const recipe = (steps: Step[]) => steps.map(cleaning => ({ ...newTransform(data), action: "Clean", cleaning }));

  async function preview() {
    setBusy("Checking the selected changes…");
    setFailure("");
    try {
      const steps: Step[] = (quality.data?.issues ?? []).filter(issue => selected.includes(issue.id)).map(issue => ({
        column: issue.column, op: issue.kind === "duplicates" ? "Remove duplicates" : "Trim whitespace", value: "", replacement: "",
      })).sort((a, b) => Number(b.op === "Remove duplicates") - Number(a.op === "Remove duplicates")) as Step[];
      const changes = recipe(steps);
      const checks = [];
      for (const step of steps) checks.push(await review(data, step));
      setPlan({ steps, checks, batch: await runPipeline(data, datasets, changes) });
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(""); }
  }

  async function apply() {
    if (!plan || busy) return;
    setBusy("Waiting for confirmation…");
    setFailure("");
    try {
      const changes = plan.steps.length === 1 ? "this change" : "these " + plan.steps.length + " changes";
      if (!await dialog.confirm("Save " + changes + " as a new version? You can return to the original in My Data.", "Save cleaned version")) return;
      setBusy("Saving a reversible version…");
      const steps = recipe(plan.steps);
      const checked = await runPipeline(data, datasets, steps, true);
      if (!checked.output) throw new Error("A cleaned version could not be created.");
      const { dataset, file } = checked.output;
      const label = "Reviewed cleaning plan";
      const affected = checked.changes.reduce((count, current) => count + current, 0);
      await save({
        ...dataset, name: data.name + " · Cleaned", parentId: data.id, rootOriginalId: data.rootOriginalId ?? data.id,
        dependsOn: [data.id], qualityRules: data.qualityRules, beginnerGoal: data.beginnerGoal, beginnerDomain: data.beginnerDomain,
        step: { label, affected, at: Date.now() },
        transformStep: { id: crypto.randomUUID(), kind: "cleaning", datasetId: data.id, label, createdAt: Date.now(), params: { steps } },
      }, file);
      setSaved("Cleaned version saved. The original is available in My Data.");
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(""); }
  }

  return <div className="bn-page">
    <BeginnerHeader title="Fix Problems" description="Review possible issues and choose which changes to save.">
      <BeginnerLink to="insights" primary>Continue to insights</BeginnerLink>
      <Link className="ws-tool" href="/workspace/cleaning-studio">Advanced cleaning</Link>
    </BeginnerHeader>
    {data.parentId && <div className="bn-message bn-line">
      <p role="status">You are viewing a saved version. The earlier version is still available.</p>
      <button className="ws-tool" onClick={() => void select(data.parentId!)}>Open previous version</button>
    </div>}
    {!quality.data && <BeginnerPending error={quality.error} retry={quality.retry} busy="Checking data quality…" />}
    {quality.data && <section className="bn-panel bn-stack">
      <div>
        <h2>{quality.data.issues.length ? "We found a few things worth reviewing" : "Your data is ready"}</h2>
        <p className="bn-soft">{data.rowCount.toLocaleString()} records checked in {data.name}. {quality.data.profile.emptyRows ? quality.data.profile.emptyRows + " completely empty records." : ""}</p>
      </div>
      {quality.data.issues.map(issue => <IssueRow key={issue.id} data={data} issue={issue} checked={selected.includes(issue.id)}
        disabled={Boolean(busy)} change={() => {
          setSelected(previous => previous.includes(issue.id) ? previous.filter(id => id !== issue.id) : [...previous, issue.id]);
          setPlan(undefined);
        }} />)}
      {selected.length > 0 && <div><button className="ws-tool" onClick={() => void preview()} disabled={Boolean(busy)}>Preview selected fixes</button></div>}
    </section>}
    {plan && <section className="bn-panel bn-stack">
      <h2>Review the cleaning plan</h2>
      <p className="bn-soft">{data.rowCount.toLocaleString()} input records · {plan.batch.count.toLocaleString()} records after all changes. A record can be affected by several fixes.</p>
      {plan.checks.map((check, index) => <article className="bn-item" key={plan.steps[index].op + plan.steps[index].column}>
        <h3>{plan.steps[index].op === "Remove duplicates" ? "Remove copies of identical records" : plan.steps[index].op + " · " + plan.steps[index].column}</h3>
        <p>{(plan.batch.changes[index] ?? check.affected).toLocaleString()} affected at this step</p>
        {!!check.rows.length && <div className="bn-preview"><ResultTable result={{ columns: ["Before in source", "After this fix"], rows: check.rows.slice(0, 4) }} /></div>}
      </article>)}
      <div><button className="ws-primary" onClick={() => void apply()} disabled={Boolean(busy) || Boolean(saved)}>Save cleaned version</button></div>
    </section>}
    {busy && <p role="status" className="bn-message">{busy}</p>}
    {failure && <p role="alert" className="bn-message">{failure}</p>}
    {saved && <p role="status" className="bn-message">{saved}</p>}
  </div>;
}
