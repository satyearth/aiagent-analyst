"use client";
import {ExportControls} from "./export-controls";
import Link from "next/link";
import { useState,useRef,useEffect } from "react";
import { type Dataset,emptyBook,readQueries,updateQueries } from "@/lib/data/catalog";
import { execute } from "@/lib/data/sql-run";
import { compileSelect } from "@/lib/data/select";
import { identifier } from "@/lib/data/engine";
import type { Result } from "@/lib/data/analytics";
import { useDatasets } from "./datasets";
import { Chart,ResultTable } from "./chart";
import { Choice } from "./analytics";

export function SqlEditor(){const {active}=useDatasets();return <><h1>SQL Editor</h1>{active?<Editor key={active.id} data={active}/>:<Link href="/workspace/import-data">Import a dataset to query</Link>}</>;}
function Editor({data}:{data:Dataset}){
  const first=identifier(data.columns[0].name);
  const examples=["SELECT * FROM dataset LIMIT 25",`SELECT ${first}, COUNT(*) AS frequency FROM dataset GROUP BY ${first} ORDER BY frequency DESC LIMIT 20`,"SELECT COUNT(*) AS rows FROM dataset"];
  const [executed,setExecuted]=useState("");
  const [sql,setSql]=useState(examples[0]),[name,setName]=useState(""),[book,setBook]=useState(emptyBook);
  const [result,setResult]=useState<Result>(),[ms,setMs]=useState(0),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [visual,setVisual]=useState("table"),[x,setX]=useState("0"),[y,setY]=useState("1");
  const abort=useRef<AbortController|null>(null),highlight=useRef<HTMLPreElement>(null);
  useEffect(()=>{let live=true;readQueries(data.id).then(b=>{if(live)setBook(b);}).catch(e=>{if(live)setError(String(e));});
    return ()=>{live=false;abort.current?.abort();};},[data.id]);
  async function run(){
    if(abort.current)return;
    const controller=new AbortController();abort.current=controller;
    const timer=setTimeout(()=>controller.abort("Query exceeded 15 seconds."),15000);
    setBusy(true);setError("");setResult(undefined);
    try{
      const start=performance.now(),r=await execute(data,sql,controller.signal);
      setExecuted(sql);setMs(performance.now()-start);setResult(r);setVisual("table");setX("0");setY(r.columns.length>1?"1":"0");
      setBook(await updateQueries(data,b=>({...b,history:[sql,...b.history.filter(s=>s!==sql)].slice(0,30)})));
    }catch(e){setError(controller.signal.aborted?String(controller.signal.reason):String(e));}
    finally{clearTimeout(timer);abort.current=null;setBusy(false);}
  }
  async function save(){
    try{compileSelect(data,sql);const title=name.trim();if(!title)throw new Error("Enter a query name.");
      setBook(await updateQueries(data,b=>({...b,saved:[...b.saved.filter(q=>q.name!==title),{id:b.saved.find(q=>q.name===title)?.id??crypto.randomUUID(),name:title,sql}]})));
      setError("");
    }catch(e){setError(String(e));}
  }
  const pieces=sql.split(/('(?:''|[^'])*'|"(?:""|[^"])*"|\b(?:select|distinct|from|where|group|by|having|order|asc|desc|limit|as|and|or|null|sum|avg|count|median|min|max)\b)/gi);
  return <section className="ws-panel ws-data ws-controls"><h2>{data.name}</h2>
    <details><summary>Schema · dataset</summary><ul>{data.columns.map(c=><li key={c.name}>{c.name} · {c.type}</li>)}</ul></details>
    <fieldset><legend>Examples</legend>{examples.map((s,i)=><button key={s} onClick={()=>setSql(s)}>{["Preview rows","Group frequencies","Count rows"][i]}</button>)}</fieldset>
    <div className="ws-sql"><pre aria-hidden="true" ref={highlight}>{pieces.map((s,i)=><span key={i} className={i%2?"ws-token":undefined}>{s}</span>)}{"\n"}</pre>
    <textarea aria-label="SQL query" spellCheck={false} value={sql} onScroll={e=>{if(highlight.current){highlight.current.scrollTop=e.currentTarget.scrollTop;highlight.current.scrollLeft=e.currentTarget.scrollLeft;}}}
    onChange={e=>setSql(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();void run();}}}/></div>
    <p>Query the selected table as dataset. Results are limited to 500 rows, 32 columns and 2,048 characters per cell.</p>
    <fieldset><button disabled={busy} onClick={run}>Run query</button><button disabled={!busy} onClick={()=>abort.current?.abort("Query cancelled.")}>Cancel query</button>
    <label>Query name<input value={name} onChange={e=>setName(e.target.value)}/></label><button onClick={save}>Save query</button></fieldset>
    <details><summary>Saved queries ({book.saved.length})</summary>{book.saved.map(q=><button className="ws-tool" key={q.id} onClick={()=>{setSql(q.sql);setName(q.name);}}>{q.name}</button>)}</details>
    <details><summary>Query history ({book.history.length})</summary>{book.history.map(q=><button className="ws-tool" key={q} onClick={()=>setSql(q)}>{q}</button>)}</details>
    {busy&&<p role="status">Executing locally…</p>}{error&&<p role="alert">{error}</p>}
    {result&&<><ExportControls data={data} statement={executed}/><p>{result.rows.length} rows returned · {ms.toFixed(1)} ms</p><fieldset><Choice label="Result view" value={visual} options={["table","bar","line","pie","scatter"]} onChange={setVisual}/>
    {visual!=="table"&&["Dimension","Measure"].map((_,i)=><label key={i}>{i?"Measure":"Dimension"}<select value={i?y:x} onChange={e=>(i?setY:setX)(e.target.value)}>{result.columns.map((c,j)=><option value={j} key={j}>{c}</option>)}</select></label>)}</fieldset>
    {visual==="table"?<ResultTable result={result}/>:<Chart kind={visual} result={{columns:[result.columns[+x],result.columns[+y]],rows:result.rows.map(r=>[r[+x],r[+y]])}}/>}</>}
    </section>;
}
