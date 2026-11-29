"use client";
import {useRef,useEffect,useState} from "react";
import type { Dataset } from "@/lib/data/catalog";
import type { PageOptions } from "@/lib/data/engine";
import {download} from "@/lib/data/download";
export function ExportControls({data,options,statement}:{data:Dataset;options?:PageOptions;statement?:string}){
 const [format,setFormat]=useState("csv"),[status,setStatus]=useState(""),[error,setError]=useState("");const ref=useRef<AbortController|null>(null);
 useEffect(()=>()=>ref.current?.abort(),[]);
 async function run(){const c=new AbortController();ref.current=c;setStatus("Writing local file…");setError("");
   try{const blob=await (await import("@/lib/data/export")).exportRows(data,format,c.signal,setStatus,options,statement);c.signal.throwIfAborted();
     const stem=data.name.replace(/\.[^.]+$/,"")+(statement?"-query":"");download(blob,stem+"."+format);}
   catch(e){setError(c.signal.aborted?"Export cancelled.":String(e));}finally{setStatus("");ref.current=null;}
 }
 return <fieldset className="ws-export ws-no-print"><legend>{statement?"Export query result":"Export dataset view"}</legend>
 <select aria-label="Export format" value={format} onChange={e=>setFormat(e.target.value)}>{["csv","xlsx","json","parquet"].map(f=><option key={f} value={f}>{f.toUpperCase()}</option>)}</select>
 <button className="ws-tool" disabled={!!status} onClick={run}>Download data</button>{status&&<><span role="status">{status}</span><button onClick={()=>ref.current?.abort()}>Cancel export</button></>}{error&&<span role="alert">{error}</span>}</fieldset>;
}
