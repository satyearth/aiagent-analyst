"use client";
import Link from "next/link";
import { useEffect,useState } from "react";
import type { Dataset } from "@/lib/data/catalog";
import { aggregate,aggregates,recommend,statistics,temporal,type Filter,type Mapping,type Result } from "@/lib/data/analytics";
import { useDatasets } from "./datasets";
import { Chart } from "./chart";

export const kinds=["bar","line","area","pie","donut","scatter","histogram","heatmap","box","table","kpi"];
export function Choice({label,value,options,onChange}:{label:string;value:string;options:string[];onChange:(v:string)=>void}){
  return <label>{label}<select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map(v=><option key={v}>{v}</option>)}</select></label>;
}
export function MapControls({data,m,change,disabled=false}:{data:Dataset;m:Mapping;disabled?:boolean;change:(m:Mapping)=>void}){
  const cols=data.columns.map(c=>c.name);
  return <fieldset disabled={disabled}><legend>Field mapping</legend>{([
    ["Chart","kind",kinds],["Dimension","dimension",cols],["Measure","measure",cols],["Second field","second",cols],
    ["Aggregation","aggregation",Array.from(aggregates)],["Sort","sort",["descending","ascending","dimension"]]
  ] as [string,keyof Mapping,string[]][]).map(([label,key,options])=><Choice key={key} label={label} value={m[key]} options={options} onChange={v=>change({...m,[key]:v})}/>)}</fieldset>;
}
export function Filters({data,filters,change}:{data:Dataset;filters:Filter[];change:(v:Filter[])=>void}){
  const [field,setField]=useState(data.columns[0].name),[value,setValue]=useState("");
  const dates=data.columns.filter(c=>temporal(c.type)).map(c=>c.name);
  const [date,setDate]=useState(dates[0]??"");
  function range(mode:Filter["mode"],value:string){change([...filters.filter(f=>f.mode!==mode),{field:date,mode,value}].filter(f=>f.value));}
  return <fieldset><legend>Filters</legend><Choice label="Filter field" value={field} options={data.columns.map(c=>c.name)} onChange={setField}/>
    <label>Equals<input value={value} onChange={e=>setValue(e.target.value)}/></label><button disabled={!value} onClick={()=>change([...filters.filter(f=>f.field!==field||f.mode!=="equals"),{field,value,mode:"equals"}])}>Apply filter</button>
    {!!dates.length && <><Choice label="Date field" value={date} options={dates} onChange={v=>{setDate(v);change(filters.filter(f=>f.mode==="equals"));}}/>
    {(["from","until"] as const).map(mode=><label key={mode}>{mode}<input type="date" value={filters.find(f=>f.mode===mode)?.value??""} onChange={e=>range(mode,e.target.value)}/></label>)}</>}
    {filters.map((f,i)=><button key={i} onClick={()=>change(filters.filter((_,j)=>i!==j))}>{f.field} {f.mode} {f.value} ×</button>)}</fieldset>;
}
export function Analytics(){const {active}=useDatasets();return <><h1>Analytics</h1>{active?<Explore key={active.id} data={active}/>:<Link href="/workspace/import-data">Import a dataset to explore</Link>}</>;}
function Explore({data}:{data:Dataset}){
 const [m,setM]=useState(()=>recommend(data)),[filters,setFilters]=useState<Filter[]>([]);
 const [output,setOutput]=useState<{stats:Result;chart:Result}>(),[error,setError]=useState("");
 useEffect(()=>{let live=true;const timer=setTimeout(()=>{setError("");setOutput(undefined);Promise.all([statistics(data,m.measure,m.second,filters),aggregate(data,m,filters)])
 .then(([stats,chart])=>{if(live)setOutput({stats,chart});}).catch(e=>{if(live)setError(String(e));});},60);return ()=>{live=false;clearTimeout(timer);};},[data,m,filters]);
 return <section className="ws-panel ws-data ws-controls"><h2>{data.name}</h2><p>{data.rowCount.toLocaleString()} rows · {data.columns.length} columns · Recommended {recommend(data).kind} chart</p>
 <Filters data={data} filters={filters} change={setFilters}/><MapControls data={data} m={m} change={setM}/>
 {error?<p role="alert">{error}</p>:output?<><Chart kind={m.kind} result={output.chart}/><h2>Descriptive statistics · {m.measure}</h2>
 <dl className="ws-statistics">{output.stats.columns.map((c,i)=><div key={c}><dt>{c.replaceAll("_"," ")}</dt><dd>{output.stats.rows[0][i]??"—"}</dd></div>)}</dl><p>Pearson correlation uses {m.second}. Quartiles and outlier fences use finite numeric values.</p></>:<p role="status">Aggregating local data…</p>}
 <p><Link href="/workspace/data-preview">Inspect dataset rows</Link></p></section>;
}
