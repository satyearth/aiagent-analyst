"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import {useRef,useEffect,useState} from "react";
import {exportStudio,type StudioResult} from "@/lib/data/studio-sql";
import {inspectWithMeta,discard} from "@/lib/data/engine";
import {replaceDatasetFile,type Dataset} from "@/lib/data/catalog";
import {useDatasets} from "./datasets";

export function StudioOutput({result,data,datasets}:{result?:StudioResult;data:Dataset;datasets:Dataset[]}){
  const { confirm } = useWorkspaceDialog();
  const {save,refreshAll}=useDatasets();
  const [name,setName]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
  const controllerRef=useRef<AbortController>(null);
  useEffect(()=>()=>controllerRef.current?.abort(),[]);
  const stored=data.studioSource;
  const stale=stored?.dependencies.some(dep=>!datasets.some(d=>d.id===dep.id&&d.storageKey===dep.version));
  async function write(refresh:boolean){
    const definition=refresh?stored:result?.query;
    if(!definition)return;
    const title=refresh?data.name:name.trim();
    if(!title||!(await confirm((refresh?"Refresh ":"Create ")+title+" from the complete local query result?", refresh ? "Refresh dataset" : "Create dataset")))return;
    const controller=new AbortController();controllerRef.current=controller;setBusy(true);setError("");setMessage("");
    const timer=setTimeout(()=>controller.abort(),45000);
    let draft:Dataset|undefined;
    try{
      const origin=refresh?datasets.find(d=>d.id===stored?.active):data;
      if(!origin)throw new Error("The original query dataset is missing.");
      const engine=await import("@/lib/data/engine");
      const sql=await import("@/lib/data/studio-sql");
      let query=result?.query;
      if(refresh&&stored){
        const conn=await (await engine.database()).connect();
        try{[query]=await sql.validateScript(conn,sql.catalogNames(origin,datasets),stored.sql,controller.signal,stored.views);}
        finally{await conn.close();}
        if(query.dependencies.length!==stored.dependencies.length||query.dependencies.some(d=>!stored.dependencies.some(input=>input.id===d.id)))
          throw new Error("The query resolves to different source datasets. Review and create a new derived dataset.");
        query={...query,bound:stored.bound};
      }
      if(!query)throw new Error("Run a query before creating data.");
      const byId=new Map(datasets.map(d=>[d.id,d]));
      const visited=new Set<string>(),queue=query.dependencies.map(d=>d.id);
      while(queue.length){
        const id=queue.pop()!;
        if(refresh&&id===data.id)throw new Error("Refreshing would create a dataset dependency cycle.");
        if(visited.has(id))continue;
        visited.add(id);queue.push(...byId.get(id)?.dependsOn??[]);
      }
      const blob=await exportStudio(query,origin,datasets,"parquet",controller.signal,()=>{});
      const file=new File([blob],"query-result.parquet",{type:blob.type});
      controller.signal.throwIfAborted();
      draft=(await inspectWithMeta(file,undefined,undefined,true)).dataset;
      const deps=query.dependencies.map(d=>({id:d.id,version:d.storageKey}));
      const studioSource={active:origin.id,sql:query.source,dependencies:deps,views:query.views,bound:query.bound};
      const lineage={isDerived:true,dependsOn:deps.map(d=>d.id),studioSource};
      if(refresh){
        const patch={...lineage,format:draft.format,rowCount:draft.rowCount,columns:draft.columns,fingerprint:draft.fingerprint};
        await replaceDatasetFile(data.id,patch,file,query.dependencies);
        await discard(data.id);await discard(draft.id);await refreshAll();
      }else{
        await save({...draft,...lineage,name:title},file);
      }
      setMessage(refresh?"Derived dataset refreshed.":"Derived dataset created.");
    }catch(e){if(draft)await discard(draft.id).catch(()=>{});setError(String(e));}
    finally{clearTimeout(timer);setBusy(false);controllerRef.current=null;}
  }
  if(!stored&&!result)return null;
  return <details><summary>Derived datasets</summary>
    <fieldset disabled={busy}><legend>Save SQL output locally</legend>
      {stored&&<><p>{stale?"Source data changed.":"Derived from the saved SQL definition."} {stored.dependencies.length} source datasets.</p><button onClick={()=>void write(true)}>Refresh derived dataset</button></>}
      {result&&!result.plan&&<>
        <p>{result.columns.join(", ")} · {result.truncated?"At least "+result.rows.length:result.rows.length} rows</p>
        <label>Derived dataset name<input value={name} onChange={e=>setName(e.target.value)}/></label>
        <button disabled={!name.trim()} onClick={()=>void write(false)}>Create derived dataset</button>
      </>}
    </fieldset>
    {busy&&<p role="status">Writing dataset locally… <button onClick={()=>controllerRef.current?.abort()}>Cancel creation</button></p>}
    {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  </details>;
}
