"use client";

import Link from "next/link";
import { useState } from "react";
import { materializeCombine, previewCombine } from "@/lib/data/combine";
import type { Dataset } from "@/lib/data/catalog";
import { understandDataset, words } from "@/lib/data/beginner-semantics";
import { emptyModel, inspectRelationship, queryModel, validateModel } from "@/lib/data/modeling";
import type { ModelRelationship } from "@/lib/data/types";
import type { Result } from "@/lib/data/analytics";
import { Chart, ResultTable } from "./chart";
import { useDatasets } from "./datasets";
import { useWorkspaceDialog } from "./workspace-dialog";
import { errorText } from "./beginner-ui";

type Compare = Awaited<ReturnType<typeof inspectRelationship>>;

function keyPairs(left: Dataset, right: Dataset) {
  const rightKeys = understandDataset(right).fields.filter(field => field.role === "Identifier");
  return understandDataset(left).fields.filter(field => field.role === "Identifier").flatMap(field => {
    const key = words(field.name).replaceAll(" ", "");
    const possible = rightKeys.filter(other => words(other.name).replaceAll(" ", "") === key && field.type === other.type);
    return possible.length === 1 ? [{ a: field.name, b: possible[0].name }] : [];
  });
}

function Connection({ left, right, a, b }: { left: Dataset; right: Dataset; a: string; b: string }) {
  const { datasets, project, updateProject } = useDatasets();
  const dialog = useWorkspaceDialog();
  const [compare, setCompare] = useState<Compare>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alreadyLinked = project?.model?.relationships.some(rel => rel.active &&
    ((rel.fromDatasetId === left.id && rel.toDatasetId === right.id && rel.fromColumns[0] === a && rel.toColumns[0] === b) ||
      (rel.fromDatasetId === right.id && rel.toDatasetId === left.id && rel.fromColumns[0] === b && rel.toColumns[0] === a)));

  async function validate() {
    setBusy(true);
    setError("");
    try { setCompare(await inspectRelationship(left, right, [a], [b])); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  const matchingLeft = compare ? left.rowCount - compare.left.orphans - compare.left.nulls : 0;
  const matchingRight = compare ? right.rowCount - compare.right.orphans - compare.right.nulls : 0;
  const safe = compare && matchingLeft > 0 && matchingRight > 0 && compare.cardinality !== "N:N"
    && matchingLeft / left.rowCount >= 0.5 && matchingRight / right.rowCount >= 0.5;

  async function connect() {
    if (!safe || busy) return;
    setBusy(true);
    setError("");
    try {
      if (!await dialog.confirm("Save a relationship between these tables? Records with missing or unmatched keys require care when analyzing both tables together.", "Save relationship")) return;
      const relationship: ModelRelationship = {
        id: crypto.randomUUID(), fromDatasetId: left.id, fromColumns: [a], toDatasetId: right.id, toColumns: [b],
        cardinality: compare!.cardinality, direction: "single", active: true,
      };
      await updateProject(current => {
        const model = current.model ?? emptyModel;
        const next = { ...model, relationships: [...model.relationships, relationship] };
        const errors = validateModel(next, datasets);
        if (errors.length) throw new Error(errors.join(" "));
        return { model: next };
      });
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <article className="bn-item">
    <h3>{left.name} and {right.name}</h3>
    <p className="bn-soft">Possible match using {a === b ? a : a + " and " + b}.</p>
    {alreadyLinked ? <p role="status">Relationship saved in Data Model.</p> :
      !compare ? <div><button className="ws-tool" disabled={busy} onClick={() => void validate()}>{busy ? "Checking… " : "Check matching records"}</button></div> : <>
        <p>{matchingLeft.toLocaleString()} of {left.rowCount.toLocaleString()} records match in the first table. {matchingRight.toLocaleString()} of {right.rowCount.toLocaleString()} match in the second.</p>
        <p className="bn-soft">{compare.left.orphans + compare.right.orphans} unmatched · {compare.left.nulls + compare.right.nulls} missing keys · {compare.left.duplicates + compare.right.duplicates} extra copies of repeated keys across both tables.</p>
        {safe ? <div><button className="ws-tool" disabled={busy} onClick={() => void connect()}>Review connection</button></div>
          : <p role="status">{compare.cardinality === "N:N" ? "Keys repeat in both tables. Linking can multiply records." : "There is limited overlap. Analyze these tables separately or inspect the keys in Data Model."}</p>}
      </>}
    {error && <p role="alert">{error}</p>}
  </article>;
}

function Append({ left, right }: { left: Dataset; right: Dataset }) {
  const { save } = useDatasets();
  const dialog = useWorkspaceDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewCombine>>>();

  async function prepare() {
    setBusy(true);
    setError("");
    try { setPreview(await previewCombine(left, right, "append")); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function append() {
    setBusy(true);
    setError("");
    try {
      if (!await dialog.confirm("Save a combined dataset with " + preview!.totalRows.toLocaleString() + " records? The source tables remain available, and any overlapping records will be kept.", "Save combined data")) return;
      const out = await materializeCombine(left, right, "append", undefined, undefined, "Combined records");
      await save({
        ...out.dataset, parentId: left.id, rootOriginalId: left.rootOriginalId ?? left.id, dependsOn: [left.id, right.id],
        beginnerGoal: left.beginnerGoal, beginnerDomain: left.beginnerDomain,
        step: { label: "Stacked matching tables", affected: right.rowCount, at: Date.now() },
      }, out.file);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <article className="bn-item">
    <h3>Stack {left.name} and {right.name}</h3>
    <p className="bn-soft">The fields and data types match. Use this only if the tables represent the same kind of records. Overlapping records will be kept.</p>
    {!preview ? <div><button className="ws-tool" disabled={busy} onClick={() => void prepare()}>{busy ? "Preparing…" : "Preview combined data"}</button></div> : <>
      <p>{preview.totalRows.toLocaleString()} records after stacking</p>
      <div className="bn-preview"><ResultTable result={{ columns: preview.columns, rows: preview.rows.slice(0, 5) }} /></div>
      <div><button className="ws-tool" disabled={busy} onClick={() => void append()}>Save combined data</button></div>
    </>}
    {error && <p role="alert">{error}</p>}
  </article>;
}

function RelatedComparison({ fact, lookup }: { fact: Dataset; lookup: Dataset }) {
  const { project, datasets } = useDatasets();
  const [result, setResult] = useState<Result>();
  const [group, setGroup] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fields = understandDataset(lookup).fields.filter(field => ["Category", "Location", "Product", "Status"].includes(field.role)
    && !/\b(name|description|comment|notes)\b/.test(words(field.name)));
  if (!fields.length) return null;
  const choice = group || fields[0].name;

  async function compare() {
    if (!project?.model) return;
    setBusy(true);
    setError("");
    try {
      const output = await queryModel(project.model, datasets,
        { id: "beginner-count", datasetId: fact.id, name: "Records", expression: "count(*)" }, lookup, choice);
      if (output.rows.length > 24) throw new Error("This field has too many groups for an automatic chart. Choose another field or use Data Model.");
      setResult(output);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <article className="bn-item">
    <div><h3>Compare records using {lookup.name}</h3><p className="bn-soft">Uses the saved relationship. Records without a matching label are grouped under NULL.</p></div>
    <div className="bn-actions">
      <label>Group records by <select value={choice} disabled={busy} onChange={event => { setGroup(event.target.value); setResult(undefined); }}>
        {fields.map(field => <option key={field.name}>{field.name}</option>)}
      </select></label>
      <button className="ws-tool" disabled={busy} onClick={() => void compare()}>{busy ? "Comparing…" : "Compare records"}</button>
    </div>
    {result && <><Chart result={result} kind="bar" integerTicks /><details><summary>Show related record counts</summary><div className="bn-preview"><ResultTable result={result} /></div></details></>}
    {error && <p role="alert">{error}</p>}
  </article>;
}

export function BeginnerConnections({ data }: { data: Dataset }) {
  const { datasets, project } = useDatasets();
  const others = datasets.filter(other => other.id !== data.id && !other.parentId && other.id !== data.rootOriginalId);
  if (!others.length) return null;
  const candidates = others.flatMap<{ right: Dataset; kind: "append" | "relationship"; a: string; b: string }>(right => {
    if (data.columns.length === right.columns.length && data.columns.every(column => right.columns.some(other =>
      other.name === column.name && other.type === column.type))) {
      return [{ right, kind: "append" as const, a: "", b: "" }];
    }
    return keyPairs(data, right).map(pair => ({ ...pair, right, kind: "relationship" as const }));
  });
  const lookups = new Set(project?.model?.relationships.flatMap(relationship => {
    if (!relationship.active) return [];
    if (relationship.fromDatasetId === data.id && ["N:1", "1:1"].includes(relationship.cardinality)) return [relationship.toDatasetId];
    if (relationship.toDatasetId === data.id && ["1:N", "1:1"].includes(relationship.cardinality)) return [relationship.fromDatasetId];
    return [];
  }));
  return <section className="bn-panel bn-stack">
    <div>
      <h2>Review connections</h2>
      <p className="bn-soft">{candidates.length ? "Review possible connections when you need to use multiple tables. Insights on this page use the selected table." : "No clear matches for this dataset. You can analyze the tables separately."}</p>
    </div>
    {candidates.slice(0, 10).map(({ right, kind, a, b }) => kind === "append"
      ? <Append key={right.id} left={data} right={right} />
      : <Connection key={right.id + ":" + a} left={data} right={right} a={a} b={b} />)}
    {others.filter(other => lookups.has(other.id)).map(other => <RelatedComparison key={other.id} fact={data} lookup={other} />)}
    <div><Link className="ws-tool" href="/workspace/data-model">Open Data Model</Link></div>
  </section>;
}
