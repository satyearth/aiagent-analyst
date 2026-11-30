"use client";

import {useEffect,useRef,useState} from "react";
import {runStudio,type Parameters,type StudioView,type StudioResult} from "@/lib/data/studio-sql";
import type {Dataset} from "@/lib/data/catalog";
import {ResultTable} from "./chart";

type Row=(string|null)[];
type Finding={left:StudioResult;right:StudioResult;mismatches:number;schema:boolean;details:Row[]};
function compare(left:StudioResult,right:StudioResult,mode:string,tolerance:number,key:string):Finding{
  const schema=JSON.stringify(left.columns)===JSON.stringify(right.columns)&&JSON.stringify(left.types)===JSON.stringify(right.types);
  const equal=(a:Row,b:Row)=>a.length===b.length&&a.every((value,i)=>{
    if(value===b[i])return true;
    if(value===null||b[i]===null||!value.trim()||!b[i]?.trim())return false;
    const numeric=/INT|DECIMAL|DOUBLE|FLOAT|REAL/;
    if(!numeric.test(left.types[i])||!numeric.test(right.types[i]))return false;
    const x=Number(value),y=Number(b[i]);return tolerance>0&&Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=tolerance;
  });
  let mismatches=0;
  const details:Row[]=[];
  function add(a?:Row,b?:Row){mismatches++;if(details.length<25)details.push([a?JSON.stringify(a):null,b?JSON.stringify(b):null]);}
  if(mode==="order"){
    for(let i=0;i<Math.max(left.rows.length,right.rows.length);i++)if(!left.rows[i]||!right.rows[i]||!equal(left.rows[i],right.rows[i]))add(left.rows[i],right.rows[i]);
  }else if(mode==="key"){
    if(!key.trim()||!left.columns.includes(key)||!right.columns.includes(key))throw new Error("Choose an exact key column in both queries.");
    const build=(result:StudioResult)=>{
      const location=result.columns.indexOf(key), map=new Map<string,Row>();
      for(const row of result.rows){const value=row[location];if(value===null||map.has(value))throw new Error("Comparison keys must be unique and non-null.");map.set(value,row);}
      return map;
    };
    const a=build(left),b=build(right);
    for(const k of new Set([...a.keys(),...b.keys()])){const x=a.get(k),y=b.get(k);if(!x||!y||!equal(x,y))add(x,y);}
  }else if(tolerance===0){
    const buckets=new Map<string,Row[]>();
    for(const row of right.rows){const label=JSON.stringify(row);const bucket=buckets.get(label);if(bucket)bucket.push(row);else buckets.set(label,[row]);}
    for(const row of left.rows){const bucket=buckets.get(JSON.stringify(row));if(bucket?.length)bucket.pop();else add(row);}
    for(const bucket of buckets.values())for(const row of bucket)add(undefined,row);
  }else{
    if(Math.max(left.rows.length,right.rows.length)>200)throw new Error("Use at most 200 rows for tolerant, order-independent matching.");
    const matched=new Int32Array(right.rows.length).fill(-1);
    function assign(i:number,seen:Set<number>):boolean{
      return right.rows.some((row,j)=>{
        if(seen.has(j)||!equal(left.rows[i],row))return false;
        seen.add(j);
        if(matched[j]!==-1&&!assign(matched[j],seen))return false;
        matched[j]=i;return true;
      });
    }
    for(let i=0;i<left.rows.length;i++)if(!assign(i,new Set()))add(left.rows[i]);
    matched.forEach((i,j)=>{if(i===-1)add(undefined,right.rows[j]);});
  }
  return {left,right,mismatches,schema,details};
}
export function StudioCompare({data,datasets,source,parameters,views,claim,release}:{data:Dataset;datasets:Dataset[];source:string;parameters:Parameters;views:StudioView[];claim:()=>boolean;release:()=>void}){
  const [candidate,setCandidate]=useState(""),[mode,setMode]=useState("order"),[tolerance,setTolerance]=useState("0"),[key,setKey]=useState("");
  const [busy,setBusy]=useState(false),[result,setResult]=useState<Finding>(),[error,setError]=useState("");
  const request=useRef<AbortController>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  async function run(){
    if(!claim()){setError("Wait for the running query.");return;}
    const controller=new AbortController();request.current=controller;setBusy(true);setResult(undefined);setError("");
    const timer=setTimeout(()=>controller.abort(),30000);
    try{
      const t=Number(tolerance);
      if(!Number.isFinite(t)||t<0)throw new Error("Enter a nonnegative finite tolerance.");
      const [left]=await runStudio(data,datasets,source,parameters,controller.signal,"query",false,views);
      const [right]=await runStudio(data,datasets,candidate,parameters,controller.signal,"query",false,views);
      setResult(compare(left,right,mode,t,key));
    }catch(e){setError(controller.signal.aborted?"Comparison cancelled.":String(e));}
    finally{clearTimeout(timer);request.current=null;setBusy(false);release();}
  }
  const lines=source.split("\n"),other=candidate.split("\n");
  return <details><summary>Compare queries</summary>
    <div className="ws-split-grid"><pre className="ws-studio-plan" aria-label="Original SQL">{source}</pre>
      <label>Comparison SQL<textarea aria-label="Comparison SQL" rows={5} value={candidate} onChange={e=>setCandidate(e.target.value)}/></label></div>
    {candidate&&<details><summary>Changed SQL lines</summary><ResultTable result={{columns:["Line","Original","Comparison"],rows:Array.from({length:Math.max(lines.length,other.length)},(_,i)=>[String(i+1),lines[i]??null,other[i]??null]).filter(r=>r[1]!==r[2]).slice(0,100)}}/></details>}
    <fieldset disabled={busy}><legend>Result matching</legend>
      <label>Match rows<select aria-label="Comparison mode" value={mode} onChange={e=>setMode(e.target.value)}><option value="order">In order</option><option value="bag">Ignore order, include duplicates</option><option value="key">By unique key</option></select></label>
      <label>Numeric tolerance<input type="number" min="0" step="any" value={tolerance} onChange={e=>setTolerance(e.target.value)}/></label>
      {mode==="key"&&<label>Key column<input value={key} onChange={e=>setKey(e.target.value)}/></label>}
      <button disabled={!candidate.trim()} onClick={()=>void run()}>Run comparison</button>
    </fieldset>
    {busy&&<button onClick={()=>request.current?.abort()}>Cancel comparison</button>}
    {error&&<p role="alert">{error}</p>}
    {result&&<section aria-label="Query comparison results">
      <p>{result.left.truncated||result.right.truncated||result.left.cellsTruncated||result.right.cellsTruncated?"Comparison uses bounded previews.":"Complete result comparison."} {result.schema?"Schemas match.":"Schemas differ."} {result.mismatches} unmatched rows.</p>
      <ResultTable result={{columns:["Query","Rows compared","Execution (ms)","Schema"],rows:[["Original",String(result.left.rows.length),result.left.elapsed.toFixed(1),result.left.columns.join(", ")],["Comparison",String(result.right.rows.length),result.right.elapsed.toFixed(1),result.right.columns.join(", ")]]}}/>
      {result.details.length>0&&<ResultTable result={{columns:["Original row","Comparison row"],rows:result.details}}/>}
    </section>}
  </details>;
}
