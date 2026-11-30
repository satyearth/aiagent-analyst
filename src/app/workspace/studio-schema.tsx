"use client";

import {useState} from "react";
import {identifier} from "@/lib/data/engine";
import {statistics,type Result} from "@/lib/data/analytics";
import {emptyModel,validateModel} from "@/lib/data/modeling";
import type {Dataset,Project} from "@/lib/data/catalog";
import {ResultTable} from "./chart";

export function StudioSchema({entry,alias,datasets,project,tables,insert,open}:{
  entry:Dataset;alias:string;datasets:Dataset[];project?:Project;tables:Map<string,Dataset>;insert:(value:string)=>void;open:(query:string)=>void;
}){
  const [field,setField]=useState(entry.columns[0]?.name??""),[result,setResult]=useState<Result>(),[message,setMessage]=useState("");
  const model=project?.model??emptyModel;
  const edges=model.relationships.filter(r=>r.active&&(r.fromDatasetId===entry.id||r.toDatasetId===entry.id));
  const names=entry.columns.map(col=>col.name);
  const safeTable=identifier(alias);
  async function profile(){
    setMessage("");
    try{setResult(await statistics(entry,field,field,[]));}
    catch(e){setMessage(String(e));}
  }
  function join(){
    const edge=edges[0];
    const forward=edge?.fromDatasetId===entry.id;
    const other=datasets.find(d=>d.id===(forward?edge?.toDatasetId:edge?.fromDatasetId));
    const issues=validateModel(model,datasets);
    if(!edge||!other||issues.length){setMessage(issues.join(" ")||"No active relationship.");return;}
    const lookup=[...tables].find(([name,data])=>name!=="dataset"&&data.id===other.id)?.[0];
    if(!lookup){setMessage("The related table is outside this project.");return;}
    const a=forward?edge.fromColumns:edge.toColumns,b=forward?edge.toColumns:edge.fromColumns;
    open(`SELECT a.*, b.* FROM ${safeTable} a LEFT JOIN ${identifier(lookup)} b ON ${a.map((c,i)=>"a."+identifier(c)+" = b."+identifier(b[i])).join(" AND ")} LIMIT 25`);
    setMessage("Check key uniqueness if the relationship changed since validation.");
  }
  return <details><summary>Table actions and metadata</summary>
    <fieldset><label>Column<select value={field} onChange={e=>{setField(e.target.value);setResult(undefined);}}>{names.map(name=><option key={name}>{name}</option>)}</select></label>
      <button disabled={!field} onClick={()=>insert(identifier(field))}>Insert column</button>
      <button onClick={()=>void navigator.clipboard.writeText(safeTable).then(()=>setMessage("Copied table name.")).catch(e=>setMessage(String(e)))}>Copy table</button>
      <button disabled={!field} onClick={()=>void navigator.clipboard.writeText(identifier(field)).then(()=>setMessage("Copied column name.")).catch(e=>setMessage(String(e)))}>Copy column</button>
      <button disabled={!field} onClick={()=>void profile()}>Column statistics</button>
      <button disabled={!field} onClick={()=>open(`SELECT ${identifier(field)}, COUNT(*) AS rows FROM ${safeTable} GROUP BY 1 ORDER BY rows DESC LIMIT 25`)}>Generate grouped query</button>
      {edges.length>0&&<button onClick={join}>Generate JOIN example</button>}
    </fieldset>
    {edges.map(edge=><p key={edge.id}>{edge.fromColumns.join(", ")} → {edge.toColumns.join(", ")} · {edge.cardinality} · {edge.direction}</p>)}
    {entry.cachedProfile?.primaryKeyCandidates?.length?<p>Profiled unique key candidates · {entry.cachedProfile.primaryKeyCandidates.join(", ")}</p>:null}
    {model.measures.filter(m=>m.datasetId===entry.id).map(m=><p key={m.id}>{m.name} · <code>{m.expression}</code></p>)}
    {message&&<p role="status">{message}</p>}{result&&<ResultTable result={result}/>}
  </details>;
}
