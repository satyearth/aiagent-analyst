"use client";

import { ResultTable } from "./chart";
import { newTransform, runPipeline } from "@/lib/data/pipeline";
import Link from "next/link";
import { useState, useEffect } from "react";
import { useDatasets } from "./datasets";
import type { Dataset } from "@/lib/data/catalog";
import type { Operation, Step, profile, review } from "@/lib/data/cleaning";
import { operations, castTypes } from "@/lib/data/cleaning-options";
import { ImportState, LoadingState } from "./workspace-state";

export function CleaningStudio() {
  const { active, ready } = useDatasets();
  return <>
    <header className="ws-page-head">
      <div>
        <h1>Cleaning Studio</h1>
        <p>Inspect data quality issues, preview fixes safely, and commit immutable local snapshots.</p>
        {active && (
          <nav className="ws-quick-nav" aria-label="Next workspace modules">
            <Link href="/workspace/data-preview">Data Preview</Link>
            <Link href="/workspace/data-profiling">Data Profiling</Link>
            <Link href="/workspace/transform-data">Transform Data</Link>
          </nav>
        )}
      </div>
    </header>
    {active ? <Studio key={active.id+(active.storageKey??"")} data={active} /> :
      ready ? <ImportState module="cleaning-studio" message="Choose a dataset to inspect its quality and review cleaning operations." /> : <LoadingState>Opening workspace…</LoadingState>}
  </>;
}

function Studio({ data }: { data: Dataset }) {
  const { datasets, save, select, project, updateProject } = useDatasets();
  const [queued] = useState<Step[]>(() => {
    try {
      const saved: Step[] = JSON.parse(sessionStorage.getItem("cleanlytics.profileQueue." + data.id) ?? "[]");
      return saved.filter(s => operations.includes(s.op) && data.columns.some(c => c.name === s.column))
        .map(s => ({ ...s, replacement: s.replacement ?? "" }));
    } catch { return []; }
  });

  const [report, setReport] = useState<Awaited<ReturnType<typeof profile>>>();
  const [step, setStep] = useState<Step>({ op: "Remove duplicates", column: data.columns[0].name, value: "", replacement: data.columns[1]?.name ?? data.columns[0].name, keys: [data.columns[0].name] });
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof review>>>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    import("@/lib/data/cleaning").then(engine => engine.profile(data)).then(r => { if (live) setReport(r); })
      .catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [data]);

  const [pairs,setPairs]=useState<Awaited<ReturnType<typeof import("@/lib/data/cleaning").fuzzyCandidates>>>([]);
  const [recipeName,setRecipeName]=useState(""),[bulkCols,setBulkCols]=useState<string[]>([]);
  const [batch,setBatch]=useState<Step[]>([]),[batchPreview,setBatchPreview]=useState<Awaited<ReturnType<typeof runPipeline>>>();
  const runBatch=(materialize:boolean)=>runPipeline(data,datasets,batch.map(cleaning=>({...newTransform(data),action:"Clean",cleaning})),materialize);
  async function action(work:()=>Promise<unknown>){setBusy("Working locally…");setError("");try{await work();}catch(e){setError(String(e));}finally{setBusy("");}}
  function edit(change: Partial<Step>) {
    setPreview(undefined); setError("");
    if(change.column || change.op) setPairs([]);
    setStep(s => ({
      ...s,
      ...change,
      ...(change.op ? {threshold:undefined,selectedRow:undefined} : {}),
      ...(change.op === "Convert type" ? { value: "DOUBLE" } : {}),
      ...(change.op === "Split column" ? { value: "," } : {}),
      ...(change.op === "Merge columns" ? { value: " ", replacement: s.replacement || data.columns[1]?.name || data.columns[0].name } : {}),
    }));
  }

  async function inspect(candidate = step) {
    setBusy("Calculating preview…"); setError(""); setPreview(undefined);
    try { setPreview(await (await import("@/lib/data/cleaning")).review(data, candidate)); }
    catch (e) { setError(String(e)); }
    finally { setBusy(""); }
  }

  const history: Dataset[] = [data];
  while (history[0].parentId) {
    const parent = datasets.find(d => d.id === history[0].parentId);
    if (!parent || history.some(d=>d.id===parent.id)) break;
    history.unshift(parent);
  }
  const next = datasets.filter(d => d.parentId === data.id).sort((a, b) => (b.step?.at ?? 0) - (a.step?.at ?? 0));

  async function apply() {
    if (!preview) return;
    setBusy("Saving cleaned Parquet…"); setError("");
    const engine = await import("@/lib/data/engine");
    let draft: Dataset | undefined;
    try {
      const file = await (await import("@/lib/data/cleaning")).snapshot(data, step);
      draft = (await engine.inspectWithMeta(file,undefined,undefined,true)).dataset;
      const label = step.op + (step.op === "Remove duplicates" ? "" : " · " + step.column) +
        (["Rename column", "Convert type", "Fill missing values", "Replace value", "Split column", "Merge columns"].includes(step.op)
          ? " → " + (step.op === "Replace value" ? step.value + " → " + step.replacement : step.value)
          : "");
      await save({
        ...draft,
        name: history[0].name + " · v" + history.length + " · " + step.op,
        parentId: data.id, dependsOn:[data.id], rootOriginalId:history[0].id, qualityRules:data.qualityRules,
        transformStep:{id:crypto.randomUUID(),kind:"cleaning",datasetId:data.id,label,createdAt:Date.now(),params:{steps:[{...newTransform(data),action:"Clean",cleaning:step}]}},
        step: { label, affected: preview.affected, at: Date.now() },
      }, file);
    } catch (e) { if (draft) await engine.discard(draft.id); setError(String(e)); }
    finally { setBusy(""); }
  }

  const suggestions: Partial<Step>[] = [];
  if (report?.duplicates) suggestions.push({ op: "Remove duplicates" });
  for (const c of report?.columns ?? []) {
    if (c.whitespace) suggestions.push({ op: "Trim whitespace", column: c.name });
    if (c.absent) suggestions.push({ op: "Drop missing rows", column: c.name });
    if (c.outliers) suggestions.push({ op: "Cap outliers (IQR)", column: c.name });
  }

  const missingTotal = report?.columns.reduce((s, c) => s + c.absent, 0) ?? 0;
  const whitespaceTotal = report?.columns.reduce((s, c) => s + c.whitespace, 0) ?? 0;
  const outlierTotal = report?.columns.reduce((s, c) => s + c.outliers, 0) ?? 0;
  const mixedTotal = report?.columns.reduce((s, c) => s + c.inconsistent, 0) ?? 0;

  return <div className="ws-controls">
    <section className="ws-panel ws-data">
      <div className="ws-bar">
        <div>
          <h2 style={{ border: 0, padding: 0 }}>{data.name}</h2>
          <p className="ws-card-sub">{data.rowCount.toLocaleString()} rows × {data.columns.length} columns{data.step ? ` · ${data.step.label}` : ""}</p>
        </div>
        {report && (
          <span className={`ws-badge ${(report.score ?? 0) >= 90 ? "ws-badge-ok" : "ws-badge-warn"}`}>
            {(report.score ?? 0) >= 90 ? "Healthy dataset" : "Cleaning recommended"}
          </span>
        )}
      </div>
      {report ? <>
        <div className="ws-bar">
          <div style={{ flex: "1 1 260px" }}>
            <p><strong>Quality score {report.score === null ? "unavailable" : report.score + "%"}</strong> · {report.duplicates} duplicate rows · {data.rowCount} rows</p>
            {report.score !== null && <div className="ws-meter" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, report.score))}%` }} /></div>}
          </div>
        </div>
        <dl className="ws-statistics">
          <div><dt>Missing cells</dt><dd>{missingTotal}</dd></div>
          <div><dt>Duplicate rows</dt><dd>{report.duplicates}</dd></div>
          <div><dt>Whitespace issues</dt><dd>{whitespaceTotal}</dd></div>
          <div><dt>Mixed-type cells</dt><dd>{mixedTotal}</dd></div>
          <div><dt>IQR outliers</dt><dd>{outlierTotal}</dd></div>
        </dl>
        <details><summary>How the score is calculated</summary><p>Each cell receives four checks for missing values, surrounding whitespace, mixed types and IQR outliers. Each row receives one duplicate check. The score is the percentage of checks passed. Mixed types flag exceptions to a majority numeric, date or boolean pattern in text.</p></details>
        <div className="ws-grid-scroll"><table><thead><tr>{["Column", "Type", "Distinct", "Missing", "Whitespace", "Mixed type", "Unusual values"].map(h => <th key={h} title={h === "Unusual values" ? "Interquartile range (IQR) outliers" : undefined}>{h}</th>)}</tr></thead>
          <tbody>{report.columns.map(c => <tr key={c.name}><th>{c.name}</th><td>{c.type}</td><td>{c.unique}</td><td>{c.absent}</td><td>{c.whitespace}</td><td>{c.inconsistent}{c.inconsistent > 0 && " (" + c.expected + " expected)"}</td><td>{c.outliers}</td></tr>)}</tbody></table></div>
      </> : !error && <LoadingState>Profiling columns…</LoadingState>}
      {data.step && report && <p role="status">Reprofiled {data.rowCount} rows after {data.step.label}. {data.step.affected} affected in the reviewed operation.</p>}
      {suggestions.length > 0 && <fieldset disabled={!!busy}><legend>Suggested operations</legend>{suggestions.map(s => <button key={s.op + "-" + (s.column ?? "")} onClick={() => {
        const candidate = { ...step, ...s }; setStep(candidate); void inspect(candidate);
      }}>Review {s.op}{s.column && " · " + s.column}</button>)}</fieldset>}
    </section>

    <section className="ws-panel ws-data">
      <h2>Preview and apply a fix</h2>
      {queued.length > 0 && <fieldset disabled={!!busy}><legend>Selected in Data Profiling</legend>{queued.map((item,i) => <button key={i} onClick={() => { setStep(item); void inspect(item); }}>Review {item.op} · {item.column}</button>)}</fieldset>}
      <fieldset disabled={!!busy}>
        <label>Operation<select aria-label="Operation" value={step.op} onChange={e => edit({ op: e.target.value as Operation })}>{operations.map(op => <option key={op}>{op}</option>)}</select></label>
        {step.op !== "Remove duplicates" && step.op !== "Deduplicate by columns" && (
          <label>Column<select aria-label="Column" value={step.column} onChange={e => edit({ column: e.target.value })}>{data.columns.map(c => <option key={c.name}>{c.name}</option>)}</select></label>
        )}
        {step.op === "Deduplicate by columns" && (
          <fieldset><legend>Duplicate key columns</legend>
            {data.columns.map(c => <label key={c.name}><input type="checkbox" checked={step.keys?.includes(c.name) ?? false}
              onChange={e => {
                const keys = e.target.checked ? [...(step.keys ?? []), c.name] : (step.keys ?? []).filter(k => k !== c.name);
                edit({ keys });
              }} /> {c.name}</label>)}
          </fieldset>
        )}
        {step.op === "Convert type" ? (
          <label>Target type<select aria-label="Target type" value={step.value} onChange={e => edit({ value: e.target.value })}>{castTypes.map(t => <option key={t}>{t}</option>)}</select></label>
        ) : ["Rename column", "Replace value", "Fill missing values", "Split column", "Merge columns"].includes(step.op) && (
          <label>{step.op === "Rename column" ? "New name" : step.op === "Split column" ? "Delimiter" : step.op === "Merge columns" ? "Separator" : "Value"}
            <input value={step.value} onChange={e => edit({ value: e.target.value })} /></label>
        )}
        {step.op === "Replace value" && <label>Replacement<input value={step.replacement} onChange={e => edit({ replacement: e.target.value })} /></label>}
        {step.op === "Merge columns" && <label>Second column<select value={step.replacement} onChange={e => edit({ replacement: e.target.value })}>{data.columns.map(c => <option key={c.name}>{c.name}</option>)}</select></label>}
        {step.op === "Fuzzy duplicate merge" && <><label>Minimum similarity<input type="number" min="0.01" max="1" step=".01" value={step.threshold??.9} onChange={e=>{setPairs([]);edit({threshold:Number(e.target.value),selectedRow:undefined});}}/></label>
          <button onClick={()=>void action(async()=>setPairs(await (await import("@/lib/data/cleaning")).fuzzyCandidates(data,step.column,step.threshold??.9)))}>Detect candidate pairs</button>
          <p>First 400 records · up to 100 matching pairs. Choose an anchor to review all sample records above its threshold.</p>
          {pairs.map(p=><div key={p.a+"-"+p.b}><button onClick={()=>edit({selectedRow:p.a})}>{p.a}. {p.left}</button> ↔ <button onClick={()=>edit({selectedRow:p.b})}>{p.b}. {p.right}</button> {p.score.toFixed(3)}</div>)}
          <label>Resolve group around row {step.selectedRow??"—"}<select value={step.duplicateAction??"keep first"} onChange={e=>edit({duplicateAction:e.target.value as Step["duplicateAction"]})}>{["keep first","keep last","keep selected","remove selected","merge"].map(v=><option key={v}>{v}</option>)}</select></label></>}
        {["Forward fill", "Backward fill", "Conditional replacement"].includes(step.op) && <label>{step.op === "Conditional replacement" ? "Condition column" : "Order by (ties use remaining columns)"}<select aria-label={step.op === "Conditional replacement" ? "Condition column" : "Order by (ties use remaining columns)"} value={step.orderBy ?? ""} onChange={e => edit({ orderBy: e.target.value })}><option value="">Choose column</option>{data.columns.map(c => <option key={c.name}>{c.name}</option>)}</select></label>}
        {["Conditional replacement", "Remove unwanted characters", "Regex replace", "Standardize date", "Pseudonymize"].includes(step.op) && <label>{({"Conditional replacement":"When value equals","Remove unwanted characters":"Characters to remove","Regex replace":"Pattern","Standardize date":"Input date format (e.g. %d/%m/%Y)","Pseudonymize":"Private salt"})[step.op as string]}<input value={step.value} onChange={e => edit({ value: e.target.value })} /></label>}
        {["Regex replace", "Conditional replacement", "Replace outliers"].includes(step.op) && <label>Replacement<input value={step.replacement} onChange={e => edit({ replacement: e.target.value })} /></label>}
        {["Normalize number", "Normalize percentage", "Normalize currency"].includes(step.op) && <label>Numeric locale<select value={step.locale ?? "decimal-dot"} onChange={e => edit({locale:e.target.value as Step["locale"]})}><option value="decimal-dot">1,234.56</option><option value="decimal-comma">1.234,56</option></select></label>}
        {step.op.toLowerCase().includes("outliers") && <><label>Flagging method<select value={step.method ?? "iqr"} onChange={e => edit({ method: e.target.value as Step["method"], threshold: undefined })}><option value="iqr">Outside quartiles ± threshold × IQR</option><option value="zscore">Distance from mean in standard deviations</option></select></label><label>Threshold<input type="number" min="0.01" step="any" value={step.threshold ?? (step.method === "zscore" ? 3 : 1.5)} onChange={e => edit({threshold: Number(e.target.value)})} /></label></>}
        {["Mask column","Partial mask","Pseudonymize"].includes(step.op) && <p>Original versions retain sensitive values. Linked records and remaining fields can still identify people.</p>}
        <button onClick={() => void inspect()}>Preview changes</button>
      </fieldset>
      {preview && <>
        <p>{preview.affected} affected rows · {preview.expected} expected rows · {data.rowCount-preview.expected} deleted · {Math.max(0,preview.affected-(data.rowCount-preview.expected))} modified · {step.op}{step.op === "Rename column" && " · " + step.column + " → " + step.value}</p>
        <div className="ws-grid-scroll"><table><thead><tr><th>Before</th><th>After</th></tr></thead><tbody>{preview.rows.map(([before, after], i) => <tr key={i}><td>{before}</td><td>{after}</td></tr>)}</tbody></table></div>
        {preview.expected===0&&<p role="status">This change removes every row. The original version stays in history.</p>}
        <details><summary>Transformation SQL</summary><code>{preview.sql}</code></details>
        <button className="ws-primary" disabled={!!busy || step.op === "Inspect outliers"} onClick={apply}>Apply cleaned version</button>
      </>}
      {busy && <p role="status">{busy}</p>}{error && <p className="ws-data-error" role="alert">{error}</p>}
    </section>

    <section className="ws-panel ws-data">
      <h2>Cleaning history</h2>
      {history.map((d, i) => <p key={d.id}>{i}. {d.step ? d.step.label + " · " + d.step.affected + " affected rows" : "Original · " + d.name} {d.id !== data.id && <button disabled={!!busy} onClick={() => void select(d.id)}>Restore version {i}</button>}</p>)}
      <fieldset disabled={!!busy}>
        <button disabled={!data.parentId} onClick={() => data.parentId && void select(data.parentId)}>Undo</button>
        {next.length ? next.map(d => <button key={d.id} onClick={() => void select(d.id)}>Redo{next.length > 1 && " · " + d.step?.label}</button>) : <button disabled>Redo</button>}
      </fieldset>
    </section>
    <section className="ws-panel ws-data"><fieldset disabled={!!busy}><legend>Bulk cleaning and recipes</legend>
      <label>Recipe name<input value={recipeName} onChange={e=>setRecipeName(e.target.value)}/></label>
      <label>Apply current operation to columns<select multiple value={bulkCols} onChange={e=>setBulkCols(Array.from(e.target.selectedOptions,o=>o.value))}>{data.columns.map(c=><option key={c.name}>{c.name}</option>)}</select></label>
      <button onClick={()=>{setBatch([...batch,...(bulkCols.length?bulkCols:[step.column]).map(column=>({...step,column}))]);setBatchPreview(undefined);}}>Queue current operation</button>
      {batch.map((s,i)=><p key={i}>{i+1}. {s.op} · {s.column} <button onClick={()=>{setBatch(batch.filter((_,j)=>i!==j));setBatchPreview(undefined);}}>Remove step {i+1}</button></p>)}
      <button disabled={!batch.length||!recipeName.trim()} onClick={()=>void action(()=>updateProject(p=>({cleaningRecipes:[...(p.cleaningRecipes??[]),{id:crypto.randomUUID(),name:recipeName.trim(),steps:batch,createdAt:Date.now()}]})))}>Save cleaning recipe</button>
      {project?.cleaningRecipes?.map(r=><button key={r.id} onClick={()=>{setBatch(r.steps.filter(s=>operations.includes(s.op as Operation)) as Step[]);setBatchPreview(undefined);}}>Load {r.name}</button>)}
      <button disabled={!batch.length} onClick={()=>void action(async()=>setBatchPreview(await runBatch(false)))}>Preview recipe</button>
      {batchPreview&&<><p>{data.rowCount} input rows · {batchPreview.count} expected rows · {data.rowCount-batchPreview.count} deleted. Review the output before applying. Each operation can affect the same row.</p>{batchPreview.notes.map((note,i)=><p key={i}>{note}</p>)}<ResultTable result={batchPreview}/><button onClick={()=>void action(async()=>{const checked=await runBatch(true);const out=checked.output!;await save({...out.dataset,name:recipeName||"Cleaned data",parentId:data.id,rootOriginalId:history[0].id,dependsOn:[data.id],qualityRules:data.qualityRules,step:{label:(recipeName||"Cleaning recipe")+" (per-step counts)",at:Date.now(),affected:checked.changes.reduce((a,b)=>a+b,0)},transformStep:{id:crypto.randomUUID(),kind:"cleaning",datasetId:data.id,label:recipeName,createdAt:Date.now(),params:{steps:batch.map(cleaning=>({...newTransform(data),action:"Clean",cleaning}))}}},out.file);})}>Confirm recipe</button></>}
    </fieldset></section>
    <Link className="ws-primary" href="/workspace/transform-data">Continue to Transformation</Link>
  </div>;
}
