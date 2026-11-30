"use client";

import Link from "next/link";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {emptyBook,readQueries,updateBoards,updateQueries,type Dataset,type Project,type SavedQuery,type StudioHistory} from "@/lib/data/catalog";
import {identifier} from "@/lib/data/engine";
import {compileSelect} from "@/lib/data/select";
import {catalogNames,exportStudio,runStudio,scanScript,StudioSyntax,type StudioResult} from "@/lib/data/studio-sql";
import {newWidget,querySchema} from "@/lib/data/boards";
import {download} from "@/lib/data/download";
import {resultCsv} from "@/lib/data/export";
import {recommend} from "@/lib/data/analytics";
import {StudioEditor,type EditorActions} from "./studio-editor";
import {Chart} from "./chart";
import {StudioSchema} from "./studio-schema";
import {StudioResults} from "./studio-results";
import {useDatasets} from "./datasets";

const initial="SELECT * FROM dataset LIMIT 25";
const timestamp=()=>Date.now();
export function SqlEditor(){
  const {active,datasets,project}=useDatasets();
  return <><h1>SQL Studio</h1>{active?<Studio key={active.id+"::"+(active.storageKey??"")} data={active} datasets={datasets} project={project}/>:
    <Link className="ws-primary" href="/workspace/import-data">Import a dataset to query</Link>}</>;
}

function Studio({data,datasets,project}:{data:Dataset;datasets:Dataset[];project?:Project}){
  const [sql,setSql]=useState(initial),[name,setName]=useState(""),[book,setBook]=useState(emptyBook);
  const [querySearch,setQuerySearch]=useState(""),[historyStatus,setHistoryStatus]=useState("all");
  const [editing,setEditing]=useState<SavedQuery>();
  const [description,setDescription]=useState(""),[tags,setTags]=useState(""),[folder,setFolder]=useState("");
  const [search,setSearch]=useState(""),[message,setMessage]=useState(""),[error,setError]=useState<{message:string;offset:number}>();
  const [results,setResults]=useState<StudioResult[]>([]),[resultIndex,setResultIndex]=useState(0),[busy,setBusy]=useState(false);
  const [visual,setVisual]=useState("table"),[x,setX]=useState("0"),[y,setY]=useState("1");
  const [wrap,setWrap]=useState(true),[size,setSize]=useState(14);
  const abort=useRef<AbortController>(null),actions=useRef<EditorActions>(null),frame=useRef<HTMLDivElement>(null);
  const names=useMemo(()=>catalogNames(data,datasets),[data,datasets]);
  const schema=useMemo(()=>Object.fromEntries([...names].map(([name,d])=>[name,d.columns.map(col=>col.name)])),[names]);
  const result=results[resultIndex];
  const report=useCallback((e:unknown)=>setError({message:e instanceof Error?e.message:String(e),offset:e instanceof StudioSyntax?e.offset:0}),[]);
  useEffect(()=>{
    let live=true;
    void readQueries(data.id).then(value=>{if(live)setBook(value);}).catch(e=>{if(live)report(e);});
    return ()=>{live=false;abort.current?.abort("Query cancelled.");};
  },[data.id,report]);

  const change=useCallback((value:string)=>{setSql(value);setError(undefined);setMessage("");},[]);
  function insert(value:string){actions.current?.insert(value);}
  async function record(source:string, at:number, elapsed:number, status:StudioHistory["status"]){
    if(!source.trim())return;
    try{setBook(await updateQueries(data,b=>({...b,studioHistory:[{id:crypto.randomUUID(),sql:source,at,elapsed,status},...(b.studioHistory??[])].slice(0,80),history:status==="success"?[source,...b.history.filter(q=>q!==source)].slice(0,30):b.history})));}
    catch(e){setMessage("Query history could not be saved. "+String(e));}
  }
  async function run(kind:"query"|"current"|"all"|"selected"|"explain"|"analyze"="query"){
    if(abort.current)return;
    const controller=new AbortController();
    abort.current=controller;setBusy(true);setResults([]);setResultIndex(0);setError(undefined);setMessage("");
    const timer=setTimeout(()=>controller.abort("Query exceeded 15 seconds."),15000);
    let source=sql;
    const at=timestamp();
    try{
      if(kind==="selected"||kind==="current"){
        const selection=actions.current?.selection();
        const statement=kind==="current"?scanScript(sql).filter(item=>item.start<=(selection?.from??0)).at(-1)?.original:selection?.text.trim();
        if(!statement)throw new Error(kind==="selected"?"Select SQL to execute.":"Place the cursor on a statement.");
        source=statement;
      }
      const next=await runStudio(data,datasets,source,{},controller.signal,kind==="explain"||kind==="analyze"?kind:"query",kind==="all");
      setResults(next);
      setVisual("table");setX("0");setY((next[0]?.columns.length??0)>1?"1":"0");
      if(kind!=="explain"&&kind!=="analyze")await record(source,at,timestamp()-at,"success");
    }catch(e){report(controller.signal.aborted?controller.signal.reason:e);await record(source,at,timestamp()-at,controller.signal.aborted?"cancelled":"failure");}
    finally{clearTimeout(timer);abort.current=null;setBusy(false);}
  }
  async function save(){
    const title=name.trim();if(!title){report("Enter a query name.");return;}
    try{
      const {database}=await import("@/lib/data/engine");
      const {validateScript}=await import("@/lib/data/studio-sql");
      const conn=await (await database()).connect();
      let dependencies:SavedQuery["dependencies"];
      try{const compiled=await validateScript(conn,names,sql);
        dependencies=[...new Map(compiled.flatMap(q=>q.dependencies).map(d=>[d.id,{id:d.id,version:d.storageKey}])).values()];
      }finally{await conn.close();}
      const existing=editing??book.saved.find(q=>q.name===title);
      const item={...existing,id:existing?.id??crypto.randomUUID(),name:title,sql,description,tags:tags.split(",").map(tag=>tag.trim()).filter(Boolean),folder,dependencies,
        versions:existing&&existing.sql!==sql?[{sql:existing.sql,at:Date.now()},...existing.versions??[]].slice(0,15):existing?.versions};
      const updated=await updateQueries(data,b=>({...b,saved:[...b.saved.filter(q=>q.id!==item.id),item]}));
      setEditing(item);
      setBook(updated);setError(undefined);setMessage("Query saved locally.");
    }catch(e){report(e);}
  }
  function openSaved(q:SavedQuery){change(q.sql);setName(q.name);setEditing(q);setDescription(q.description??"");setTags(q.tags?.join(", ")??"");setFolder(q.folder??"");}
  async function changeBook(update:Parameters<typeof updateQueries>[1]){try{setBook(await updateQueries(data,update));}catch(e){report(e);}}
  let compatible=false;
  if(result&&!result.plan){try{compileSelect(data,result.query.source);compatible=true;}catch{/* Extended queries can be exported or materialized. */}}
  async function pin(){
    if(!result||!compatible)return;
    try{
      const q={id:crypto.randomUUID(),name:name.trim()||"SQL query result",sql:result.query.source};
      const definition=await querySchema(data,q);
      await updateQueries(data,b=>({...b,saved:[...b.saved,q]}));
      await updateBoards(data.id,b=>{
        const items=[...b.items],index=items.findIndex(item=>item.id===b.active);
        const board=items[index]??{id:crypto.randomUUID(),name:"SQL dashboards",filters:[],widgets:[]};
        const widget=newWidget(definition,Math.max(0,...board.widgets.map(w=>w.y+w.h)));
        widget.mapping=recommend(definition);
        if(visual!=="table")widget.mapping={...widget.mapping,kind:visual,dimension:definition.columns[+x]?.name??widget.mapping.dimension,measure:definition.columns[+y]?.name??widget.mapping.measure};
        widget.queryId=q.id;widget.title=q.name;
        items[index<0?items.length:index]={...board,widgets:[...board.widgets,widget]};
        return {active:board.id,items};
      });
      setMessage("Query chart added to Dashboard Builder.");
    }catch(e){report(e);}
  }
  const first=identifier(data.columns[0].name);
  const examples=[initial,`SELECT ${first}, COUNT(*) AS frequency FROM dataset GROUP BY ${first} ORDER BY frequency DESC LIMIT 20`,"SELECT COUNT(*) AS rows FROM dataset"];
  return <div className="ws-studio ws-controls" ref={frame}>
    <aside className="ws-panel ws-data">
      <h2>Schema explorer</h2>
      <fieldset><label>Search schema<input aria-label="Search schema" type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label></fieldset>
      {[...names].filter(([key,d])=>[key,d.name,...d.columns.map(c=>c.name)].some(term=>term.toLowerCase().includes(search.toLowerCase()))).map(([alias,entry])=>
        <details key={alias} open={search?true:undefined}>
          <summary>{alias==="dataset"?`Schema explorer · dataset (${entry.columns.length} columns — click to insert)`:alias}</summary>
          <p>{entry.name}{entry.sheet?" · "+entry.sheet:""} {entry.step?" · "+entry.step.label:""} · {entry.rowCount.toLocaleString()} rows</p>
          <button className="ws-tool" onClick={()=>insert(identifier(alias))}>Insert table</button>
          <button className="ws-tool" onClick={()=>change(`SELECT * FROM ${identifier(alias)} LIMIT 25`)}>Preview table SQL</button>
          <StudioSchema entry={entry} alias={alias} datasets={datasets} project={project} tables={names} insert={insert} open={change}/>
          <div className="ws-prompt-chips">{entry.columns.filter(c=>!search||alias.includes(search.toLowerCase())||c.name.toLowerCase().includes(search.toLowerCase())).map(c=>
            <button key={c.name} type="button" onClick={()=>insert(identifier(c.name))}>{c.name} · <small>{c.type}</small></button>)}</div>
        </details>)}
      <fieldset><label>Search saved or recent queries<input aria-label="Search queries" type="search" value={querySearch} onChange={e=>setQuerySearch(e.target.value)}/></label></fieldset>
      <details><summary>Saved queries ({book.saved.length})</summary>{book.saved.filter(q=>[q.name,q.folder,q.description,...q.tags??[]].join(" ").toLowerCase().includes(querySearch.toLowerCase()))
        .sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite)).map(q=><div key={q.id} className="ws-studio-saved">
        <button className="ws-tool" onClick={()=>openSaved(q)}>{q.name}</button>
        <button className="ws-tool" onClick={()=>void changeBook(b=>({...b,saved:b.saved.map(item=>item.id===q.id?{...item,favorite:!item.favorite}:item)}))}>{q.favorite?"Remove favorite":"Favorite"}</button>
        <button className="ws-tool" onClick={()=>openSaved({...q,id:crypto.randomUUID(),name:q.name+" copy",versions:[]})}>Duplicate</button>
        <button className="ws-tool" onClick={()=>{if(window.confirm("Delete "+q.name+"?"))void changeBook(b=>({...b,saved:b.saved.filter(item=>item.id!==q.id)}));}}>Delete</button>
        {q.folder&&<small>{q.folder}</small>}{q.dependencies?.some(dep=>!datasets.some(d=>d.id===dep.id&&d.storageKey===dep.version))&&<small> Source version changed.</small>}
        {!!q.versions?.length&&<details><summary>Versions</summary>{q.versions.map((v,i)=><button key={i} onClick={()=>openSaved({...q,sql:v.sql})}>{new Date(v.at).toLocaleString()}</button>)}</details>}
      </div>)}</details>
      <details><summary>Query history ({book.studioHistory?.length??book.history.length})</summary>
        <fieldset><label>Status<select aria-label="History status" value={historyStatus} onChange={e=>setHistoryStatus(e.target.value)}>{["all","success","failure","cancelled"].map(s=><option key={s}>{s}</option>)}</select></label>
        <button onClick={()=>{if(window.confirm("Clear the local query history?"))void changeBook(b=>({...b,history:[],studioHistory:[]}));}}>Clear history</button></fieldset>
        {(book.studioHistory??[]).filter(item=>(historyStatus==="all"||item.status===historyStatus)&&item.sql.toLowerCase().includes(querySearch.toLowerCase())).map(item=><div key={item.id} className="ws-studio-saved"><small>{new Date(item.at).toLocaleString()} · {item.status} · {Math.round(item.elapsed)} ms</small><button className="ws-tool" onClick={()=>change(item.sql)}>{item.sql.slice(0,90)}</button></div>)}
        {!book.studioHistory&&book.history.map(q=><button key={q} onClick={()=>change(q)}>{q}</button>)}
      </details>
    </aside>
    <section className="ws-panel ws-data">
      <h2>{data.name}</h2>
      <fieldset><legend>Query controls</legend>
        <button className="ws-primary" disabled={busy} onClick={()=>void run()}>Run query</button>
        <button disabled={busy} onClick={()=>void run("current")}>Run current statement</button>
        <button disabled={busy} onClick={()=>void run("selected")}>Run selected SQL</button>
        <button disabled={busy} onClick={()=>void run("all")}>Run all</button>
        <button disabled={!busy} onClick={()=>abort.current?.abort("Query cancelled.")}>Cancel query</button>
        <button disabled={busy} onClick={()=>void run("explain")}>Explain</button>
        <button disabled={busy} onClick={()=>void run("analyze")}>Explain analyze</button>
        <label>Query name<input aria-label="Query name" value={name} onChange={e=>setName(e.target.value)}/></label>
        <button disabled={busy} onClick={()=>void save()}>Save query</button>
      </fieldset>
      <details><summary>Saved query details</summary><fieldset><label>Description<input value={description} onChange={e=>setDescription(e.target.value)}/></label><label>Tags (comma-separated)<input value={tags} onChange={e=>setTags(e.target.value)}/></label><label>Folder<input value={folder} onChange={e=>setFolder(e.target.value)}/></label><label>Open SQL file<input type="file" accept=".sql,text/plain" onChange={e=>{const f=e.target.files?.[0];if(f){if(f.size>24000)report("Use a SQL file up to 24 KB.");else void f.text().then(change).catch(report);}}}/></label></fieldset></details>
      <StudioEditor value={sql} change={change} run={()=>void run("current")} queries={schema} actionsRef={actions} wrap={wrap} size={size} error={error}/>
      <details><summary>Editor settings and examples</summary>
        <fieldset><legend>Editing</legend>
          <label><input type="checkbox" checked={wrap} onChange={e=>setWrap(e.target.checked)}/>Word wrap</label>
          <label>Font size<input aria-label="Editor font size" type="number" min="11" max="24" value={size} onChange={e=>setSize(Math.min(24,Math.max(11,Number(e.target.value))))}/></label>
          <button onClick={()=>actions.current?.comment()}>Toggle comment</button>
          <button onClick={()=>void (document.fullscreenElement?document.exitFullscreen():frame.current?.requestFullscreen())?.catch(report)}>Toggle fullscreen Studio</button>
          {examples.map((example,i)=><button key={example} onClick={()=>change(example)}>{["Preview rows","Group frequencies","Count rows"][i]}</button>)}
          {["WHERE ","GROUP BY ","ORDER BY ","LIMIT 50"].map(k=><button key={k} onClick={()=>insert(k)}>+ {k.trim()}</button>)}
        </fieldset>
      </details>
      {busy&&<p role="status">Executing locally…</p>}
      {message&&<p role="status">{message}</p>}
      {error&&<p role="alert">{error.message}</p>}
      {results.length>1&&<fieldset><legend>Statement results</legend>{results.map((_,i)=><button key={i} aria-pressed={resultIndex===i} onClick={()=>setResultIndex(i)}>Statement {i+1}</button>)}</fieldset>}
      {result&&(result.plan?<><h3>Execution plan</h3><pre className="ws-studio-plan">{result.plan}</pre></>:<>
        <p>{result.rows.length} rows returned · {result.elapsed.toFixed(1)} ms {result.truncated?"· Bounded preview":""}</p>
        <ResultExport result={result} data={data} datasets={datasets}/>
        <fieldset><legend>Visualization</legend>
          <label>Result view<select aria-label="Result view" value={visual} onChange={e=>setVisual(e.target.value)}>
            {["table","kpi","bar","line","area","pie","donut","scatter","histogram","treemap"].map(k=><option key={k}>{k}</option>)}
          </select></label>
          {visual!=="table"&&["Dimension","Measure"].map((label,i)=><label key={label}>{label}<select aria-label={label} value={i?y:x} onChange={e=>(i?setY:setX)(e.target.value)}>
            {result.columns.map((c,j)=><option value={j} key={j}>{c}</option>)}</select></label>)}
          {compatible&&<button onClick={()=>void pin()}>Add to dashboard</button>}
        </fieldset>
        {visual==="table"?<StudioResults key={result.query.source+"::"+result.elapsed} result={result}/>:<Chart kind={visual} result={{columns:[result.columns[+x],result.columns[+y]],rows:result.rows.map(r=>[r[+x],r[+y]])}}/>}
      </>)}
      {result?.query.diagnostics.map(note=><p key={note}>{note}</p>)}
    </section>
  </div>;
}

function ResultExport({result,data,datasets}:{result:StudioResult;data:Dataset;datasets:Dataset[]}){
  const [format,setFormat]=useState("csv"),[notice,setNotice]=useState(""),[error,setError]=useState("");
  const job=useRef<AbortController>(null);
  useEffect(()=>()=>job.current?.abort(),[]);
  async function submit(){
    const controller=new AbortController();job.current=controller;setNotice("Writing local file…");setError("");
    const timer=setTimeout(()=>controller.abort(),45000);
    try{
      const blob=await exportStudio(result.query,data,datasets,format,controller.signal,setNotice);
      controller.signal.throwIfAborted();
      download(blob,data.name.replace(/\.[^.]+$/,"")+"-query."+format);
    }catch(e){setError(controller.signal.aborted?"Export cancelled.":String(e));}
    finally{clearTimeout(timer);job.current=null;setNotice("");}
  }
  return <fieldset><legend>Export query result</legend>
    <select aria-label="Export format" value={format} onChange={e=>setFormat(e.target.value)}>{["csv","tsv","xlsx","json","parquet"].map(f=><option key={f} value={f}>{f.toUpperCase()}</option>)}</select>
    <button disabled={!!notice} onClick={()=>void submit()}>Download data</button>
    <button onClick={()=>download(resultCsv(result),"query-preview.csv")}>Download preview CSV</button>
    <button onClick={()=>download(new Blob([result.query.source],{type:"text/plain"}),"query.sql")}>Download SQL</button>
    <p>Download data runs the complete query within the 100,000-row export limit.</p>
    {notice&&<><span role="status">{notice}</span><button onClick={()=>job.current?.abort()}>Cancel export</button></>}
    {error&&<p role="alert">{error}</p>}
  </fieldset>;
}
