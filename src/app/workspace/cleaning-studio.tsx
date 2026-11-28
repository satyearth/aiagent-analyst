"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { useDatasets } from "./datasets";
import type { Dataset } from "@/lib/data/catalog";
import type { Operation, Step, profile, review } from "@/lib/data/cleaning";
import { operations, castTypes } from "@/lib/data/cleaning-options";

export function CleaningStudio() {
  const { active, ready } = useDatasets();
  return <><h1>Cleaning Studio</h1>{active ? <Studio key={active.id} data={active}/> :
    <section className="ws-empty ws-placeholder"><p>{ready ? "Choose a dataset to inspect its quality." : "Opening workspace…"}</p>
    <Link href="/workspace/import-data">Import dataset</Link></section>}</>;
}

function Studio({data}: {data: Dataset}) {
  const { datasets, save, select } = useDatasets();
  const [report,setReport] = useState<Awaited<ReturnType<typeof profile>>>();
  const [step,setStep] = useState<Step>({op:"Remove duplicates",column:data.columns[0].name,value:"",replacement:""});
  const [preview,setPreview] = useState<Awaited<ReturnType<typeof review>>>();
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  useEffect(() => {
    let live = true;
    import("@/lib/data/cleaning").then(engine => engine.profile(data)).then(r => { if(live) setReport(r); })
      .catch(e => { if(live) setError(String(e)); });
    return () => { live = false; };
  },[data]);
  function edit(change: Partial<Step>) {
    setPreview(undefined); setError("");
    setStep(s => ({...s,...change,...(change.op === "Convert type" ? {value:"DOUBLE"} : {})}));
  }
  async function inspect(candidate = step) {
    setBusy("Calculating preview…"); setError(""); setPreview(undefined);
    try { setPreview(await (await import("@/lib/data/cleaning")).review(data,candidate)); }
    catch(e) { setError(String(e)); }
    finally { setBusy(""); }
  }
  const history: Dataset[] = [data];
  while (history[0].parentId) {
    const parent = datasets.find(d => d.id === history[0].parentId);
    if (!parent) break;
    history.unshift(parent);
  }
  const next = datasets.filter(d => d.parentId === data.id).sort((a,b)=>(b.step?.at ?? 0)-(a.step?.at ?? 0));
  async function apply() {
    if (!preview) return;
    setBusy("Saving cleaned Parquet…"); setError("");
    const engine = await import("@/lib/data/engine");
    let draft: Dataset | undefined;
    try {
      const file = await (await import("@/lib/data/cleaning")).snapshot(data,step);
      draft = await engine.inspect(file);
      const label = step.op + (step.op === "Remove duplicates" ? "" : " · "+step.column) +
        (["Rename column","Convert type","Fill missing values","Replace value"].includes(step.op) ? " → "+(step.op === "Replace value" ? step.value+" → "+step.replacement : step.value) : "");
      await save({...draft,name:history[0].name+" · v"+history.length+" · "+step.op,parentId:data.id,
        step:{label,affected:preview.affected,at:Date.now()}},file);
    } catch(e) { if(draft) await engine.discard(draft.id); setError(String(e)); }
    finally { setBusy(""); }
  }
  const suggestions: Partial<Step>[] = [];
  if(report?.duplicates) suggestions.push({op:"Remove duplicates"});
  for(const c of report?.columns ?? []) {
    if(c.whitespace) suggestions.push({op:"Trim whitespace",column:c.name});
    if(c.absent) suggestions.push({op:"Drop missing rows",column:c.name});
  }
  return <div className="ws-controls"><section className="ws-panel ws-data"><h2>{data.name}</h2>
    {report ? <><p><strong>Quality score {report.score === null ? "unavailable" : report.score+"%"}</strong> · {report.duplicates} duplicate rows · {data.rowCount} rows</p>
      <details><summary>How the score is calculated</summary><p>Each cell receives four checks for missing values, surrounding whitespace, mixed types and IQR outliers. Each row receives one duplicate check. The score is the percentage of checks passed. Mixed types flag exceptions to a majority numeric, date or boolean pattern in text.</p></details>
      <div className="ws-grid-scroll"><table><thead><tr>{["Column","Type","Distinct","Missing","Whitespace","Mixed type","IQR outliers"].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{report.columns.map(c=><tr key={c.name}><th>{c.name}</th><td>{c.type}</td><td>{c.unique}</td><td>{c.absent}</td><td>{c.whitespace}</td><td>{c.inconsistent}{c.inconsistent>0 && " ("+c.expected+" expected)"}</td><td>{c.outliers}</td></tr>)}</tbody></table></div></> :
      !error && <p role="status">Profiling columns…</p>}
    {suggestions.length>0 && <fieldset disabled={!!busy}><legend>Suggested operations</legend>{suggestions.map(s=><button key={s.op+"-"+(s.column ?? "")} onClick={()=>{
      const candidate={...step,...s};setStep(candidate);void inspect(candidate);
    }}>Review {s.op}{s.column && " · "+s.column}</button>)}</fieldset>}
  </section><section className="ws-panel ws-data"><h2>Transform dataset</h2><fieldset disabled={!!busy}>
    <label>Operation<select aria-label="Operation" value={step.op} onChange={e=>edit({op:e.target.value as Operation})}>{operations.map(op=><option key={op}>{op}</option>)}</select></label>
    {step.op !== "Remove duplicates" && <label>Column<select aria-label="Column" value={step.column} onChange={e=>edit({column:e.target.value})}>{data.columns.map(c=><option key={c.name}>{c.name}</option>)}</select></label>}
    {step.op === "Convert type" ? <label>Target type<select aria-label="Target type" value={step.value} onChange={e=>edit({value:e.target.value})}>{castTypes.map(t=><option key={t}>{t}</option>)}</select></label> :
      ["Rename column","Replace value","Fill missing values"].includes(step.op) && <label>{step.op==="Rename column"?"New name":"Value"}<input value={step.value} onChange={e=>edit({value:e.target.value})}/></label>}
    {step.op==="Replace value" && <label>Replacement<input value={step.replacement} onChange={e=>edit({replacement:e.target.value})}/></label>}
    <button onClick={()=>void inspect()}>Preview changes</button></fieldset>
    {preview && <><p>{preview.affected} affected rows · {step.op}{step.op==="Rename column" && " · "+step.column+" → "+step.value}</p>
      <div className="ws-grid-scroll"><table><thead><tr><th>Before</th><th>After</th></tr></thead><tbody>{preview.rows.map(([before,after],i)=><tr key={i}><td>{before}</td><td>{after}</td></tr>)}</tbody></table></div>
      <details><summary>Transformation SQL</summary><code>{preview.sql}</code></details>
      <button className="ws-primary" disabled={!!busy} onClick={apply}>Apply cleaned version</button></>}
    {busy && <p role="status">{busy}</p>}{error && <p className="ws-data-error" role="alert">{error}</p>}</section>
    <section className="ws-panel ws-data"><h2>Cleaning history</h2>
    {history.map((d,i)=><p key={d.id}>{i}. {d.step ? d.step.label+" · "+d.step.affected+" affected rows" : "Original · "+d.name}</p>)}
    <fieldset disabled={!!busy}><button disabled={!data.parentId} onClick={()=>data.parentId && void select(data.parentId)}>Undo</button>
    {next.length ? next.map(d=><button key={d.id} onClick={()=>void select(d.id)}>Redo{next.length>1 && " · "+d.step?.label}</button>) : <button disabled>Redo</button>}</fieldset></section></div>;
}
