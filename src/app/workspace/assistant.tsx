"use client";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {useDatasets} from "./datasets";
import {editDataset,readDataset,emptyBook,type Dataset} from "@/lib/data/catalog";
import {answer,type Message} from "@/lib/data/assistant";
import {newWidget,querySchema} from "@/lib/data/boards";
import {recommend} from "@/lib/data/analytics";
import {Chart,ResultTable} from "./chart";

export function Assistant(){const {active}=useDatasets();return <><h1>Smart Assistant</h1>{active?<Conversation key={active.id} data={active}/>:<Link href="/workspace/import-data">Import a dataset to ask a question</Link>}</>;}
function Conversation({data}:{data:Dataset}){
  const [messages,setMessages]=useState<Message[]>([]),[question,setQuestion]=useState(""),[model,setModel]=useState("SmolLM2-360M-Instruct-q4f32_1-MLC");
  const [gpu,setGpu]=useState(false),[ready,setReady]=useState(false),[busy,setBusy]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const worker=useRef<Worker|null>(null),controller=useRef<AbortController|null>(null);
  const pending=useRef<{resolve:(s:string)=>void;reject:(e:Error)=>void}|null>(null);
  useEffect(()=>{let live=true;readDataset(data.id).then(d=>{if(live)setMessages(d?.conversation??[]);}).catch(e=>{if(live)setError(String(e));});
    navigator.gpu?.requestAdapter().then(a=>{if(live)setGpu(!!a);}).catch(()=>{});
    return ()=>{live=false;worker.current?.terminate();controller.current?.abort();pending.current?.reject(new Error("Cancelled."));};
  },[data.id]);
  function stop(){worker.current?.terminate();worker.current=null;pending.current?.reject(new Error("Cancelled."));pending.current=null;controller.current?.abort();setReady(false);setBusy("");}
  function load(){
    stop();setError("");setBusy("Starting model download…");
    const w=new Worker(new URL("../../lib/data/model.worker.ts",import.meta.url));worker.current=w;
    w.onerror=e=>{setError(e.message||"Model worker failed.");stop();};
    w.onmessage=({data:r})=>{if(r.error){setError(r.error);stop();}else if(r.progress)setBusy(r.progress);else if(r.ready){setReady(true);setBusy("");}else if(typeof r.sql==="string"){pending.current?.resolve(r.sql);pending.current=null;}};
    w.postMessage({model});
  }
  async function ask(){
    const c=new AbortController();controller.current=c;setBusy("Answering locally…");setError("");setNotice("");
    const timer=setTimeout(()=>{c.abort();pending.current?.reject(new Error("Question timed out."));if(pending.current)stop();},60000);
    try{
      const sql=ready&&!/clean|quality|missing|anomal|outlier/i.test(question)?await new Promise<string>((resolve,reject)=>{pending.current={resolve,reject};worker.current!.postMessage({question,columns:data.columns});}):undefined;
      const m=await answer(data,question,c.signal,sql);c.signal.throwIfAborted();
      const record=await editDataset(data.id,d=>({conversation:[...(d.conversation??[]),m].slice(-50)}));
      setMessages(record.conversation!);setQuestion("");
    }catch(e){setError(String(e));}finally{clearTimeout(timer);setBusy("");}
  }
  async function remove(id?:string){
    try{const d=await editDataset(data.id,r=>({conversation:id?r.conversation?.filter(m=>m.id!==id):[]}));setMessages(d.conversation??[]);}catch(e){setError(String(e));}
  }
  async function pin(m:Message){
    if(!m.sql||!confirm("Add this query and chart to the current dashboard?"))return;
    try{
      const q={id:crypto.randomUUID(),name:m.question,sql:m.sql};
      const schema=await querySchema(data,q);
      await editDataset(data.id,d=>{
        const items=[...(d.boards?.items??[])],index=items.findIndex(b=>b.id===d.boards?.active);
        const board=index<0?{id:crypto.randomUUID(),name:"Assistant charts",filters:[],widgets:[]}:items[index];
        const w=newWidget(schema,Math.max(0,...board.widgets.map(w=>w.y+w.h)));
        w.mapping=recommend(schema);w.mapping.kind=m.mapping?.kind??w.mapping.kind;
        w.queryId=q.id;w.title=m.question;
        items[index<0?items.length:index]={...board,widgets:[...board.widgets,w]};
        const book=d.queries??emptyBook;return {boards:{active:board.id,items},queries:{...book,saved:[...book.saved,q]}};
      });setNotice("Chart added to Dashboard Builder.");
    }catch(e){setError(String(e));}
  }
  return <section className="ws-panel ws-data ws-controls"><h2>{data.name} · {ready?"Local AI":"Rule-based"} mode</h2>
    <details><summary>Optional WebGPU model</summary><p>{gpu?"WebGPU adapter available.":"WebGPU unavailable. Rule-based questions run locally."} Model weights require hundreds of MB of storage and GPU memory. The first load downloads public model assets and caches them locally.</p>
    <fieldset><label>Model<select disabled={!!busy||ready} value={model} onChange={e=>setModel(e.target.value)}>{["SmolLM2-360M-Instruct-q4f32_1-MLC","SmolLM2-360M-Instruct-q4f16_1-MLC"].map(m=><option key={m}>{m}</option>)}</select></label>
    <button disabled={!gpu||!!busy||ready} onClick={load}>Download or load cached model</button>{ready&&<button onClick={stop}>Unload model</button>}</fieldset></details>
    <fieldset><label>Dataset question<input maxLength={2000} value={question} onChange={e=>setQuestion(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!busy&&question.trim())void ask();}} placeholder="Average revenue by region"/></label>
    <button disabled={!!busy||!question.trim()} onClick={ask}>Ask</button>{busy&&<button onClick={stop}>Cancel</button>}
    {!!messages.length&&<button onClick={()=>{if(confirm("Clear this dataset’s conversation?"))void remove();}}>Clear history</button>}</fieldset>
    {busy&&<p role="status">{busy}</p>}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {[...messages].reverse().map(m=><section key={m.id} className="ws-answer"><h3>{m.question}</h3><small>{m.mode}</small><p>{m.answer}</p>
    {m.sql&&<details><summary>Executed SQL</summary><pre>{m.sql}</pre></details>}{m.result&&<ResultTable result={m.result}/>}
    {m.mapping&&m.result&&<Chart kind={m.mapping.kind} result={m.result}/>}
    {m.mapping&&<p>Recommended chart · {m.mapping.kind} by {m.mapping.dimension}</p>}
    {m.cleaning&&<Link href="/workspace/cleaning-studio">Review suggested changes in Cleaning Studio</Link>}
    <fieldset>{m.sql&&<button onClick={()=>pin(m)}>Add dashboard chart</button>}<button onClick={()=>remove(m.id)}>Delete message</button></fieldset></section>)}
    </section>;
}
