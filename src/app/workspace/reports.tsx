"use client";
import Link from "next/link";
import {useEffect,useState,useRef} from "react";
import {useDatasets} from "./datasets";
import {editDataset,readDataset,type Dataset} from "@/lib/data/catalog";
import {capture,freshReport,type Report,type Section} from "@/lib/data/reports";
import {download} from "@/lib/data/download";
import {Chart} from "./chart";
import {ExportControls} from "./export-controls";

export function Reports(){const {active}=useDatasets();return <><h1>Reports</h1>{active?<Editor key={active.id} data={active}/>:<Link href="/workspace/import-data">Import a dataset to create reports</Link>}</>;}
function Editor({data}:{data:Dataset}){
 const {datasets}=useDatasets(),[saved,setSaved]=useState<Report[]>([]),[report,setReport]=useState(()=>freshReport(data)),[dirty,setDirty]=useState(false);
 const [record,setRecord]=useState<Dataset>(),[source,setSource]=useState("Dataset summary"),[preview,setPreview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const abort=useRef<AbortController|null>(null);
 useEffect(()=>{let live=true;readDataset(data.id).then(d=>{if(live&&d){setRecord(d);setSaved(d.reports??[]);if(d.reports?.length)setReport(d.reports[d.reports.length-1]);}}).catch(e=>{if(live)setError(String(e));});return ()=>{live=false;abort.current?.abort();};},[data.id]);
 function change(r:Report){setReport(r);setDirty(true);}
 function section(id:string,patch:Partial<Section>){change({...report,sections:report.sections.map(s=>s.id===id?{...s,...patch}:s)});}
 function move(i:number,delta:number){const arr=report.sections.slice();[arr[i],arr[i+delta]]=[arr[i+delta],arr[i]];change({...report,sections:arr});}
 function open(r:Report){if(!dirty||confirm("Discard unsaved report edits?")){setReport(r);setDirty(false);}}
 async function save(){try{if(!report.title.trim())throw new Error("Enter a report title.");
   const d=await editDataset(data.id,r=>({reports:[...(r.reports??[]).filter(x=>x.id!==report.id),report]}));setSaved(d.reports!);setDirty(false);setError("");}catch(e){setError(String(e));}}
 async function add(){setError("");setBusy(true);const c=new AbortController();abort.current=c;try{const s=await capture(data,datasets,source,c.signal);change({...report,sections:[...report.sections,s]});}catch(e){setError(String(e));}finally{setBusy(false);}}
 async function downloadPdf(){setError("");setBusy(true);try{const {exportReportPdf}=await import("@/lib/data/pdf");const blob=await exportReportPdf(data,report);download(blob,(report.title.trim()||data.name.replace(/\.[^.]+$/,""))+".pdf");}catch(e){setError(String(e));}finally{setBusy(false);}}
 return <div className="ws-controls"><fieldset className="ws-no-print" disabled={busy||!record}><legend>{data.name}</legend>
 <label>Saved reports<select value={saved.some(r=>r.id===report.id)?report.id:""} onChange={e=>{const r=saved.find(r=>r.id===e.target.value);if(r)open(r);}}><option value="">Draft</option>{saved.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</select></label>
 <button onClick={()=>open(freshReport(data))}>New report</button><button onClick={save}>Save report</button>
 <button onClick={()=>setPreview(!preview)}>{preview?"Edit report":"Print preview"}</button><button onClick={downloadPdf}>Download PDF</button><button onClick={()=>window.print()}>Print / Save PDF</button>{dirty&&<span>Unsaved edits</span>}</fieldset>
 {!preview&&<ExportControls data={data}/>}
 {!preview&&<fieldset className="ws-no-print" disabled={busy||!record}><legend>Report settings</legend>
 <label>Report title<input value={report.title} onChange={e=>change({...report,title:e.target.value})}/></label>
 <label>Description<input value={report.description} onChange={e=>change({...report,description:e.target.value})}/></label>
 <label>Layout<select value={report.layout} onChange={e=>change({...report,layout:e.target.value as Report["layout"]})}><option value="single">Single column</option><option value="columns">Two columns</option></select></label>
 <label>Section source<select aria-label="Section source" value={source} onChange={e=>setSource(e.target.value)}>{["Dataset summary","KPI","Recommended chart","Data table","Cleaning summary","Analytical findings"].map(v=><option key={v}>{v}</option>)}
 {record?.queries?.saved.map(q=><option key={q.id} value={"query:"+q.id}>Query · {q.name}</option>)}{record?.boards?.items.flatMap(b=>b.widgets.map(w=><option key={w.id} value={"widget:"+w.id}>{b.name} · {w.title||w.mapping.kind}</option>))}</select></label>
 <button onClick={add}>Add section</button></fieldset>}
 {busy&&<p role="status">Preparing section… <button onClick={()=>abort.current?.abort()}>Cancel</button></p>}{error&&<p role="alert">{error}</p>}
 <article className="ws-report"><header><small>{data.name}</small><h2>{report.title}</h2><p>{report.description}</p></header>
 <div className="ws-report-sections" data-layout={report.layout}>{report.sections.map((s,i)=><section key={s.id}><h3>{s.title}</h3><p>{s.text}</p>
 {s.result&&<Chart kind={s.kind} result={s.result} color={s.color} labels={s.labels}/>}
 {!preview&&<details className="ws-no-print"><summary>Edit section</summary><fieldset disabled={busy}><label>Section title<input value={s.title} onChange={e=>section(s.id,{title:e.target.value})}/></label><label>Section text<textarea value={s.text} onChange={e=>section(s.id,{text:e.target.value})}/></label>
 <button disabled={!i} onClick={()=>move(i,-1)}>Move up</button><button disabled={i===report.sections.length-1} onClick={()=>move(i,1)}>Move down</button><button onClick={()=>change({...report,sections:report.sections.filter(x=>x.id!==s.id)})}>Remove section</button></fieldset></details>}</section>)}</div></article></div>;
}
