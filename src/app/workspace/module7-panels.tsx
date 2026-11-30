"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Dataset } from "@/lib/data/catalog";
import { aggregate, numeric, recommend, temporal, type Filter, type Result } from "@/lib/data/analytics";
import { compareAnalysis, describe, groupAnalysis, groupViews, largestPeriodMovement, periodContributors, periods, pivotAnalysis, summaryMethods, timeSeries, timeSignals, underlying, type Comparison, type GroupOptions, type Measure, type Period } from "@/lib/data/module7-core";
import { Chart, ResultTable } from "./chart";

export interface AnalysisProps { data: Dataset; filters: Filter[]; onResult: (result: Result) => void; }

export function FieldChoice({label,value,options,change,empty}:{
  label:string; value:string; options:string[]; change:(value:string)=>void; empty?:string;
}) {
  return <label>{label}<select aria-label={label} value={value} onChange={e=>change(e.target.value)}>
    {empty&&<option value="">{empty}</option>}
    {options.map(option=><option key={option}>{option}</option>)}
  </select></label>;
}

export function AnalysisJob<T extends Result>({children, run, accept, label="Run analysis"}:{
  children?:(result:T)=>ReactNode; run:(signal:AbortSignal)=>Promise<T>; accept?:(result:T)=>void; label?:string;
}) {
  const [output,setOutput]=useState<T>(),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const job=useRef<AbortController>(null);
  useEffect(()=>()=>job.current?.abort(),[]);
  async function start(){
    job.current?.abort();
    const controller=new AbortController();
    job.current=controller;setOutput(undefined);setMessage("");setBusy(true);
    const timer=window.setTimeout(()=>controller.abort(new Error("Analysis exceeded 45 seconds.")),45000);
    try{
      const result=await run(controller.signal);
      if(job.current===controller&&!controller.signal.aborted){setOutput(result);accept?.(result);}
    }catch(e){if(job.current===controller)setMessage(controller.signal.aborted?String(controller.signal.reason?.message??"Analysis cancelled."):String(e));}
    finally{window.clearTimeout(timer);if(job.current===controller)setBusy(false);}
  }
  function cancel(){job.current?.abort();job.current=null;setBusy(false);setMessage("Analysis cancelled.");}
  return <>
    <div className="ws-bar-group"><button className="ws-primary" disabled={busy} onClick={()=>void start()}>{label}</button>
    {busy&&<><span role="status">Calculating locally…</span><button className="ws-tool" onClick={cancel}>Cancel analysis</button></>}</div>
    {message&&<p role="alert">{message}</p>}
    {output&&(children?.(output)??<ResultTable result={output}/>)}
  </>;
}

export function MeasureInputs({data,value,change,prefix="",custom=true}:{data:Dataset;value:Measure;change:(m:Measure)=>void;prefix?:string;custom?:boolean}) {
  return <>
    <FieldChoice label={prefix+"Measure field"} value={value.column} options={data.columns.map(c=>c.name)} change={column=>change({...value,column})}/>
    <FieldChoice label={prefix+"Summary method"} value={value.method} options={[...summaryMethods,...custom?["custom"]:[]]} change={method=>change({...value,method})}/>
    {value.method==="custom"&&<label>{prefix}Aggregate formula<input aria-label={prefix+"Aggregate formula"} placeholder='SUM("Amount") / NULLIF(COUNT(*), 0)' value={value.expression??""} onChange={e=>change({...value,expression:e.target.value})}/></label>}
  </>;
}

export interface DescriptiveSettings { percentile:string; weight:string }

export function Descriptive({data,filters,onResult,column,settings,changeSettings}:AnalysisProps&{
  column:string; settings:DescriptiveSettings; changeSettings:(settings:DescriptiveSettings)=>void;
}){
  const {percentile,weight}=settings;
  return <section className="ws-panel ws-data ws-controls"><h2>Additional statistics</h2>
    <fieldset><legend>{column}</legend><label>Custom percentile<input aria-label="Custom percentile" type="number" min="0" max="100" value={percentile} onChange={e=>changeSettings({...settings,percentile:e.target.value})}/></label>
      <FieldChoice label="Weight field" value={weight} options={data.columns.filter(c=>numeric(c.type)).map(c=>c.name)} change={weight=>changeSettings({...settings,weight})} empty="Unweighted"/>
    </fieldset>
    <p>Numeric statistics exclude missing and non-finite values. A weighted average requires nonnegative weights with a positive sum. Geometric mean requires positive observations. Blank cells indicate undefined statistics.</p>
    <AnalysisJob key={JSON.stringify([column,percentile,weight,filters])} label="Calculate statistics" accept={onResult}
      run={signal=>describe(data,column,filters,percentile.trim()?Number(percentile):NaN,weight,signal)}/>
  </section>;
}

export const defaultMeasure = (data:Dataset):Measure => ({column:recommend(data).measure,method:recommend(data).aggregation});
export function Grouped({data,filters,onResult,options,setOptions,onCrossFilter}:AnalysisProps&{options:GroupOptions;setOptions:(c:GroupOptions)=>void;onCrossFilter:(filters:Filter[])=>void}){
  const presentation=options.presentation??"Grouped bars";
  const [drill,setDrill]=useState<{field:string;value:string}[]>([]);
  const [picked,pick]=useState<string|null>(null),[records,setRecords]=useState<Result>();
  const cols=data.columns.map(c=>c.name);
  const shown=options.groups.slice(Math.min(drill.length,options.groups.length-1));
  const scoped=[...filters,...drill.map(d=>({...d,mode:"equals" as const}))];
  function apply(next:GroupOptions){setDrill([]);pick(null);setRecords(undefined);setOptions(next);}
  return <section className="ws-panel ws-data ws-controls"><h2>Grouped exploration</h2>
    <fieldset><legend>Groups and measures</legend>
      {options.groups.map((g,i)=><div className="ws-bar-group" key={i}><FieldChoice label={"Group "+(i+1)} value={g} options={cols.filter(c=>c===g||!options.groups.includes(c))}
        change={value=>apply({...options,groups:options.groups.map((c,j)=>i===j?value:c)})}/>
        {i>0&&<button onClick={()=>apply({...options,groups:options.groups.filter((_,j)=>i!==j)})}>Remove group {i+1}</button>}</div>)}
      {options.groups.length<Math.min(4,cols.length)&&<button onClick={()=>apply({...options,groups:[...options.groups,cols.find(c=>!options.groups.includes(c))!]})}>Add group</button>}
      {options.measures.map((m,i)=><div className="ws-bar-group" key={i}><MeasureInputs data={data} value={m} prefix={"Measure "+(i+1)+" · "} change={value=>apply({...options,measures:options.measures.map((item,j)=>i===j?value:item)})}/>
        {i>0&&<button onClick={()=>apply({...options,measures:options.measures.filter((_,j)=>i!==j)})}>Remove measure {i+1}</button>}</div>)}
      {options.measures.length<4&&<button onClick={()=>apply({...options,measures:[...options.measures,defaultMeasure(data)]})}>Add measure</button>}
      <FieldChoice label="Group ordering" value={options.order} options={["top","bottom","label"]} change={order=>apply({...options,order:order as GroupOptions["order"]})}/>
      <label>Group limit<input aria-label="Group limit" type="number" min="1" max="200" value={options.limit} onChange={e=>apply({...options,limit:Number(e.target.value)})}/></label>
      <label><input type="checkbox" checked={options.totals} onChange={e=>apply({...options,totals:e.target.checked})}/>Subtotals and grand total</label>
      <FieldChoice label="Explore view" value={presentation} options={[...groupViews]} change={value=>{
        pick(null);setRecords(undefined);setOptions({...options,presentation:value as GroupOptions["presentation"]});
      }}/>
    </fieldset>
    {drill.length>0&&<p>{drill.map(d=>d.field+" = "+d.value).join(" / ")} <button className="ws-tool" onClick={()=>{setDrill(drill.slice(0,-1));pick(null);setRecords(undefined);}}>Drill up</button></p>}
    <AnalysisJob key={JSON.stringify([options,presentation,scoped])} label="Run exploration" accept={onResult} run={async signal=>{
      if(presentation==="Histogram"||presentation==="Box plot"){
        const m={...recommend(data),dimension:shown[0],measure:options.measures[0].column,kind:presentation==="Histogram"?"histogram":"box"};
        return aggregate(data,m,scoped,undefined,undefined,signal);
      }
      const result=await groupAnalysis(data,{...options,groups:shown,measures:presentation==="Frequency"?[{column:shown[0],method:"count"}]:options.measures},scoped,signal);
      return presentation==="Pivot"?pivotAnalysis(result,shown.length):result;
    }}>{result=>{
      const grouped=["Grouped bars","Frequency"].includes(presentation);
      const selected=grouped&&picked!==null?result.rows.find(row=>row[0]===picked&&row.at(-1)==="Detail"):undefined;
      const chart=grouped?{columns:[shown[0],result.columns[shown.length]],rows:result.rows.filter(r=>r.at(-1)==="Detail").map(r=>[r[0],r[shown.length]])}:result;
      const kind=presentation==="Histogram"?"histogram":presentation==="Box plot"?"box":"bar";
      return <>
        {presentation!=="Pivot"&&<Chart kind={kind} result={chart} onPick={grouped?value=>{pick(value);setRecords(undefined);}:undefined}/>}
        {grouped&&<div className="ws-bar-group">
          <FieldChoice label="Inspect group" value={picked??""} options={[...new Set(chart.rows.map(r=>r[0]).filter((v):v is string=>v!==null))]} change={v=>{pick(v||null);setRecords(undefined);}} empty="All groups"/>
          {selected&&<button className="ws-tool" onClick={()=>onCrossFilter([...drill,{field:shown[0],value:picked!}].map(item=>({...item,mode:"equals"})))}>Cross-filter analytics</button>}
          {selected&&shown.length>1&&<button className="ws-tool" onClick={()=>{setDrill([...drill,{field:shown[0],value:picked!}]);pick(null);setRecords(undefined);}}>Drill down</button>}
          <button className="ws-tool" onClick={()=>void underlying(data,scoped,selected?{fields:[shown[0]],values:[picked]}:undefined).then(setRecords).catch(()=>setRecords({columns:["Preview"],rows:[["Records could not be loaded."]]}))}>View underlying records</button>
        </div>}
        <ResultTable result={selected?{...result,rows:result.rows.filter(r=>r[0]===picked||r.at(-1)==="Grand total")}:result}/>
        {records&&<><h3>Underlying records · up to 100</h3><ResultTable result={records}/></>}
        {presentation==="Pivot"&&<p>Pivot uses the first measure and the displayed group limit.</p>}
      </>;
    }}</AnalysisJob>
  </section>;
}

export interface TimeSettings { date:string; measure:Measure; period:Period; fiscal:number; window:number; missing:"gap"|"zero"; contributionField?:string }
export function defaultTime(data:Dataset):TimeSettings {
  return {date:data.columns.find(c=>temporal(c.type))?.name??"", measure:defaultMeasure(data), period:"month",fiscal:1,window:3,missing:"gap"};
}
export function TimeAnalysis({data,filters,onResult,settings,change}:Omit<AnalysisProps,"onResult">&{settings:TimeSettings;change:(s:TimeSettings)=>void;onResult:(result:Result,contributors?:Result)=>void}){
  const dates=data.columns.filter(c=>temporal(c.type)).map(c=>c.name);
  const categories=data.columns.filter(c=>c.type==="VARCHAR"||c.type==="BOOLEAN").map(c=>c.name);
  const contributionField=settings.contributionField??categories[0]??"";
  if(!dates.length)return <p>This dataset needs a date or timestamp field. Convert a date field in Cleaning Studio to analyze it here.</p>;
  return <section className="ws-panel ws-data ws-controls"><h2>Time series</h2>
    <fieldset><legend>Periods and measure</legend>
      <FieldChoice label="Timeline field" value={settings.date} options={dates} change={date=>change({...settings,date})}/>
      <MeasureInputs data={data} value={settings.measure} change={measure=>change({...settings,measure})} custom={false}/>
      <FieldChoice label="Time interval" value={settings.period} options={[...periods]} change={period=>change({...settings,period:period as Period})}/>
      <label>Fiscal start month<input aria-label="Fiscal start month" type="number" min="1" max="12" value={settings.fiscal} onChange={e=>change({...settings,fiscal:Number(e.target.value)})}/></label>
      <label>Moving window<input aria-label="Moving window" type="number" min="2" max="365" value={settings.window} onChange={e=>change({...settings,window:Number(e.target.value)})}/></label>
      <FieldChoice label="Contribution breakdown" value={contributionField} options={categories} change={contributionField=>change({...settings,contributionField})} empty="No breakdown"/>
      <FieldChoice label="Empty periods" value={settings.missing} options={["gap","zero"]} change={missing=>change({...settings,missing:missing as TimeSettings["missing"]})}/>
    </fieldset>
    <p>Set date bounds under Filters. Partial boundary periods are marked and suppressed in growth comparisons. Weeks start Monday and annual weekly comparisons use a 52-week lag. Cumulative totals apply to sums and counts over the displayed range. Use daily periods for exact month- and quarter-to-date totals.</p>
    <AnalysisJob<Result & {contributors?:Result}> key={JSON.stringify([settings,filters,contributionField])} label="Calculate time series"
      accept={result=>onResult(result, result.contributors)}
      run={async signal=>{
        const result = await timeSeries(data,settings.date,settings.measure,settings.period,filters,settings.fiscal,settings.window,settings.missing,signal);
        const movement = largestPeriodMovement(result);
        const contributors = movement && contributionField && ["sum","count"].includes(settings.measure.method)
          ? await periodContributors(data,filters,settings.date,contributionField,settings.measure,settings.period,movement,signal)
          : undefined;
        return { ...result, contributors };
      }}>
      {result=><><Chart kind="line" result={{columns:["Period","Value"],rows:result.rows.map(r=>r.slice(0,2))}}/><TimeInterpretation result={result} period={settings.period}/><ResultTable result={result}/>
        {result.contributors?.rows.length ? <><h3>Largest group changes</h3><ResultTable result={result.contributors}/></> : null}
      </>}
    </AnalysisJob>
  </section>;
}

function TimeInterpretation({result,period}:{result:Result;period:Period}) {
  const {values,seasonal,seasonalStrength,seasonalText}=timeSignals(result,period);
  const first=values[0],last=values.at(-1);
  return <p>{values.length>=2&&"First and last complete observations were "+first+" and "+last+". "}{seasonal>1&&(seasonalText?seasonalText+(seasonalStrength!>=.65?" A repeating pattern is worth investigating.":" The rule found no strong repeat."):"Seasonality needs three complete cycles with no gaps and corresponding variation.")}</p>;
}

export function defaultCompare(data:Dataset):Comparison {
  return {mode:"dataset",measure:defaultMeasure(data),referenceColumn:"",group:recommend(data).dimension,left:"",right:"",date:defaultTime(data).date,unit:"",confirmed:false,percentage:false};
}
export function Comparisons({data,filters,onResult,datasets,settings,change}:AnalysisProps&{datasets:Dataset[];settings:Comparison;change:(s:Comparison)=>void}){
  const references=datasets.filter(d=>d.id!==data.id);
  const reference=references.find(d=>d.id===settings.referenceId);
  function edit(p:Partial<Comparison>){change({...settings,...p});}
  return <section className="ws-panel ws-data ws-controls"><h2>Comparisons</h2>
    <fieldset><legend>Compatible measures</legend>
      <FieldChoice label="Compare by" value={settings.mode} options={["dataset","category","period","year-over-year","target","budget","benchmark"]} change={v=>edit({mode:v as Comparison["mode"],referenceColumn:"",confirmed:false})}/>
      <MeasureInputs data={data} value={settings.measure} change={measure=>edit({measure,confirmed:false})} custom={false}/>
      {settings.mode==="dataset"&&<label>Reference dataset or version<select aria-label="Reference dataset or version" value={reference?.id??""} onChange={e=>edit({referenceId:e.target.value,referenceColumn:"",confirmed:false})}><option value="">Select another version or dataset</option>{references.map(d=><option key={d.id} value={d.id}>{d.name}{d.step?" · "+d.step.label:""}</option>)}</select></label>}
      {settings.mode==="category"&&<><FieldChoice label="Comparison group" value={settings.group} options={data.columns.map(c=>c.name)} change={group=>edit({group})}/><label>Current group value<input value={settings.left} onChange={e=>edit({left:e.target.value})}/></label></>}
      {["period","year-over-year"].includes(settings.mode)&&<FieldChoice label="Comparison date field" value={settings.date} options={data.columns.filter(c=>temporal(c.type)).map(c=>c.name)} change={date=>edit({date})}/>}
      {["dataset","target","budget"].includes(settings.mode)&&<FieldChoice label="Reference measure" value={settings.referenceColumn} options={(settings.mode==="dataset"?reference?.columns??[]:data.columns).map(c=>c.name)} change={referenceColumn=>edit({referenceColumn,confirmed:false})} empty="Choose a field"/>}
      {(settings.mode==="category"||settings.mode==="benchmark"||(["target","budget"].includes(settings.mode)&&!settings.referenceColumn))&&<label>Reference value<input value={settings.right} onChange={e=>edit({right:e.target.value})}/></label>}
      <label>Comparable unit or currency<input aria-label="Comparable unit or currency" value={settings.unit} onChange={e=>edit({unit:e.target.value,confirmed:false})}/></label>
      <label><input type="checkbox" checked={settings.confirmed} onChange={e=>edit({confirmed:e.target.checked})}/>Same units, currency and aggregation grain</label>
      <label><input type="checkbox" checked={settings.percentage} onChange={e=>edit({percentage:e.target.checked})}/>Values are already percentages (0–100 scale)</label>
    </fieldset>
    <p>Percentage differences use the absolute baseline. A zero baseline leaves the percentage difference undefined. Period comparisons use the date bounds set in Filters.</p>
    <AnalysisJob key={JSON.stringify([settings,filters,reference?.id,reference?.storageKey])} label="Calculate comparison" accept={onResult} run={signal=>compareAnalysis(data,reference,settings,filters,signal)}>
      {result=><><Chart kind="bar" result={{columns:["Series","Value"],rows:[[result.rows[0][0],result.rows[0][3]],[result.rows[0][1],result.rows[0][4]]]}}/><ResultTable result={result}/></>}
    </AnalysisJob>
  </section>;
}
