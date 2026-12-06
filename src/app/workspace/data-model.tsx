"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useDatasets } from "./datasets";
import { ResultTable } from "./chart";
import { dateTable, emptyModel, inspectRelationship, queryModel, suggestRelationships, validateModel } from "@/lib/data/modeling";
import type { DataModel, ModelRelationship } from "@/lib/data/types";
import type { Result } from "@/lib/data/analytics";
import { fieldTypeLabel } from "./field-label";
import { ImportState } from "./workspace-state";

export function DataModelView(){
  const {project}=useDatasets();
  return <>
    <header className="ws-page-head">
      <div>
        <h1>Data Model</h1>
        <p>Connect tables through shared columns so you can analyze them together.</p>
        <nav className="ws-quick-nav" aria-label="Next workspace modules">
          <Link href="/workspace/import-data">Add table</Link>
          <Link href="/workspace/transform-data">Transform Data</Link>
          <Link href="/workspace/dashboard-builder">Dashboard Builder</Link>
        </nav>
      </div>
    </header>
    {project&&<ModelStudio key={project.id}/>}
  </>;
}
function ModelStudio(){
  const {project,datasets,updateProject,save}=useDatasets(), model=project?.model??emptyModel;
  const [leftId,leftChoice]=useState(""),[rightId,rightChoice]=useState("");
  const left=datasets.find(d=>d.id===leftId)??datasets[0],right=datasets.find(d=>d.id===rightId)??datasets[1]??left;
  const [ak,setA]=useState(""),[bk,setB]=useState(""),[zoom,setZoom]=useState(1);
  const [inspection,setInspection]=useState<Awaited<ReturnType<typeof inspectRelationship>>>();
  const [error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const [start,setStart]=useState("2026-01-01"),[end,setEnd]=useState("2026-12-31");
  const [name,setName]=useState("Row count"),[expr,setExpr]=useState("COUNT(*)"),[measureId,setMeasure]=useState(""),[group,setGroup]=useState("");
  const [filterId,setFilterId]=useState(""),[filterField,setFilterField]=useState(""),[filterValue,setFilterValue]=useState("");
  const filtered=datasets.find(d=>d.id===filterId);
  const [result,setResult]=useState<Result>();
  const [drag,setDrag]=useState<{id:string;x:number;y:number}>();
  const pointer=useRef<{id:string;x:number;y:number;originX:number;originY:number}>(undefined);
  const port=useRef<HTMLDivElement>(null);
  const patch=(fn:(m:DataModel)=>Partial<DataModel>)=>updateProject(p=>({model:{...(p.model??emptyModel),...fn(p.model??emptyModel)}}));
  async function task(fn:()=>Promise<unknown>){setBusy(true);setError("");try{await fn();}catch(e){setError(String(e));}finally{setBusy(false);}}
  if(!left)return <ImportState module="data-model" message="Import tables to define relationships and reusable measures." action="Import tables" />;
  const position=(i:number)=>drag?.id===datasets[i].id?drag:model.positions[datasets[i].id]??{x:20+i%3*245,y:20+Math.floor(i/3)*225};
  const a=(ak||left.columns[0].name).split("\n"),b=(bk||right.columns[0].name).split("\n");
  const sample=suggestRelationships(datasets), measure=model.measures.find(m=>m.id===measureId)??model.measures[0];
  const tables=(label:string,value:string,change:(id:string)=>void)=><select aria-label={label} value={value} onChange={e=>{change(e.target.value);setInspection(undefined);setResult(undefined);}}>{datasets.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>;
  return <div className="ws-controls"><fieldset disabled={busy}><legend>Relationship canvas</legend>
    <div className="ws-bar" style={{ width: "100%", padding: "0 0 10px", marginBottom: 4 }}>
      <div className="ws-bar-group">
        <button className="ws-tool" onClick={()=>setZoom(Math.max(.4,zoom-.2))}>Zoom out</button>
        <span className="ws-badge">{Math.round(zoom*100)}%</span>
        <button className="ws-tool" onClick={()=>setZoom(Math.min(2,zoom+.2))}>Zoom in</button>
        <button className="ws-tool" onClick={()=>void task(()=>patch(()=>({positions:{}})))}>Auto-arrange</button>
      </div>
      <Link className="ws-tool" href="/workspace/import-data">Add table</Link>
    </div>
    <div ref={port} tabIndex={0} role="region" aria-label="Relationship diagram" className="ws-model-port" onPointerDown={e=>{if(e.target!==e.currentTarget&&!(e.target as Element).classList.contains("ws-model-plane"))return;e.currentTarget.setPointerCapture(e.pointerId);pointer.current={id:"pan",x:e.clientX,y:e.clientY,originX:e.currentTarget.scrollLeft,originY:e.currentTarget.scrollTop};}}
     onPointerMove={e=>{const p=pointer.current;if(!p)return;if(p.id==="pan"){e.currentTarget.scrollTo(p.originX+p.x-e.clientX,p.originY+p.y-e.clientY);}else setDrag({id:p.id,x:Math.max(0,Math.round(p.originX+(e.clientX-p.x)/zoom)),y:Math.max(0,Math.round(p.originY+(e.clientY-p.y)/zoom))});}}
     onPointerUp={()=>{pointer.current=undefined;if(drag){const {id,x,y}=drag;void task(()=>patch(m=>({positions:{...m.positions,[id]:{x,y}}})));setDrag(undefined);}}} onPointerCancel={()=>{pointer.current=undefined;setDrag(undefined);}}>
      <div style={{width:Math.max(760,...datasets.map((_,i)=>position(i).x+240))*zoom,height:Math.max(450,...datasets.map((_,i)=>position(i).y+220))*zoom}}>
      <div className="ws-model-plane" style={{transform:"scale("+zoom+")",width:"calc(100% / "+zoom+")",height:"calc(100% / "+zoom+")"}}>
        <svg aria-label="Relationship connectors">{model.relationships.map(r=>{
          const i=datasets.findIndex(d=>d.id===r.fromDatasetId),j=datasets.findIndex(d=>d.id===r.toDatasetId);if(i<0||j<0)return null;
          const a=position(i),b=position(j),x=a.x+106,y=a.y+24,dx=b.x+106,dy=b.y+24;
          return <g key={r.id}><line x1={x} y1={y} x2={dx} y2={dy} stroke="currentColor" strokeWidth="2" strokeDasharray={r.active?undefined:"4 4"}/><text x={(x+dx)/2} y={(y+dy)/2-3} fill="currentColor">{r.cardinality}</text></g>;})}</svg>
        {datasets.map((d,i)=>{const pos=position(i);return <article key={d.id} style={{left:pos.x,top:pos.y}}>
          <button aria-label={"Move "+d.name} title="Drag or use the arrow keys to move the table." onKeyDown={event=>{
            const delta: Record<string, [number, number]>={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
            const shift=delta[event.key];if(!shift)return;
            event.preventDefault();
            const scale=event.shiftKey?4:1;
            void patch(m=>{
              const current=m.positions[d.id]??pos;
              return {positions:{...m.positions,[d.id]:{x:Math.max(0,current.x+shift[0]*scale),y:Math.max(0,current.y+shift[1]*scale)}}};
            }).catch(e=>setError(String(e)));
          }} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);pointer.current={id:d.id,x:e.clientX,y:e.clientY,originX:pos.x,originY:pos.y};}}>{d.name}</button>
          <p>{model.roles[d.id] && model.roles[d.id]!=="auto" ? model.roles[d.id] : model.relationships.some(r=>r.active && (r.fromDatasetId===d.id && r.cardinality.startsWith("N:") || r.toDatasetId===d.id && r.cardinality.endsWith(":N"))) ? "Fact" : model.relationships.some(r=>r.active && (r.fromDatasetId===d.id || r.toDatasetId===d.id)) ? "Dimension" : "Unclassified"}</p>
          <label>Role<select value={model.roles[d.id]??"auto"} onChange={e=>{const v=e.target.value as DataModel["roles"][string];void task(()=>patch(m=>({roles:{...m.roles,[d.id]:v}})));}}>
          {["auto","fact","dimension","date"].map(role=><option key={role}>{role}</option>)}</select></label>
          {d.columns.map(c=>{const badges=model.relationships.flatMap(r=>{const f=r.fromDatasetId===d.id,t=r.toDatasetId===d.id;if(!(f&&r.fromColumns.includes(c.name)||t&&r.toColumns.includes(c.name)))return [];return [(f?r.cardinality[0]:r.cardinality[2])==="1"?"PK":"FK"];});return <div key={c.name}>{c.name} <small title={c.type}>{[...new Set(badges)].join(" / ")||fieldTypeLabel(c.type)}</small></div>;})}
        </article>;})}
      </div></div></div>
  </fieldset>
  <fieldset disabled={busy}><legend>Relationships</legend>
    <details><summary>Suggested matching keys ({sample.length})</summary>{sample.map(s=><button key={s.left.id+s.right.id+s.key} onClick={()=>{leftChoice(s.left.id);rightChoice(s.right.id);setA(s.key);setB(s.key);setInspection(undefined);}}>Review {s.left.name} / {s.right.name} · {s.key}</button>)}</details>
    <label>Left table{tables("Left table",left.id,id=>{leftChoice(id);setA("");})}</label><label>Left keys (one per line)<textarea aria-label="Left keys (one per line)" value={a.join("\n")} onChange={e=>{setA(e.target.value);setInspection(undefined);}}/></label>
    <label>Right table{tables("Right table",right.id,id=>{rightChoice(id);setB("");setGroup("");})}</label><label>Right keys (one per line)<textarea aria-label="Right keys (one per line)" value={b.join("\n")} onChange={e=>{setB(e.target.value);setInspection(undefined);}}/></label>
    <button onClick={()=>void task(async()=>setInspection(await inspectRelationship(left,right,a,b)))}>Inspect relationship</button>
    {inspection&&<><p>{inspection.cardinality} · Left / right duplicates {inspection.left.duplicates} / {inspection.right.duplicates}, null keys {inspection.left.nulls} / {inspection.right.nulls}, orphans {inspection.left.orphans} / {inspection.right.orphans}</p>
    <button onClick={()=>void task(async()=>{await patch(m=>({relationships:[...m.relationships,{id:crypto.randomUUID(),fromDatasetId:left.id,toDatasetId:right.id,fromColumns:a,toColumns:b,cardinality:inspection.cardinality,direction:"single",active:true}]}));setInspection(undefined);})}>Confirm relationship</button></>}
    {model.relationships.map(r=>{const edit=(change:Partial<ModelRelationship>)=>task(()=>patch(m=>({relationships:m.relationships.map(x=>x.id===r.id?{...x,...change}:x)})));return <div key={r.id}><label><input type="checkbox" checked={r.active} onChange={e=>void edit({active:e.target.checked})}/>{datasets.find(d=>d.id===r.fromDatasetId)?.name} ({r.fromColumns.join(", ")}) {r.cardinality} {datasets.find(d=>d.id===r.toDatasetId)?.name} ({r.toColumns.join(", ")})</label><label>Filter direction<select value={r.direction} onChange={e=>void edit({direction:e.target.value as ModelRelationship["direction"]})}><option value="single">Single</option><option value="both">Both</option></select></label><button onClick={()=>void task(()=>patch(m=>({relationships:m.relationships.filter(x=>x.id!==r.id)})))}>Remove relationship</button></div>;})}
    <button onClick={()=>void task(async()=>{const issues=validateModel(model,datasets);for(const r of model.relationships.filter(r=>r.active)){const l=datasets.find(d=>d.id===r.fromDatasetId),t=datasets.find(d=>d.id===r.toDatasetId);if(l&&t){const s=await inspectRelationship(l,t,r.fromColumns,r.toColumns);if(s.cardinality!==r.cardinality)issues.push("Cardinality changed: "+l.name+" / "+t.name);if(s.left.orphans||s.right.orphans)issues.push("Unmatched keys: "+l.name+" / "+t.name);}}setMessage(issues.join(" · ")||"Model validated.");})}>Validate model</button>{message&&<p role="status">{message}</p>}
  </fieldset>
  <fieldset disabled={busy}><legend>Date table</legend><label>Start<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>End<input type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label><button onClick={()=>void task(async()=>{const {dataset,file}=await dateTable(start,end);await save(dataset,file);await patch(m=>({roles:{...m.roles,[dataset.id]:"date"}}));})}>Generate date table</button></fieldset>
  <fieldset disabled={busy}><legend>Model measures</legend><label>Measure on {left.name}<input value={name} onChange={e=>setName(e.target.value)}/></label><label>Aggregate expression<input value={expr} onChange={e=>setExpr(e.target.value)}/></label>
    <button onClick={()=>void task(async()=>{const m={id:crypto.randomUUID(),datasetId:left.id,name,expression:expr};await queryModel(emptyModel,[left],m,left,left.columns[0].name);await patch(s=>({measures:[...s.measures,m]}));setMeasure(m.id);})}>Save measure</button>
    {measure&&<><label>Measure<select aria-label="Measure" value={measure.id} onChange={e=>setMeasure(e.target.value)}>{model.measures.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label>Group by {right.name}<select aria-label={"Group by "+right.name} value={group||right.columns[0].name} onChange={e=>setGroup(e.target.value)}>{right.columns.map(c=><option key={c.name}>{c.name}</option>)}</select></label><label>Filter table<select aria-label="Filter table" value={filterId} onChange={e=>{setFilterId(e.target.value);setFilterField("");}}><option value="">All records</option>{datasets.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>{filtered&&<><label>Filter field<select aria-label="Filter field" value={filterField||filtered.columns[0].name} onChange={e=>setFilterField(e.target.value)}>{filtered.columns.map(c=><option key={c.name}>{c.name}</option>)}</select></label><label>Matching value<input value={filterValue} onChange={e=>setFilterValue(e.target.value)}/></label></>}<button onClick={()=>void task(async()=>setResult(await queryModel(model,datasets,measure,right,group||right.columns[0].name,filtered?{datasetId:filtered.id,field:filterField||filtered.columns[0].name,value:filterValue}:undefined)))}>Run model query</button></>}
    {result&&<ResultTable result={result}/>}
  </fieldset>{error&&<p role="alert">{error}</p>}</div>;
}
