"use client";

import { ImportState, LoadingState } from "./workspace-state";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { editDataset, readDataset, updateBoards, type Dataset } from "@/lib/data/catalog";
import { newWidget } from "@/lib/data/boards";
import { aggregate, aggregates, correlationMatrix, deriveInsights, numeric, recommend, statistics, temporal, type Filter, type Insight, type Mapping, type Result } from "@/lib/data/analytics";
import { groupAnalysis, largestPeriodMovement, timeSignals, type Comparison, type GroupOptions } from "@/lib/data/module7-core";
import { Comparisons, Descriptive, Grouped, TimeAnalysis, defaultCompare, defaultMeasure, defaultTime, type DescriptiveSettings, type TimeSettings } from "./module7-panels";
import { download } from "@/lib/data/download";
import { resultCsv } from "@/lib/data/export";
import { useDatasets } from "./datasets";
import { Chart, ResultTable } from "./chart";
import { BusinessTemplates } from "./module7-business";
import { defaultRelatedSettings, RelatedAnalysis, type RelatedSettings } from "./module7-model";
import { StatisticalAnalysis } from "./module7-statistics";
import { ForecastAnalysis } from "./module7-forecast";
import { WhatIfAnalysis } from "./module7-scenario";
import { AnalyticalTechniques } from "./module7-techniques";
import type { StatSettings } from "@/lib/data/module7-stat-types";

export const kinds = ["bar", "line", "area", "pie", "donut", "treemap", "scatter", "histogram", "heatmap", "box", "table", "kpi"];

export function Choice({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return <label>{label}<select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>{options.map(v => <option key={v}>{v}</option>)}</select></label>;
}

export function MapControls({ data, m, change, disabled = false }: { data: Dataset; m: Mapping; disabled?: boolean; change: (m: Mapping) => void }) {
  const cols = data.columns.map(c => c.name);
  return <fieldset disabled={disabled}><legend>Field mapping</legend>{([
    ["Chart", "kind", kinds],
    ["Dimension", "dimension", cols],
    ["Measure", "measure", cols],
    ["Second field", "second", cols],
    ["Aggregation", "aggregation", Array.from(aggregates)],
    ["Sort", "sort", ["descending", "ascending", "dimension"]],
  ] as [string, keyof Mapping, string[]][]).map(([label, key, options]) =>
    <Choice key={key} label={label} value={m[key]} options={options} onChange={v => change({ ...m, [key]: v })} />)}
  </fieldset>;
}

export function Filters({ data, filters, change }: { data: Dataset; filters: Filter[]; change: (v: Filter[]) => void }) {
  const [field, setField] = useState(data.columns[0].name), [value, setValue] = useState("");
  const [mode,setMode]=useState<Filter["mode"]>("equals");
  const dates = data.columns.filter(c => temporal(c.type)).map(c => c.name);
  const [chosenDate, setDate] = useState(dates[0] ?? "");
  const date = filters.find(f=>f.mode==="from"||f.mode==="until")?.field ?? chosenDate;
  function range(mode: Filter["mode"], value: string) { change([...filters.filter(f => f.mode !== mode), { field: date, mode, value }].filter(f => f.value || f.mode === "missing")); }
  return <fieldset><legend>Filters</legend><Choice label="Filter field" value={field} options={data.columns.map(c => c.name)} onChange={setField} />
    <Choice label="Filter condition" value={mode} options={["equals","contains","at least","at most","missing"]} onChange={v=>setMode(v as Filter["mode"])}/>
    {mode!=="missing"&&<label>{mode==="equals"?"Equals":"Filter value"}<input value={value} onChange={e => setValue(e.target.value)} /></label>}
    <button disabled={!value&&mode!=="missing"} onClick={() => change([...filters.filter(f => f.field !== field || f.mode !== mode), { field, value:mode==="missing"?"":value, mode }])}>Apply filter</button>
    {!!dates.length && <><Choice label="Date field" value={date} options={dates} onChange={v => { setDate(v); change(filters.filter(f => f.mode !== "from" && f.mode !== "until")); }} />
      {(["from", "until"] as const).map(mode => <label key={mode}>{mode}<input type="date" value={filters.find(f => f.mode === mode)?.value ?? ""} onChange={e => range(mode, e.target.value)} /></label>)}</>}
    {filters.map((f, i) => <button key={i} onClick={() => change(filters.filter((_, j) => i !== j))}>{f.field} {f.mode} {f.value} ×</button>)}</fieldset>;
}

const sections = ["Overview","Explore","Time Series","Compare","Statistical Analysis","Forecast","What-If Analysis","Insights"] as const;
type Section = typeof sections[number];
const explorers=["Grouped analysis","Business templates","Related tables","Advanced techniques"] as const;
type Explorer=typeof explorers[number];
interface SavedAnalysis {
  id:string; name:string; section:Section; mapping:Mapping; filters:Filter[]; groups:GroupOptions;
  timeline:TimeSettings; comparison:Comparison; kpis:string[]; statistics?:StatSettings; explorer?:Explorer; related?:RelatedSettings; descriptive?:DescriptiveSettings;
}
interface Evidence extends Insight { key:string; version:string; filters:Filter[]; chart:Result; kind:string; related:Result }
interface AnalyticsMetadata { analyses?:SavedAnalysis[]; insights?:Evidence[] }
interface OverviewOutput { stats:Result; chart:Result; insights:Evidence[] }

export function Analytics() {
  const { active,ready }=useDatasets();
  return <>
    <header className="ws-page-head">
      <div>
        <h1>Analytics</h1>
        <p>Explore distributions, trends, forecasts, statistical tests, and insights locally in DuckDB.</p>
      </div>
    </header>
    {active?<Studio key={active.id+"::"+(active.storageKey??"")} data={active}/>:ready?
      <ImportState module="analytics" message="Explore distributions, trends, comparisons and forecasts with local data." action="Import a dataset to explore" />:<LoadingState>Opening local workspace…</LoadingState>}
  </>;
}

function Studio({data}:{data:Dataset}){
  const {datasets,select,project,refreshAll}=useDatasets();
  const [explorer,setExplorer]=useState<Explorer>("Grouped analysis");
  const [statSettings,setStatSettings]=useState<StatSettings>();
  const [related,setRelated]=useState(defaultRelatedSettings);
  const [descriptive,setDescriptive]=useState<DescriptiveSettings>({percentile:"90",weight:""});
  const [section,setSection]=useState<Section>("Overview"),[mapping,setMapping]=useState(()=>recommend(data));
  const [manualFilters,setFilters]=useState<Filter[]>([]),[refresh,setRefresh]=useState(0);
  const [chartFilters,setChartFilters]=useState<Filter[]>([]);
  const filters=useMemo(()=>[...manualFilters,...chartFilters],[manualFilters,chartFilters]);
  const [groups,setGroups]=useState<GroupOptions>(()=>({groups:[recommend(data).dimension],measures:[defaultMeasure(data)],limit:10,order:"top",totals:true}));
  const [timeline,setTimeline]=useState(()=>defaultTime(data)),[comparison,setComparison]=useState(()=>defaultCompare(data));
  const [kpis,setKpis]=useState(["Rows","Present","Mean","Distinct values"]);
  const [result,setResult]=useState<Result>(),[overview,setOverview]=useState<OverviewOutput>();
  const [notice,setNotice]=useState(""),[error,setError]=useState("");
  const [saved,setSaved]=useState<AnalyticsMetadata>(),[saveName,setSaveName]=useState("");
  const [analysisInsights,setAnalysisInsights]=useState<Evidence[]>([]);
  const [dismissed,setDismissed]=useState<string[]>([]),[inspected,setInspected]=useState<Evidence>();
  const workspace=useRef<HTMLDivElement>(null);
  const version=data.step?.label??(data.isDerived?"Derived dataset":"Original source");
  const datasetRoot=(id:string)=>{
    const seen=new Set<string>();
    let cursor=datasets.find(d=>d.id===id);
    while(cursor?.parentId&&!seen.has(cursor.id)){seen.add(cursor.id);const parent=datasets.find(d=>d.id===cursor!.parentId);if(!parent)break;cursor=parent;}
    return cursor?.id??id;
  };
  const versions=datasets.filter(d=>datasetRoot(d.id)===datasetRoot(data.id));
  const publish=useCallback((next:Result|undefined)=>setResult(next),[]);
  function invalidateFilters(){setAnalysisInsights([]);setResult(undefined);setOverview(undefined);}
  function filtered(next:Filter[]){invalidateFilters();setFilters(next);setChartFilters([]);}
  function crossFilter(next:Filter[]){invalidateFilters();setChartFilters(next);}
  function mapped(next:Mapping){setResult(undefined);setOverview(undefined);setMapping(next);}
  function open(next:Section){setSection(next);setResult(undefined);setInspected(undefined);setError("");}
  useEffect(()=>{
    let live=true;
    void readDataset(data.id).then(record=>{if(live)setSaved((record as (Dataset&AnalyticsMetadata)|undefined)??{});}).catch(e=>{if(live)setError(String(e));});
    return ()=>{live=false;};
  },[data.id]);

  async function persist(change:(previous:AnalyticsMetadata)=>AnalyticsMetadata){
    try{
      const next=await editDataset(data.id,record=>change(record as Dataset&AnalyticsMetadata) as Partial<Dataset>);
      setSaved(next as Dataset&AnalyticsMetadata);setError("");
    }catch(e){setError(String(e));}
  }
  function saveAnalysis(){
    if(!saveName.trim())return;
    const config={id:crypto.randomUUID(),name:saveName.trim().slice(0,80),section,mapping,filters,groups,timeline,comparison,kpis,statistics:statSettings,explorer,related,descriptive};
    void persist(previous=>({analyses:[config,...(previous.analyses??[])].slice(0,30)}));
  }
  function reopen(id:string){
    const config=saved?.analyses?.find(item=>item.id===id);
    if(!config)return;
    const fields=new Set(data.columns.map(c=>c.name));
    const compatible=[config.mapping.dimension,config.mapping.measure,config.mapping.second].every(f=>fields.has(f));
    if(!compatible){setError("This analysis uses fields missing from the current source. Reconfigure the mappings.");return;}
    open(config.section);filtered(config.filters.filter(f=>fields.has(f.field)));setMapping(config.mapping);setGroups(config.groups);
    setExplorer(config.explorer??"Grouped analysis");setStatSettings(config.statistics);setRelated(config.related??defaultRelatedSettings);
    setDescriptive(config.descriptive??{percentile:"90",weight:""});
    setTimeline(config.timeline);setComparison(config.comparison);setKpis(config.kpis);setSaveName(config.name);
  }
  async function pin(){
    try{
      await updateBoards(data.id,previous=>{
        const items=[...previous.items];
        const activeIndex=items.findIndex(board=>board.id===previous.active);
        const active=items[activeIndex];
        const index=active&&JSON.stringify(active.filters)===JSON.stringify(filters)?activeIndex:items.length;
        const board=items[index]??{id:crypto.randomUUID(),name:"Analytics insights",filters:[...filters],widgets:[]};
        const y=Math.max(0,...board.widgets.map(w=>w.y+w.h));
        const title=mapping.aggregation==="count"?"Rows by "+mapping.dimension:`${mapping.measure} (${mapping.aggregation}) by ${mapping.dimension}`;
        items[index]={...board,widgets:[...board.widgets,{...newWidget(data,y),title,mapping:{...mapping}}]};
        return {active:board.id,items};
      });
      setNotice("Chart added to Dashboard Builder.");setError("");
    }catch(e){setError(String(e));}
  }
  function publishWithInsights(next:Result,contributors?:Result){
    publish(next);
    const context={version:data.name+" · "+version,filters,related:next};
    const additions:Evidence[]=[];
    function add(title:string,detail:string,tone:Insight["tone"],chart:Result,kind="line",related=next){
      additions.push({...context,related,title,detail,tone,chart,kind,key:JSON.stringify([data.storageKey??data.id,filters,title,detail])});
    }
    if(section==="Time Series"){
      const chart={columns:next.columns.slice(0,2),rows:next.rows.map(row=>row.slice(0,2))};
      const series=timeSignals(next,timeline.period);
      if(series.seasonalStrength!==null&&series.seasonalStrength>=.65)
        add("Possible seasonality",series.seasonalText+" Compare the same dates across cycles and check for calendar or collection effects. This rule uses a descriptive threshold of 0.65.","neutral",chart);
      const growth=next.rows.filter(row=>row[4]!==null);
      const movement=largestPeriodMovement(next);
      if(movement)
        add("Large period change",movement.current+" changed by "+movement.change.toFixed(1)+"% versus the prior covered period. The rule flags changes at 20% or more. Review volume, missing records and group contributions.",movement.change<0?"warn":"ok",chart);
      const leading=contributors?.rows[0];
      if(leading&&movement&&contributors){
        add("Largest group change",`${leading[0]??"Missing group"} changed by ${leading[1]} for ${timeline.measure.method} ${timeline.measure.column} between ${movement.previous} and ${movement.current}. This group had the largest absolute arithmetic contribution. Review collection coverage and shifts in group mix.`,"neutral",contributors,"bar",contributors);
      }
      if(growth.length>=2){
        const [prior,last]=growth.slice(-2),delta=Number(last[4])-Number(prior[4]);
        if(Math.abs(delta)>=15)add("Growth rate shifted",last[0]+" growth moved "+delta.toFixed(1)+" percentage points from "+prior[0]+". The rule flags shifts of at least 15 points. Check period coverage and category mix.","neutral",chart);
      }
    }
    if(section==="Compare"&&next.rows[0]?.[5]!==null&&next.rows[0]){
      const [current,baseline,unit,actual,expected,delta,pct]=next.rows[0];
      const chart={columns:["Comparison",unit??"Value"],rows:[[current,actual],[baseline,expected]]};
      add("Comparison deviation","The observed value differs from "+baseline+" by "+delta+" "+unit+(pct===null?". The baseline leaves percentage change undefined.":" ("+Number(pct).toFixed(1)+"%).")+" Review matching units, time coverage and segment mix.",Number(delta)<0?"warn":"neutral",chart,"bar");
    }
    if(additions.length)setAnalysisInsights(previous=>[...previous.filter(item=>!additions.some(a=>a.title===item.title)),...additions].slice(-12));
  }
  const overviewReady=section==="Overview"&&!!overview;
  const current=overviewReady?result??overview.chart:result;
  const insightList=[...(overview?.insights??[]),...analysisInsights].filter(i=>!dismissed.includes(i.key));
  return <div ref={workspace} className="ws-analytics">
    <section className="ws-panel ws-controls ws-data">
      <div className="ws-bar"><div><h2>{data.name}</h2><p>{version} · {data.rowCount.toLocaleString()} rows · {data.columns.length} fields</p></div>
        <div className="ws-bar-group">
          <button className="ws-tool" onClick={()=>{setRefresh(refresh+1);setResult(undefined);setOverview(undefined);setNotice("");}}>Refresh</button>
          <button className="ws-tool" disabled={!current?.rows.length} onClick={()=>current&&download(resultCsv(current),"cleanlytics-"+section.toLowerCase().replaceAll(" ","-")+".csv")}>Export results</button>
          <button className="ws-primary" disabled={!overviewReady} onClick={()=>void pin()}>Add to dashboard</button>
          <button className="ws-tool" onClick={()=>void (document.fullscreenElement?document.exitFullscreen():workspace.current?.requestFullscreen())?.catch(e=>setError(String(e)))}>Toggle fullscreen analysis</button>
        </div>
      </div>
      {!!chartFilters.length&&<div className="ws-bar-group"><span>Chart selection · {chartFilters.map(f=>f.field+" = "+f.value).join(", ")}</span>
        <button className="ws-tool" onClick={()=>crossFilter([])}>Clear cross-filter</button></div>}
      {notice&&<p role="status">{notice} <Link href="/workspace/dashboard-builder">Open Dashboard Builder</Link></p>}
      {error&&<p role="alert">{error}</p>}
    </section>
    <nav className="ws-analytics-tabs ws-segmented" aria-label="Analytics sections">{sections.map(tab=><button key={tab} aria-current={section===tab?"page":undefined} onClick={()=>open(tab)}>{tab}</button>)}</nav>
    <Overview key={JSON.stringify([data.id,mapping,filters,refresh])} data={data} mapping={mapping} filters={filters}
      onChange={mapped} onOutput={setOverview} onResult={publish} kpis={kpis} changeKpis={setKpis} show={section==="Overview"}
      descriptive={descriptive} changeDescriptive={settings=>{setResult(undefined);setDescriptive(settings);}}/>
    <aside className="ws-panel ws-controls ws-data ws-analysis-settings" aria-label="Analysis setup">
      <h2>Analysis setup</h2>
      <fieldset><legend>Dataset and saved analyses</legend>
        <label>Analytics dataset<select aria-label="Analytics dataset" value={data.id} onChange={e=>void select(e.target.value)}>{datasets.map(d=><option key={d.id} value={d.id}>{d.name}{d.step?" · "+d.step.label:""}</option>)}</select></label>
        <label>Analytics version<select aria-label="Analytics version" value={data.id} onChange={e=>void select(e.target.value)}>{versions.map(d=><option key={d.id} value={d.id}>{d.step?.label??"Original · "+d.name}</option>)}</select></label>
        <label>Saved analyses<select aria-label="Saved analyses" value="" onChange={e=>reopen(e.target.value)}><option value="">Open saved analysis</option>{saved?.analyses?.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>Analysis name<input aria-label="Analysis name" value={saveName} onChange={e=>setSaveName(e.target.value)}/></label>
        <button disabled={!saved||!saveName.trim()} onClick={saveAnalysis}>Save analysis</button>
      </fieldset>
      <Filters key={data.id} data={data} filters={manualFilters} change={filtered}/>
    </aside>
    {section==="Explore"&&<>
      <nav className="ws-analytics-tabs ws-segmented" aria-label="Exploration methods">{explorers.map(tab=><button key={tab} aria-current={explorer===tab?"page":undefined} onClick={()=>{setExplorer(tab);setResult(undefined);}}>{tab}</button>)}</nav>
      {explorer==="Grouped analysis"&&<Grouped key={refresh} data={data} filters={manualFilters} onCrossFilter={crossFilter} onResult={publish} options={groups} setOptions={value=>{setResult(undefined);setGroups(value);}}/>}
      {explorer==="Business templates"&&<BusinessTemplates key={refresh} data={data} filters={filters} onResult={publish} onFiltersChange={filtered}/>}
      {explorer==="Advanced techniques"&&<AnalyticalTechniques key={refresh} data={data} filters={filters} onResult={publish} onFiltersChange={filtered}/>}
      {explorer==="Related tables"&&project&&<RelatedAnalysis key={refresh} data={data} filters={filters} datasets={datasets} project={project} onResult={publish} refresh={refreshAll} settings={related} changeSettings={settings=>{setResult(undefined);setRelated(settings);}}/>}
    </>}
    {section==="Statistical Analysis"&&<StatisticalAnalysis key={refresh} data={data} filters={filters} onResult={publish} settings={statSettings} onSettingsChange={settings=>{setResult(undefined);setStatSettings(settings);}}/>}
    {section==="Forecast"&&<ForecastAnalysis key={refresh} data={data} filters={filters} onResult={publish}/>}
    {section==="What-If Analysis"&&<WhatIfAnalysis key={refresh} data={data} filters={filters} onResult={publish}/>}
    {section==="Time Series"&&<TimeAnalysis key={refresh} data={data} filters={filters} onResult={publishWithInsights} settings={timeline} change={value=>{setResult(undefined);setTimeline(value);}}/>}
    {section==="Compare"&&<Comparisons key={refresh} data={data} datasets={datasets} filters={filters} onResult={publishWithInsights} settings={comparison} change={value=>{setResult(undefined);setComparison(value);}}/>}
    {section==="Insights"&&<section className="ws-panel ws-data ws-controls"><h2>Insights</h2>
      <p>Rules flag patterns for investigation. An association alone cannot establish cause.</p>
      <InsightCards items={insightList} inspect={setInspected} dismiss={key=>setDismissed([...dismissed,key])} save={item=>void persist(prev=>({insights:[item,...(prev.insights??[]).filter(i=>i.key!==item.key)].slice(0,20)}))}/>
      {!insightList.length&&<p>{overview?"No rules triggered under these filters.":"Calculating insights locally…"}</p>}
      {!!saved?.insights?.length&&<><h3>Saved insights</h3><InsightCards items={saved.insights} inspect={setInspected} dismiss={key=>void persist(prev=>({insights:(prev.insights??[]).filter(i=>i.key!==key)}))}/></>}
      {inspected&&<><h3>{inspected.title}</h3><p>{inspected.detail}</p><p>{inspected.version} · {inspected.filters.map(f=>f.field+" "+f.mode+" "+f.value).join(", ")||"All rows"}</p>
        <Chart kind={inspected.kind} result={inspected.chart}/><ResultTable result={inspected.related}/></>}
    </section>}
  </div>;
}

function InsightCards({items,inspect,dismiss,save}:{items:Evidence[];inspect?:(value:Evidence)=>void;dismiss?:(key:string)=>void;save?:(item:Evidence)=>void}){
  return <div className="ws-insights">{items.map(item=><article key={item.key} className="ws-insight"><strong>{item.title}</strong><p>{item.detail}</p>
    {inspect&&<button className="ws-tool" onClick={()=>inspect(item)}>Inspect {item.title.toLowerCase()}</button>}
    {save&&<button className="ws-tool" onClick={()=>save(item)}>Save insight</button>}
    {dismiss&&<button className="ws-tool" onClick={()=>dismiss(item.key)}>Dismiss</button>}
  </article>)}</div>;
}

function Overview({data,mapping:m,filters,onChange,onOutput,onResult,kpis,changeKpis,show,descriptive,changeDescriptive}:{
  data:Dataset; mapping:Mapping; filters:Filter[]; onChange:(m:Mapping)=>void; onOutput:(out:OverviewOutput)=>void;
  onResult:(r:Result)=>void; kpis:string[]; changeKpis:(keys:string[])=>void; show:boolean; descriptive:DescriptiveSettings; changeDescriptive:(settings:DescriptiveSettings)=>void;
}){
  const [output,setOutput]=useState<OverviewOutput>(),[message,setMessage]=useState("");
  const [matrix,setMatrix]=useState<Result|null>(),[matrixError,setMatrixError]=useState("");
  const controller=useRef<AbortController>(null);
  const requested=data.columns.find(c=>c.name===m.measure)!;
  const typed=numeric(requested.type), defaultMapping=recommend(data);
  useEffect(()=>{
    let live=true;
    const job=new AbortController();controller.current=job;
    const deadline=setTimeout(()=>job.abort(new Error("Analytics exceeded 45 seconds.")),45000);
    void (async()=>{
      const [stats,chart]=await Promise.all([
        statistics(data,m.measure,m.second,filters,job.signal),
        aggregate(data,m,filters,undefined,undefined,job.signal),
      ]);
      if(!live||job.signal.aborted)return;
      const initial={stats,chart,insights:[]};setOutput(initial);onOutput(initial);
      const insights=await deriveInsights(data,m,stats,chart,filters);
      const context={version:data.name+" · "+(data.step?.label??"Original source"),filters,chart,kind:m.kind,related:chart};
      const cards:Evidence[]=insights.map(ins=>({...ins,...context,key:JSON.stringify([data.storageKey??data.id,m,filters,ins.title])}));
      if(!["histogram","box","scatter","kpi","table","heatmap"].includes(m.kind)&&["sum","count"].includes(m.aggregation)){
        const grouped=await groupAnalysis(data,{groups:[m.dimension],measures:[{column:m.measure,method:m.aggregation}],limit:3,order:"bottom",totals:false},filters,job.signal);
        if(grouped.rows.length){const row=grouped.rows[0];cards.push({...context,related:grouped,key:JSON.stringify([data.storageKey??data.id,m,filters,"bottom"]),title:"Lowest displayed performer",tone:"neutral",
          detail:`${row[0]??"Missing group"} has ${row[1]??"an undefined result"} for ${m.aggregation} ${m.measure}. ${row[3]===null?"Contribution is undefined.":Number(row[3]).toFixed(1)+"% of the total across all groups."}`});}
      }
      if(live&&!job.signal.aborted){const complete={stats,chart,insights:cards};setOutput(complete);onOutput(complete);}
    })().catch(e=>{if(live)setMessage(job.signal.aborted?"Overview cancelled or timed out. Use Refresh to run again.":String(e));}).finally(()=>clearTimeout(deadline));
    return ()=>{live=false;clearTimeout(deadline);job.abort();};
  },[data,m,filters,onOutput]);
  const numericCount=data.columns.filter(c=>numeric(c.type)).length;
  const stats=output?.stats;
  const shown=stats?.columns.map((key,index)=>({key,value:stats.rows[0][index]})).filter(item=>typed||["Rows","Present","Distinct_values","Numeric_count","Mean","Sum","Median","Minimum","Maximum"].includes(item.key)&&item.value!==null);
  if(!show)return null;
  return <div>
    <section className="ws-panel ws-data ws-controls">
      <div className="ws-bar"><div><h2>Automatic overview</h2><p>{numericCount} numeric · {data.columns.filter(c=>temporal(c.type)).length} temporal · Recommended {defaultMapping.kind} chart</p></div></div>
      <details><summary>Choose overview KPIs</summary><fieldset><legend>Cards for {m.measure}</legend>
        {["Rows","Present","Distinct values","Sum","Mean","Median","Minimum","Maximum"].map(key=><label key={key}><input type="checkbox" checked={kpis.includes(key)} onChange={e=>changeKpis(e.target.checked?[...kpis,key]:kpis.filter(k=>k!==key))}/>{key}</label>)}</fieldset></details>
      {shown&&<div className="ws-analytics-kpis">{shown.filter(item=>kpis.includes(item.key.replaceAll("_"," "))).map(item=><div key={item.key}><small>{item.key.replaceAll("_"," ")}</small><strong>{item.value??"Undefined"}</strong></div>)}</div>}
      <MapControls data={data} m={m} change={onChange}/>
      {message&&<p role="alert">{message}</p>}
      {output?<>
        <Chart kind={m.kind} result={output.chart} legend/>
        {m.kind==="scatter"&&<p>Deterministic reservoir sample, up to 1,000 valid numeric pairs.</p>}
        {output.insights.length>0&&<><h2>Automated insights</h2><InsightCards items={output.insights}/></>}
        <h2>Descriptive statistics · {m.measure}</h2>
        <dl className="ws-statistics">{shown?.map(item=><div key={item.key}><dt>{item.key.replaceAll("_"," ")}</dt><dd>{item.value??"—"}</dd></div>)}</dl>
        <p>{typed?`Pearson correlation uses ${m.second}. Quartiles and outlier fences use finite numeric values.`:"Numeric summaries appear when values in the selected field can be parsed as finite numbers."}</p>
        {numericCount>=2&&<details onToggle={e=>{if(e.currentTarget.open&&!matrix&&!matrixError)void correlationMatrix(data,filters).then(setMatrix).catch(e=>setMatrixError(String(e)));}}>
          <summary>Numeric correlation matrix ({numericCount} numeric columns)</summary>
          {matrix?<Chart kind="heatmap" result={matrix} labels/>:<p>{matrixError||"Calculating correlation…"}</p>}
        </details>}
        <p><Link href="/workspace/data-preview">Inspect dataset rows</Link></p>
      </>:!message&&<p role="status">Aggregating local data… <button className="ws-tool" onClick={()=>controller.current?.abort()}>Cancel overview</button></p>}
    </section>
    <Descriptive data={data} filters={filters} column={m.measure} onResult={onResult}
      settings={descriptive} changeSettings={changeDescriptive}/>
  </div>;
}
