"use client";

import { useWorkspaceDialog } from "./workspace-dialog";
import { ImportState, LoadingState } from "./workspace-state";

import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {emptyBook,readQueries,updateBoards,updateQueries,type Dataset,type Project,type SavedQuery,type StudioHistory} from "@/lib/data/catalog";
import {identifier} from "@/lib/data/engine";
import {compileSelect} from "@/lib/data/select";
import {catalogNames,exportStudio,runStudio,scanScript,StudioSyntax,type StudioResult} from "@/lib/data/studio-sql";
import {defaultSession,initialSql,type StudioDraft,type StudioSession} from "@/lib/data/studio-session";
import {newWidget,querySchema} from "@/lib/data/boards";
import {download} from "@/lib/data/download";
import {resultCsv} from "@/lib/data/export";
import {recommend} from "@/lib/data/analytics";
import {StudioEditor,type EditorActions} from "./studio-editor";
import {defaultStudioChart,StudioChart} from "./studio-chart";
import {StudioParameters} from "./studio-parameters";
import {StudioBuilder} from "./studio-builder";
import {StudioCompare} from "./studio-compare";
import {StudioLearning} from "./studio-learning";
import {StudioOutput} from "./studio-output";
import {StudioSchema} from "./studio-schema";
import {StudioResults} from "./studio-results";
import {useDatasets} from "./datasets";

const initial=initialSql;
const timestamp=()=>Date.now();
export function SqlEditor(){
  const {active,datasets,project}=useDatasets();
  return <>
    <header className="ws-page-head">
      <div>
        <h1>SQL Studio</h1>
        <p>Write and run read-only SQL. Use the table explorer to look up columns as you go.</p>
      </div>
    </header>
    {active?<StudioTabs key={active.id+"::"+(active.storageKey??"")} data={active} datasets={datasets} project={project}/>:
      <ImportState module="sql-editor" message="Open a dataset to browse its schema and run read-only SQL in DuckDB." action="Import a dataset to query" />}
  </>;
}

function StudioTabs(props:{data:Dataset;datasets:Dataset[];project?:Project}){
  const {data}=props;
  const [session,setSession]=useState<StudioSession>();
  const [status,setStatus]=useState("");
  const state=useRef<StudioSession>(defaultSession),running=useRef<string|null>(null);
  useEffect(()=>{
    let live=true;
    void readQueries(data.id).then(book=>{
      if(!live)return;
      const saved=book.session;
      const next=saved&&Array.isArray(saved.drafts)&&saved.drafts.length>0&&saved.drafts.length<=12&&saved.drafts.every(d=>typeof d.sql==="string"&&typeof d.id==="string"&&typeof d.name==="string")&&saved.drafts.some(d=>d.id===saved.active)?saved:defaultSession;
      state.current=next;setSession(next);
    }).catch(e=>{if(live){setSession(state.current);setStatus("Draft restore failed. "+String(e));}});
    return ()=>{live=false;};
  },[data.id]);
  function commit(change:(current:StudioSession)=>StudioSession){
    const next=change(state.current);
    state.current=next;setSession(next);setStatus("Saving local draft…");
    void updateQueries(data,book=>({...book,session:next})).then(()=>{
      if(state.current===next)setStatus("Draft saved locally.");
    }).catch(e=>{if(state.current===next)setStatus("Draft save failed. "+String(e));});
  }
  function edit(id:string,patch:Partial<StudioDraft>){commit(s=>({...s,drafts:s.drafts.map(d=>d.id===id?{...d,...patch}:d)}));}
  function add(original?:StudioDraft,source?:string){
    if(state.current.drafts.length>=12)return;
    const id=crypto.randomUUID(),draft={id,name:original?original.name+" copy":"Query "+(state.current.drafts.length+1),sql:source??original?.sql??initialSql,
      parameters:original?.parameters??{},savedSql:original?.savedSql??(source?undefined:initialSql)};
    commit(s=>({...s,active:id,drafts:[...s.drafts,draft]}));
  }
  const { confirm } = useWorkspaceDialog();
  async function close(id:string){
    const current=state.current,selected=current.drafts.find(d=>d.id===id)!;
    if(selected.sql!==selected.savedSql&&!(await confirm("The working draft in this tab will be lost.", "Close query tab", true)))return;
    const drafts=current.drafts.filter(d=>d.id!==id);
    commit(s=>drafts.length?{...s,drafts,active:s.active===id?drafts[0].id:s.active}:{...defaultSession,wrap:s.wrap,fontSize:s.fontSize,showSchema:s.showSchema});
  }
  function move(id:string,step:number){
    commit(s=>{
      const drafts=[...s.drafts],index=drafts.findIndex(d=>d.id===id);
      [drafts[index],drafts[index+step]]=[drafts[index+step],drafts[index]];
      return {...s,drafts};
    });
  }
  if(!session)return <LoadingState>Restoring local query drafts…</LoadingState>;
  const selected=session.drafts.find(d=>d.id===session.active)!;
  const index=session.drafts.indexOf(selected);
  return <div className="ws-controls">
    <div className="ws-sql-tab-bar"><nav className="ws-studio-tabs ws-segmented" aria-label="Query tabs">{session.drafts.map(d=><button key={d.id} aria-pressed={d.id===session.active}
      onClick={()=>commit(s=>({...s,active:d.id}))}>{d.name}{d.sql!==d.savedSql?" *":""}</button>)}</nav>
    <div className="ws-bar-group">
      <button className="ws-tool" disabled={session.drafts.length>=12} onClick={()=>add()}>New query tab</button>
      <button className="ws-tool" aria-pressed={session.showSchema!==false} onClick={()=>commit(s=>({...s,showSchema:s.showSchema===false}))}>Toggle schema panel</button>
    </div>
    </div>
    <details className="ws-studio-tab-options"><summary>Manage tabs</summary><fieldset aria-label="Manage tabs">
      <button disabled={session.drafts.length>=12} onClick={()=>add(selected)}>Duplicate query tab</button>
      <label>Tab name<input aria-label="Tab name" value={selected.name} onChange={e=>edit(selected.id,{name:e.target.value})}/></label>
      <button disabled={!index} onClick={()=>move(selected.id,-1)}>Move tab left</button>
      <button disabled={index===session.drafts.length-1} onClick={()=>move(selected.id,1)}>Move tab right</button>
      <button onClick={()=>close(selected.id)}>Close query tab</button>
    </fieldset></details>
    {status&&<p className="ws-sql-save-status" aria-live="polite">{status}</p>}
    {session.drafts.map(draft=><Studio key={draft.id} {...props} draft={draft} visible={draft.id===session.active}
      layout={session} updateLayout={patch=>commit(s=>({...s,...patch}))} updateDraft={patch=>edit(draft.id,patch)}
      canOpen={session.drafts.length<12} openQuery={source=>add(undefined,source)}
      claim={()=>{if(running.current)return false;running.current=draft.id;return true;}}
      release={()=>{if(running.current===draft.id)running.current=null;}}/>)}
  </div>;
}

function Studio({data,datasets,project,draft,visible,layout,updateLayout,updateDraft,canOpen,openQuery,claim,release}:{
  data:Dataset;datasets:Dataset[];project?:Project;draft:StudioDraft;visible:boolean;layout:StudioSession;
  updateLayout:(patch:Partial<StudioSession>)=>void;updateDraft:(patch:Partial<StudioDraft>)=>void;
  canOpen:boolean;openQuery:(source:string)=>void;claim:()=>boolean;release:()=>void;
}){
  const { confirm } = useWorkspaceDialog();
  const {sql,parameters}=draft;
  const [name,setName]=useState(""),[book,setBook]=useState(emptyBook);
  const [querySearch,setQuerySearch]=useState(""),[historyStatus,setHistoryStatus]=useState("all"),[after,setAfter]=useState("");
  const [editing,setEditing]=useState<SavedQuery>();
  const [description,setDescription]=useState(""),[tags,setTags]=useState(""),[folder,setFolder]=useState("");
  const [search,setSearch]=useState(""),[message,setMessage]=useState(""),[error,setError]=useState<{message:string;offset:number}>();
  const [results,setResults]=useState<StudioResult[]>([]),[resultIndex,setResultIndex]=useState(0),[busy,setBusy]=useState(false);
  const [visual,setVisual]=useState(draft.chart?.kind??"table"),[x,setX]=useState(String(draft.chart?.x??0)),[y,setY]=useState(String(draft.chart?.y??1));
  const [chart,setChart]=useState(draft.chart??defaultStudioChart);
  const {wrap,fontSize:size,showSchema}=layout;
  const abort=useRef<AbortController>(null),actions=useRef<EditorActions>(null),frame=useRef<HTMLDivElement>(null);
  const names=useMemo(()=>catalogNames(data,datasets),[data,datasets]);
  const views=useMemo(()=>book.studioViews??[],[book.studioViews]);
  const schema=useMemo(()=>Object.fromEntries([...Array.from(names,([name,d])=>[name,d.columns.map(col=>col.name)]),...views.map(v=>[v.name,v.columns??[]])]),[names,views]);
  const [viewName,setViewName]=useState("");
  const result=results[resultIndex];
  const report=useCallback((e:unknown)=>setError({message:e instanceof Error?e.message:String(e),offset:e instanceof StudioSyntax?e.offset:0}),[]);
  useEffect(()=>{
    if(!visible)return;
    let live=true;
    void readQueries(data.id).then(value=>{if(live)setBook(value);}).catch(e=>{if(live)report(e);});
    return ()=>{live=false;};
  },[data.id,report,visible]);
  useEffect(()=>()=>{abort.current?.abort("Query cancelled.");},[]);

  const change=useCallback((value:string)=>{if(value!==sql)updateDraft({sql:value});setError(undefined);setMessage("");},[sql,updateDraft]);
  function insert(value:string){actions.current?.insert(value);}
  async function record(source:string, at:number, elapsed:number, status:StudioHistory["status"]){
    if(!source.trim())return;
    try{setBook(await updateQueries(data,b=>({...b,studioHistory:[{id:crypto.randomUUID(),sql:source,at,elapsed,status},...(b.studioHistory??[])].slice(0,80),history:status==="success"?[source,...b.history.filter(q=>q!==source)].slice(0,30):b.history})));}
    catch(e){setMessage("Query history could not be saved. "+String(e));}
  }
  async function run(kind:"query"|"current"|"all"|"selected"|"explain"|"analyze"="query",override?:string){
    if(abort.current)return;
    if(!claim()){report("Another query tab is running.");return;}
    const controller=new AbortController();
    abort.current=controller;setBusy(true);setResults([]);setResultIndex(0);setError(undefined);setMessage("");
    const timer=setTimeout(()=>controller.abort("Query exceeded 15 seconds."),15000);
    let source=override??sql;
    const at=timestamp();
    try{
      if(kind==="selected"||kind==="current"){
        const selection=actions.current?.selection();
        const statement=kind==="current"?scanScript(sql).filter(item=>item.start<=(selection?.from??0)).at(-1)?.original:selection?.text.trim();
        if(!statement)throw new Error(kind==="selected"?"Select SQL to execute.":"Place the cursor on a statement.");
        source=statement;
      }
      const next=await runStudio(data,datasets,source,parameters,controller.signal,kind==="explain"||kind==="analyze"?kind:"query",kind==="all",views);
      setResults(next);
      setVisual(draft.chart?.kind??"table");setX(String(draft.chart?.x??0));setY(String(draft.chart?.y??((next[0]?.columns.length??0)>1?1:0)));
      if(kind!=="explain"&&kind!=="analyze")await record(source,at,timestamp()-at,"success");
      return next;
    }catch(e){report(controller.signal.aborted?controller.signal.reason:e);await record(source,at,timestamp()-at,controller.signal.aborted?"cancelled":"failure");}
    finally{clearTimeout(timer);abort.current=null;setBusy(false);release();}
  }
  async function save(source=sql){
    const title=name.trim();if(!title){report("Enter a query name.");return;}
    try{
      const {database}=await import("@/lib/data/engine");
      const {validateScript}=await import("@/lib/data/studio-sql");
      const conn=await (await database()).connect();
      let dependencies:SavedQuery["dependencies"];
      try{const compiled=await validateScript(conn,names,source,undefined,views);
        dependencies=[...new Map(compiled.flatMap(q=>q.dependencies).map(d=>[d.id,{id:d.id,version:d.storageKey}])).values()];
      }finally{await conn.close();}
      const existing=editing??book.saved.find(q=>q.name===title);
      const item={...existing,id:existing?.id??crypto.randomUUID(),name:title,sql:source,description,parameters,tags:tags.split(",").map(tag=>tag.trim()).filter(Boolean),folder,dependencies,
        versions:existing&&existing.sql!==source?[{sql:existing.sql,at:Date.now()},...existing.versions??[]].slice(0,15):existing?.versions};
      const updated=await updateQueries(data,b=>({...b,saved:[...b.saved.filter(q=>q.id!==item.id),item]}));
      setEditing(item);if(source===sql)updateDraft({savedSql:sql});
      setBook(updated);setError(undefined);setMessage("Query saved locally.");
    }catch(e){report(e);}
  }
  function openSaved(q:SavedQuery){updateDraft({sql:q.sql,savedSql:q.sql,parameters:q.parameters??{}});setError(undefined);setMessage("");setName(q.name);setEditing(q);setDescription(q.description??"");setTags(q.tags?.join(", ")??"");setFolder(q.folder??"");}
  async function changeBook(update:Parameters<typeof updateQueries>[1]){try{setBook(await updateQueries(data,update));}catch(e){report(e);}}
  async function formatSql(){
    try{const {format}=await import("sql-formatter");change(format(sql,{language:"duckdb",keywordCase:"upper"}));}catch(e){report(e);}
  }
  async function saveView(){
    if(!result||result.plan||results.length!==1||result.query.parameters.length)return;
    const alias=viewName.trim().toLowerCase();
    if(!/^[a-z][a-z0-9_]{0,47}$/.test(alias)||/^(data_|duckdb_|sqlite_)/.test(alias)||names.has(alias)){report("Use a unique view name with letters, numbers and underscores.");return;}
    if(!(await confirm("Save the executed query as local view "+alias+"?", "Save view")))return;
    await changeBook(b=>{
      if((b.studioViews??[]).some(v=>v.name===alias)||(b.studioViews??[]).length>=20)throw new Error("Use a unique name and keep at most 20 local views.");
      return {...b,studioViews:[...b.studioViews??[],{id:crypto.randomUUID(),name:alias,sql:result.query.source,columns:result.columns,dependencies:result.query.dependencies.map(d=>({id:d.id,version:d.storageKey}))}]};
    });
  }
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
  if(!visible)return null;
  return <div className={"ws-studio ws-controls"+(showSchema===false?" ws-studio-no-schema":"")} ref={frame}>
    {showSchema!==false&&<aside className="ws-panel ws-data">
      <div className="ws-bar">
        <h2 style={{ border: 0, padding: 0 }}>Schema explorer</h2>
      </div>
      <div style={{ padding: "10px 14px" }}>
        <input style={{ width: "100%" }} aria-label="Search schema" placeholder="Search tables or columns…" type="search" value={search} onChange={e=>setSearch(e.target.value)}/>
      </div>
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
      <details><summary>Local views ({views.length})</summary>
        <fieldset><label>View name<input value={viewName} onChange={e=>setViewName(e.target.value)}/></label><button disabled={!result||!!result.plan||results.length!==1||!!result.query.parameters.length} onClick={()=>void saveView()}>Save result as view</button></fieldset>
        <p>Views rerun their query against the current project datasets.</p>
        {views.map(v=><div className="ws-studio-saved" key={v.id}>
          <strong>{v.name}</strong><button className="ws-tool" onClick={()=>insert(identifier(v.name))}>Insert view</button>
          <button className="ws-tool" onClick={()=>change("SELECT * FROM "+identifier(v.name))}>Preview view SQL</button>
          <button className="ws-tool" onClick={()=>change(v.sql)}>Open definition</button>
          <button className="ws-tool" onClick={async()=>{if(await confirm("Delete "+v.name+"? Queries that use it may stop working.", "Delete view", true))void changeBook(b=>({...b,studioViews:(b.studioViews??[]).filter(item=>item.id!==v.id)}));}}>Delete view</button>
          {v.dependencies.some(dep=>!datasets.some(d=>d.id===dep.id&&d.storageKey===dep.version))&&<small>Source version changed.</small>}
        </div>)}
      </details>
      <fieldset><label>Search saved or recent queries<input aria-label="Search queries" type="search" value={querySearch} onChange={e=>setQuerySearch(e.target.value)}/></label></fieldset>
      <details><summary>Saved queries ({book.saved.length})</summary>{book.saved.filter(q=>[q.name,q.folder,q.description,...q.tags??[]].join(" ").toLowerCase().includes(querySearch.toLowerCase()))
        .sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite)).map(q=><div key={q.id} className="ws-studio-saved">
        <button className="ws-tool" onClick={()=>openSaved(q)}>{q.name}</button>
        <button className="ws-tool" onClick={()=>void changeBook(b=>({...b,saved:b.saved.map(item=>item.id===q.id?{...item,favorite:!item.favorite}:item)}))}>{q.favorite?"Remove favorite":"Favorite"}</button>
        <button className="ws-tool" onClick={()=>openSaved({...q,id:crypto.randomUUID(),name:q.name+" copy",versions:[]})}>Duplicate</button>
        <button className="ws-tool" onClick={async()=>{if(await confirm("Delete "+q.name+"?", "Delete query", true))void changeBook(b=>({...b,saved:b.saved.filter(item=>item.id!==q.id)}));}}>Delete</button>
        {q.folder&&<small>{q.folder}</small>}{q.dependencies?.some(dep=>!datasets.some(d=>d.id===dep.id&&d.storageKey===dep.version))&&<small> Source version changed.</small>}
        {!!q.versions?.length&&<details><summary>Versions</summary>{q.versions.map((v,i)=><button key={i} onClick={()=>openSaved({...q,sql:v.sql})}>{new Date(v.at).toLocaleString()}</button>)}</details>}
      </div>)}</details>
      <details><summary>Query history ({book.studioHistory?.length??book.history.length})</summary>
        <fieldset><label>Status<select aria-label="History status" value={historyStatus} onChange={e=>setHistoryStatus(e.target.value)}>{["all","success","failure","cancelled"].map(s=><option key={s}>{s}</option>)}</select></label>
        <label>On or after<input type="date" value={after} onChange={e=>setAfter(e.target.value)}/></label>
        <button onClick={async()=>{if(await confirm("Clear the local query history?", "Clear history", true))void changeBook(b=>({...b,history:[],studioHistory:[]}));}}>Clear history</button></fieldset>
        {(book.studioHistory??[]).filter(item=>(historyStatus==="all"||item.status===historyStatus)&&(!after||item.at>=new Date(after+"T00:00:00").getTime())&&item.sql.toLowerCase().includes(querySearch.toLowerCase())).map(item=><div key={item.id} className="ws-studio-saved"><small>{new Date(item.at).toLocaleString()} · {item.status} · {Math.round(item.elapsed)} ms</small><button className="ws-tool" onClick={()=>change(item.sql)}>{item.sql.slice(0,90)}</button></div>)}
        {!book.studioHistory&&book.history.map(q=><button key={q} onClick={()=>change(q)}>{q}</button>)}
      </details>
    </aside>}
    <section className="ws-panel ws-data">
      <div className="ws-bar">
        <div>
          <h2 style={{ border: 0, padding: 0 }}>{data.name}</h2>
          <p className="ws-card-sub">{data.rowCount.toLocaleString()} rows · {data.columns.length} columns · Read-only DuckDB</p>
        </div>
      </div>
      <div className="ws-bar ws-sql-run">
        <button className="ws-primary" disabled={busy} onClick={()=>void run()}>Run query</button>
        <button className="ws-tool" disabled={!busy} onClick={()=>abort.current?.abort("Query cancelled.")}>Cancel query</button>
      </div>
      <StudioEditor value={sql} change={change} run={()=>void run("current")} queries={schema} actionsRef={actions} wrap={wrap} size={size} error={error}/>
      <details className="ws-sql-run-options"><summary>Run options</summary><fieldset aria-label="Run options">
        <button disabled={busy} onClick={()=>void run("current")}>Run current statement</button>
        <button disabled={busy} onClick={()=>void run("selected")}>Run selected SQL</button>
        <button disabled={busy} onClick={()=>void run("all")}>Run all</button>
        <button disabled={busy} onClick={()=>void run("explain")}>Explain</button>
        <button disabled={busy} onClick={()=>void run("analyze")}>Explain analyze</button>
      </fieldset></details>
      <fieldset><legend>Save query</legend>
        <label>Query name<input aria-label="Query name" value={name} onChange={e=>setName(e.target.value)}/></label>
        <button disabled={busy} onClick={()=>void save()}>Save query</button>
      </fieldset>
      <details><summary>Saved query details</summary><fieldset><label>Description<input value={description} onChange={e=>setDescription(e.target.value)}/></label><label>Tags (comma-separated)<input value={tags} onChange={e=>setTags(e.target.value)}/></label><label>Folder<input value={folder} onChange={e=>setFolder(e.target.value)}/></label><label>Open SQL file<input type="file" accept=".sql,text/plain" onChange={e=>{const f=e.target.files?.[0];if(f){if(f.size>24000)report("Use a SQL file up to 24 KB.");else void f.text().then(change).catch(report);}}}/></label></fieldset></details>
      <details><summary>Editor settings and examples</summary>
        <fieldset><legend>Editing</legend>
          <label><input type="checkbox" checked={wrap} onChange={e=>updateLayout({wrap:e.target.checked})}/>Word wrap</label>
          <label>Font size<input aria-label="Editor font size" type="number" min="11" max="24" value={size} onChange={e=>updateLayout({fontSize:Math.min(24,Math.max(11,Number(e.target.value)))})}/></label>
          <button onClick={()=>actions.current?.comment()}>Toggle comment</button>
          <button onClick={()=>void formatSql()}>Format SQL</button>
          <button onClick={()=>void (document.fullscreenElement?document.exitFullscreen():frame.current?.requestFullscreen())?.catch(report)}>Toggle fullscreen Studio</button>
          {examples.map((example,i)=><button key={example} onClick={()=>change(example)}>{["Preview rows","Group frequencies","Count rows"][i]}</button>)}
          {["WHERE ","GROUP BY ","ORDER BY ","LIMIT 50"].map(k=><button key={k} onClick={()=>insert(k)}>+ {k.trim()}</button>)}
        </fieldset>
      </details>
      <StudioParameters source={sql} parameters={parameters} change={values=>updateDraft({parameters:values})} disabled={busy}/>
      <StudioBuilder tables={names} project={project} save={source=>void save(source)} open={openQuery} execute={source=>void run("query",source)} busy={busy} canOpen={canOpen}/>
      <StudioOutput result={result} data={data} datasets={datasets}/>
      <StudioCompare data={data} datasets={datasets} source={sql} parameters={parameters} views={views} claim={claim} release={release}/>
      <StudioLearning data={data} tables={names} project={project} open={change} execute={source=>run("query",source)} checked={book.learning??[]} complete={id=>void changeBook(b=>({...b,learning:[...new Set([...(b.learning??[]),id])]}))} busy={busy}/>
      {busy&&<p role="status">Executing locally…</p>}
      {message&&<p role="status">{message}</p>}
      {error&&<p role="alert">{error.message}</p>}
      {results.length>1&&<fieldset><legend>Statement results</legend>{results.map((_,i)=><button key={i} aria-pressed={resultIndex===i} onClick={()=>setResultIndex(i)}>Statement {i+1}</button>)}</fieldset>}
      {result&&(result.plan?<><h3>Execution plan</h3><p>Plan generated locally in {result.elapsed.toFixed(1)} ms.</p><pre className="ws-studio-plan" aria-label="DuckDB execution plan">{result.plan}</pre></>:<>
        <p>{result.rows.length} rows returned · {result.elapsed.toFixed(1)} ms {result.truncated?"· Bounded preview":"· Complete row count"} {result.cellsTruncated?"· Long preview cells shortened":""}</p>
        <p>Sources · {result.query.dependencies.length?result.query.dependencies.map(d=>d.name+" ("+(d.step?.label??"original")+")").join(", "):"SQL literals"}</p>
        <ResultExport result={result} data={data} datasets={datasets}/>
        <fieldset><legend>Visualization</legend>
          <label>Result view<select aria-label="Result view" value={visual} onChange={e=>setVisual(e.target.value)}>
            {["table","kpi","bar","column","line","area","pie","donut","scatter","histogram","treemap"].map(k=><option key={k}>{k}</option>)}
          </select></label>
          {visual!=="table"&&["Dimension","Measure"].map((label,i)=><label key={label}>{label}<select aria-label={label} value={i?y:x} onChange={e=>(i?setY:setX)(e.target.value)}>
            {result.columns.map((c,j)=><option value={j} key={j}>{c}</option>)}</select></label>)}
  {compatible&&<button onClick={()=>void pin()}>Add to dashboard</button>}
          <small>Suggested view · {result.rows.length===1?"KPI":result.types.some(t=>/INT|DOUBLE|DECIMAL|FLOAT/.test(t))?"Bar or histogram":"Table"}</small>
        </fieldset>
        {visual==="table"?<StudioResults key={result.query.source+"::"+result.elapsed} result={result}/>:<>
          <details><summary>Chart settings</summary><fieldset>
            <label>Chart title<input value={chart.title} onChange={e=>setChart({...chart,title:e.target.value})}/></label>
            <label>Series<select value={chart.series} onChange={e=>setChart({...chart,series:e.target.value})}><option value="">None</option>{result.columns.map((col,i)=><option key={i} value={i}>{col}</option>)}</select></label>
            {!["kpi","histogram"].includes(visual)&&<label>Preview aggregation<select value={chart.aggregation??"none"} onChange={e=>setChart({...chart,aggregation:e.target.value as typeof chart.aggregation})}><option value="none">Use result rows as-is</option><option value="sum">Sum numeric values</option><option value="mean">Mean of numeric values</option><option value="count">Count rows</option></select></label>}
            <label>Color<input type="color" value={chart.color} onChange={e=>setChart({...chart,color:e.target.value})}/></label>
            <label>Sort<select value={chart.sort} onChange={e=>setChart({...chart,sort:e.target.value})}>{["query","label","value"].map(mode=><option key={mode}>{mode}</option>)}</select></label>
            <label><input type="checkbox" checked={chart.labels} onChange={e=>setChart({...chart,labels:e.target.checked})}/>Labels</label>
            <label><input type="checkbox" checked={chart.legend} onChange={e=>setChart({...chart,legend:e.target.checked})}/>Legend</label>
            <button onClick={()=>updateDraft({chart:{...chart,kind:visual,x:+x,y:+y}})}>Save chart settings</button>
          </fieldset></details>
          <StudioChart result={result} settings={{...chart,kind:visual,x:+x,y:+y}}/>
        </>}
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
    <p>Download data runs the complete query within the row budget (100,000 rows, or 20,000 with parameters).</p>
    {notice&&<><span role="status">{notice}</span><button onClick={()=>job.current?.abort()}>Cancel export</button></>}
    {error&&<p role="alert">{error}</p>}
  </fieldset>;
}
