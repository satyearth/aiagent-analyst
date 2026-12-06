"use client";

import { ImportState } from "./workspace-state";
import Link from "next/link";
import { useState } from "react";
import { useDatasets } from "./datasets";
import { ResultTable } from "./chart";
import { actions, newTransform, recipeSchema, runPipeline, type Transform } from "@/lib/data/pipeline";
import { editDataset, replaceDatasetFile, type Dataset } from "@/lib/data/catalog";
import { discard, identifier } from "@/lib/data/engine";
import { download } from "@/lib/data/download";
import { castTypes } from "@/lib/data/cleaning-options";

const functions = (a:string,b:string) => ({
  Add:a+" + "+b, Ratio:a+" / NULLIF("+b+", 0)", Conditional:"IF("+a+" > 0, 'Positive', 'Other')",
  Case:"CASE WHEN "+a+" IS NULL THEN 'Missing' ELSE 'Present' END", Upper:"UPPER("+a+")", Null:"COALESCE("+a+", 0)",
  Round:"ROUND("+a+", 2)", Absolute:"ABS("+a+")", Year:"YEAR("+a+")",
  Rank:"RANK() OVER (ORDER BY "+a+" DESC)", "Dense rank":"DENSE_RANK() OVER (ORDER BY "+a+" DESC)",
  "Running total":"SUM("+a+") OVER (ORDER BY "+b+" ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)",
  "Moving average":"AVG("+a+") OVER (ORDER BY "+b+" ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)",
  Growth:"("+a+" / NULLIF(LAG("+a+") OVER (ORDER BY "+b+"), 0) - 1) * 100",
  "Age / tenure":"DATE_DIFF('year', "+a+", "+b+")","Date difference":"DATE_DIFF('day', "+a+", "+b+")",
});
export function TransformData(){
  const {active}=useDatasets();
  return <>
    <header className="ws-page-head">
      <div>
        <h1>Transform Data</h1>
        <p>Compose reproducible multi-step pipelines, joins, appends, and calculated columns locally in DuckDB.</p>
        <nav className="ws-quick-nav" aria-label="Next workspace modules">
          <Link href="/workspace/import-data">Add data</Link>
          <Link href="/workspace/data-model">Relationships</Link>
        </nav>
      </div>
    </header>
    {active?<Studio key={active.id+active.storageKey} active={active}/>:<ImportState module="transform-data" message="Import a dataset to build and preview a transformation recipe." />}
  </>;
}
function Studio({active}:{active:Dataset}){
  const {datasets,project,save,refreshAll,updateProject}=useDatasets();
  const [rootId,rootChoice]=useState(active.id);
  const root=datasets.find(d=>d.id===rootId)??active;
  const [steps,setSteps]=useState<Transform[]>([newTransform(root)]), [index,setIndex]=useState(0);
  const [name,setName]=useState(active.name+" pipeline"), [search,setSearch]=useState("");
  const [previewInputs,setPreviewInputs]=useState<Dataset[]>([]);
  const [target,setTarget]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [preview,setPreview]=useState<Awaited<ReturnType<typeof runPipeline>>>();
  const step=steps[index], cols=root.columns.map(c=>c.name);
  const library=functions(identifier(step.field),identifier(step.second));
  function reset(){setPreview(undefined);setError("");}
  function edit(p:Partial<Transform>){reset();setSteps(steps.map((s,i)=>i===index?{...s,...p}:s));}
  function move(delta:number){const list=[...steps];[list[index],list[index+delta]]=[list[index+delta],list[index]];setSteps(list);setIndex(index+delta);reset();}
  function load(raw:unknown){const list=recipeSchema.parse(raw);setSteps(list);setIndex(0);reset();}
  async function task(work:()=>Promise<void>){setBusy(true);setError("");try{await work();}catch(e){setError(String(e));}finally{setBusy(false);}}
  const deps=Array.from(new Set([root.id,...steps.flatMap(s=>s.sources)]));
  function depends(id:string,wanted:string,seen=new Set<string>()):boolean{
    if(id===wanted)return true;
    if(seen.has(id))return false;
    seen.add(id);const d=datasets.find(x=>x.id===id);
    return [...(d?.dependsOn??[]),...(d?.parentId?[d.parentId]:[])].some(k=>depends(k,wanted,seen));
  }
  const recorded=()=>steps.map(s=>({id:crypto.randomUUID(),kind:"transform" as const,label:s.action,createdAt:Date.now(),datasetId:root.id,params:{...s}}));
  async function execute(confirm=false){
    if(target && deps.some(d=>depends(d,target)))throw new Error("Refresh would create a dependency cycle.");
    if(confirm && previewInputs.some(d=>!datasets.some(r=>r.id===d.id && r.storageKey===d.storageKey)))throw new Error("A source changed. Preview the pipeline again.");
    if(target && active.transformStep && active.transformStep.datasetId!==root.id){
      const previous=datasets.find(d=>d.id===active.transformStep!.datasetId);
      if(!previous)throw new Error("The original pipeline source is missing.");
      const {checkSchemaCompatibility}=await import("@/lib/data/import-parsers");
      const check=checkSchemaCompatibility(previous.columns,root.columns);
      if(!check.compatible || check.typeChanges.length)throw new Error("Incompatible replacement source: "+[...check.missingColumns,...check.typeChanges.map(c=>c.name)].join(", "));
    }
    const result=await runPipeline(root,datasets,steps,confirm);
    if(!confirm){setPreviewInputs(datasets.filter(d=>deps.includes(d.id)||d.id===target));setPreview(result);return;}
    const out=result.output!;
    const params={dependsOn:deps,isDerived:true,rootOriginalId:root.rootOriginalId??root.id,transformStep:{...recorded()[0],params:{steps}}};
    try {
      if(target){
        await replaceDatasetFile(target,{...params,format:"parquet",columns:out.dataset.columns,rowCount:out.dataset.rowCount,fingerprint:out.dataset.fingerprint},out.file,previewInputs);
        await discard(target); await refreshAll();
      }else{
        const independent=steps.length===1 && steps[0].action==="Duplicate table";
        await save({...out.dataset,...(independent?{}:{...params,parentId:root.id}),name:name.trim()||"Pipeline output"},out.file);
      }
    }finally{if(target)await discard(out.dataset.id);}
    reset();
  }
  const selector=(label:string,key:"field"|"second")=><label>{label}<input list="transform-fields" value={step[key]} onChange={e=>edit({[key]:e.target.value})}/></label>;
  return <div className="ws-controls ws-transform-studio"><fieldset className="ws-transform-source" disabled={busy}><legend>Source and reusable pipelines</legend>
    <label>Pipeline source<select aria-label="Pipeline source" value={root.id} onChange={e=>{rootChoice(e.target.value);reset();}}>{datasets.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    {target&&<p>Choose an imported replacement source to check its schema and preview the refreshed output.</p>}
    <label>Output / recipe name<input value={name} onChange={e=>setName(e.target.value)}/></label>
    <button onClick={()=>void task(async()=>{if(!name.trim())throw new Error("Enter a name.");await editDataset(active.id,()=>({name:name.trim()}));await refreshAll();})}>Rename active dataset</button>
    <Link href="/workspace/import-data">Replace source file</Link>
    {active.dependsOn?.length ? <details><summary>Dependency lineage</summary><ul>{datasets.filter(d=>d.id!==active.id && depends(active.id,d.id)).map(d=><li key={d.id}>{d.name}</li>)}</ul></details>:null}
    {active.transformStep && <button onClick={()=>void task(async()=>{load(active.transformStep?.params.steps);rootChoice(active.transformStep!.datasetId);setTarget(active.id);})}>Refresh derived dataset</button>}
    <button onClick={()=>void task(async()=>{await runPipeline(root,datasets,steps);const recipe={id:crypto.randomUUID(),name,targetDatasetId:target,rootDatasetIds:deps,steps:recorded(),createdAt:Date.now(),updatedAt:Date.now()};await updateProject(p=>({pipelines:[...(p.pipelines??[]),recipe]}));})}>Save recipe as copy</button>
    {(project?.pipelines??[]).map(r=><button key={r.id} onClick={()=>{load(r.steps.map(s=>s.params));setName(r.name);setTarget("");}}>Load {r.name}</button>)}
    <button onClick={()=>download(new Blob([JSON.stringify(steps,null,2)],{type:"application/json"}),name+".json")}>Export recipe</button>
    <label>Import recipe<input type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];if(f)void task(async()=>{if(f.size>1e6)throw new Error("Recipe exceeds 1 MB.");load(JSON.parse(await f.text()));});}}/></label>
  </fieldset>
  <fieldset className="ws-transform-steps" disabled={busy}><legend>Transform and combine</legend>
    <div className="ws-step-toolbar"><nav className="ws-segmented" aria-label="Pipeline steps">{steps.map((s,i)=><button key={i} aria-pressed={i===index} onClick={()=>setIndex(i)}>{i+1}. {s.action}</button>)}</nav>
    <button onClick={()=>{setSteps([...steps,newTransform(root)]);setIndex(steps.length);reset();}}>Add step</button>
    <button disabled={!index} onClick={()=>move(-1)}>Move earlier</button><button disabled={index===steps.length-1} onClick={()=>move(1)}>Move later</button>
    <button disabled={steps.length===1} onClick={()=>{setSteps(steps.filter((_,i)=>i!==index));setIndex(Math.max(0,index-1));reset();}}>Remove step</button></div>
    <div className="ws-step-settings">
    <label>Action<select aria-label="Action" value={step.action} onChange={e=>edit({action:e.target.value as Transform["action"],...(e.target.value==="Cast"?{value:"DOUBLE"}:{})})}>{actions.filter(a=>a!=="Clean"||step.action==="Clean").map(a=><option key={a}>{a}</option>)}</select></label>
    <datalist id="transform-fields">{cols.map(n=><option key={n}>{n}</option>)}</datalist>
    {selector("Input field","field")}{selector("Second field / order","second")}
    <label>Output field<input value={step.name} onChange={e=>edit({name:e.target.value})}/></label>
    {step.action==="Clean" && step.cleaning && <p>{step.cleaning.op} · {step.cleaning.column}</p>}
    {step.action==="Clean" && step.cleaning && <fieldset><legend>Edit cleaning parameters</legend>{(["column","value","replacement","orderBy"] as const).map(key=><label key={key}>{key}<input value={step.cleaning?.[key]??""} onChange={e=>edit({cleaning:{...step.cleaning!,[key]:e.target.value}})}/></label>)}</fieldset>}
    {step.action==="Cast"?<label>Target type<select value={step.value} onChange={e=>edit({value:e.target.value})}><option value="">Choose type</option>{castTypes.map(t=><option key={t}>{t}</option>)}</select></label>:
    <label>Expression / parameter<input aria-label="Expression or parameter" value={step.value} onChange={e=>edit({value:e.target.value})}/></label>}
    {step.action==="Calculate" && <details><summary>Visual formula builder</summary><label>Search library<input value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {Object.entries(library).filter(([n])=>n.toLowerCase().includes(search.toLowerCase())).map(([n,v])=><button key={n} onClick={()=>edit({value:v})}>{n}</button>)}
      <p>Window formulas accept PARTITION BY fields before ORDER BY.</p></details>}
    <label>Ordered keys (one per line)<textarea value={step.keys.join("\n")} onChange={e=>edit({keys:e.target.value.split("\n")})}/></label>
    {["Join","Append"].includes(step.action)&&<fieldset><legend>Combine sources</legend>
      {datasets.filter(d=>d.id!==root.id).map(d=><label key={d.id}><input type="checkbox" checked={step.sources.includes(d.id)} onChange={e=>{
        const common=cols.find(c=>d.columns.some(f=>f.name===c));
        edit({sources:e.target.checked?[...step.sources,d.id]:step.sources.filter(k=>k!==d.id),...(common&&step.action==="Join"?{field:common,second:common}:{})});
      }}/>{d.name}</label>)}
      {step.action==="Join"?<><label>Join type<select value={step.join} onChange={e=>edit({join:e.target.value as Transform["join"]})}>{["Inner","Left","Right","Full","Left anti","Right anti","Lookup"].map(j=><option key={j}>{j}</option>)}</select></label>
      <label><input type="checkbox" checked={!!step.allowGrowth} onChange={e=>edit({allowGrowth:e.target.checked})}/>Allow duplicate keys on both sides</label></>:
      <label><input type="checkbox" checked={!!step.provenance} onChange={e=>edit({provenance:e.target.checked})}/>Include source file and sheet</label>}
      {step.sources.map(k=>{const d=datasets.find(d=>d.id===k);if(!d)return null;const join=step.action==="Join";return <details key={k}><summary>Map {d.name} columns</summary>{(join?(step.keys.length?step.keys:[step.field]):d.columns.map(c=>c.name)).map((c,i)=><label key={c}>{c}<input value={step.mapping?.[k]?.[c]??(join&&i===0?step.second:c)} onChange={e=>edit({mapping:{...step.mapping,[k]:{...step.mapping?.[k],[c]:e.target.value}}})}/></label>)}</details>;})}
    </fieldset>}
    </div>
    <div className="ws-step-review"><p>Preview the result before saving a new dataset. Your source stays available.</p>
    <button className="ws-primary" onClick={()=>void task(()=>execute())}>Preview pipeline</button>
    {preview&&<><p className="ws-badge ws-badge-ok" style={{ width: "fit-content" }}>{preview.count} output rows · {preview.columns.length} columns</p>{preview.notes.map((n,i)=><p key={i}>{n}</p>)}<ResultTable result={preview}/>
    <button className="ws-primary" onClick={()=>void task(()=>execute(true))}>{target?"Confirm refresh":"Confirm new dataset"}</button></>}
    </div>
  </fieldset>{error&&<p role="alert">{error}</p>}</div>;
}
