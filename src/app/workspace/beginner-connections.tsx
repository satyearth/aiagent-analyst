"use client";

import Link from "next/link";
import { useState } from "react";
import { inspectConnectionSafety } from "@/lib/data/beginner-analysis";
import { materializeCombine, previewCombine } from "@/lib/data/combine";
import type { Dataset } from "@/lib/data/catalog";
import { understandDataset, words } from "@/lib/data/beginner-semantics";
import { emptyModel, inspectRelationship, queryModel, validateModel } from "@/lib/data/modeling";
import type { ModelRelationship } from "@/lib/data/types";
import type { Result } from "@/lib/data/analytics";
import { Chart, ResultTable } from "./chart";
import { useDatasets } from "./datasets";
import { useWorkspaceDialog } from "./workspace-dialog";
import { errorText, shortDatasetLabel } from "./beginner-ui";

type Compare = Awaited<ReturnType<typeof inspectRelationship>>;
type Safety = Awaited<ReturnType<typeof inspectConnectionSafety>>;

const KEY_SYNONYMS: Record<string, string> = {
  emp: "employee",
  staff: "employee",
  worker: "employee",
  dept: "department",
  dep: "department",
  cust: "customer",
  client: "customer",
  prod: "product",
  item: "product",
  ord: "order",
  inv: "invoice",
};

function keyStem(name: string) {
  const parts = words(name)
    .split(" ")
    .filter(w => w && !["id", "code", "no", "number", "num", "key"].includes(w))
    .map(w => KEY_SYNONYMS[w] ?? w);
  return parts.join("");
}

function compatibleKeyType(a: string, b: string) {
  if (a === b) return true;
  const intLike = (t: string) => /INT|BIGINT|SMALLINT|TINYINT|HUGEINT/i.test(t);
  return (intLike(a) && intLike(b)) || (!intLike(a) && !intLike(b));
}

function keyPairs(left: Dataset, right: Dataset) {
  const leftFields = understandDataset(left).fields.filter(field => ["Identifier", "Category", "Product", "Customer", "Location"].includes(field.role));
  const rightFields = understandDataset(right).fields.filter(field => ["Identifier", "Category", "Product", "Customer", "Location"].includes(field.role));

  const seen = new Set<string>();
  const pairs: { a: string; b: string }[] = [];

  for (const field of leftFields) {
    const exact = words(field.name).replaceAll(" ", "");
    const stem = keyStem(field.name);
    const possibleExact = rightFields.filter(other => words(other.name).replaceAll(" ", "") === exact && compatibleKeyType(field.type, other.type));
    const possibleStem = possibleExact.length ? possibleExact
      : rightFields.filter(other => stem && stem === keyStem(other.name) && (field.role === "Identifier" || other.role === "Identifier") && compatibleKeyType(field.type, other.type));

    if (possibleStem.length === 1) {
      const k = `${field.name}::${possibleStem[0].name}`;
      if (!seen.has(k)) {
        seen.add(k);
        pairs.push({ a: field.name, b: possibleStem[0].name });
      }
    }
  }
  return pairs;
}

function Connection({ left, right, a, b }: { left: Dataset; right: Dataset; a: string; b: string }) {
  const { datasets, project, updateProject } = useDatasets();
  const dialog = useWorkspaceDialog();
  const [compare, setCompare] = useState<Compare>();
  const [safety, setSafety] = useState<Safety>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alreadyLinked = project?.model?.relationships.some(rel => rel.active &&
    ((rel.fromDatasetId === left.id && rel.toDatasetId === right.id && rel.fromColumns[0] === a && rel.toColumns[0] === b) ||
      (rel.fromDatasetId === right.id && rel.toDatasetId === left.id && rel.fromColumns[0] === b && rel.toColumns[0] === a)));

  async function validate() {
    setBusy(true);
    setError("");
    try {
      const [relInfo, safeInfo] = await Promise.all([
        inspectRelationship(left, right, [a], [b]),
        inspectConnectionSafety(left, a, right, b),
      ]);
      setCompare(relInfo);
      setSafety(safeInfo);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  const matchingLeft = compare ? left.rowCount - compare.left.orphans - compare.left.nulls : 0;
  const matchingRight = compare ? right.rowCount - compare.right.orphans - compare.right.nulls : 0;
  const safe = compare && matchingLeft > 0 && matchingRight > 0 && compare.cardinality !== "N:N"
    && !safety?.manyToManyRisk
    && matchingLeft / Math.max(1, left.rowCount) >= 0.5 && matchingRight / Math.max(1, right.rowCount) >= 0.5;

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
    <h3>{shortDatasetLabel(left)} and {shortDatasetLabel(right)}</h3>
    <p className="bn-soft">Possible lookup match using {a === b ? a : `${a} ↔ ${b}`}.</p>
    {alreadyLinked ? <p role="status">Relationship saved in Data Model.</p> :
      !compare ? <div><button className="ws-tool" disabled={busy} onClick={() => void validate()}>{busy ? "Checking…" : "Check matching records"}</button></div> : <>
        <p>{matchingLeft.toLocaleString()} of {left.rowCount.toLocaleString()} records match in {shortDatasetLabel(left)}. {matchingRight.toLocaleString()} of {right.rowCount.toLocaleString()} match in {shortDatasetLabel(right)}.</p>
        <p className="bn-soft">{compare.left.orphans + compare.right.orphans} unmatched · {compare.left.nulls + compare.right.nulls} missing values · {compare.left.duplicates + compare.right.duplicates} repeated key entries across both tables.</p>
        {safe ? <div><button className="ws-tool" disabled={busy} onClick={() => void connect()}>Review connection</button></div>
          : <p role="status">{compare.cardinality === "N:N" || safety?.manyToManyRisk ? "Repeating values appear in both tables. Linking them could multiply rows and double-count totals." : "Overlap is too low for an automatic link. You can inspect keys in Data Model or analyze these tables separately."}</p>}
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
      if (!await dialog.confirm(`Save a combined table with ${preview!.totalRows.toLocaleString()} records? Both source tables stay unchanged, and overlapping rows are kept.`, "Save combined data")) return;
      const out = await materializeCombine(left, right, "append", undefined, undefined, "Combined records");
      await save({
        ...out.dataset, parentId: left.id, rootOriginalId: left.rootOriginalId ?? left.id, dependsOn: [left.id, right.id],
        workbookName: left.workbookName,
        workbookTableName: `${shortDatasetLabel(left)} + ${shortDatasetLabel(right)}`,
        beginnerGoal: left.beginnerGoal, beginnerDomain: left.beginnerDomain,
        step: { label: "Stacked matching tables", affected: right.rowCount, at: Date.now() },
      }, out.file);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <article className="bn-item">
    <h3>Stack {shortDatasetLabel(left)} and {shortDatasetLabel(right)}</h3>
    <p className="bn-soft">These tables share identical columns and can be stacked vertically if they hold the same kind of records.</p>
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
    <div><h3>Compare records using {shortDatasetLabel(lookup)}</h3><p className="bn-soft">Uses your confirmed lookup relationship. Records without a matching label are grouped separately.</p></div>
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
      words(other.name) === words(column.name) && other.type === column.type))) {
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
      <p className="bn-soft">{candidates.length ? "Review potential links before combining or comparing across sheets. Nothing is linked automatically." : "No matching lookup columns or stackable sheets were detected. You can keep analyzing tables separately."}</p>
    </div>
    {candidates.slice(0, 10).map(({ right, kind, a, b }) => kind === "append"
      ? <Append key={right.id} left={data} right={right} />
      : <Connection key={`${right.id}:${a}:${b}`} left={data} right={right} a={a} b={b} />)}
    {others.filter(other => lookups.has(other.id)).map(other => <RelatedComparison key={other.id} fact={data} lookup={other} />)}
    <div><Link className="ws-tool" href="/workspace/data-model">Open Data Model</Link></div>
  </section>;
}
