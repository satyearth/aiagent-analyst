"use client";

import { useEffect, useRef, useState } from "react";
import type { Filter, Result } from "@/lib/data/analytics";
import { editDataset, readDataset, type Dataset } from "@/lib/data/catalog";
import {
  businessRoles, businessTemplates, compatibleFields, metricAvailability, roleLabel, runBusinessTemplate,
  suggestedBusinessConfig, type BusinessConfig, type SavedBusinessAnalysis,
} from "@/lib/data/module7-business";
import { Chart, ResultTable } from "./chart";

type Props = { data:Dataset; filters:Filter[]; onResult:(result:Result)=>void; onFiltersChange?:(filters:Filter[])=>void };
const templateNames=Object.keys(businessTemplates) as BusinessConfig["template"][];
const periodLabels = {
  currentFrom:"Current period start",currentUntil:"Current period end",
  previousFrom:"Previous period start",previousUntil:"Previous period end",
};
type Output = Awaited<ReturnType<typeof runBusinessTemplate>>;
function initialConfig(data:Dataset) {
  return templateNames.map(template=>suggestedBusinessConfig(data,template))
    .sort((a,b)=>metricAvailability(data,b).filter(m=>!m.reason).length-metricAvailability(data,a).filter(m=>!m.reason).length)[0];
}

export function BusinessTemplates(props:Props) {
  return <BusinessTemplatePane key={props.data.id+"-"+props.data.storageKey} {...props}/>;
}

function BusinessTemplatePane({data,filters,onResult,onFiltersChange}:Props) {
  const [config,setConfig]=useState(()=>initialConfig(data));
  const [confirmed,setConfirmed]=useState(false);
  const [saved,setSaved]=useState<SavedBusinessAnalysis[]>(data.businessAnalyses??[]);
  const [name,setName]=useState("");
  const [savedFilters,setSavedFilters]=useState<Filter[]>();
  const effectiveFilters=savedFilters??filters;
  const [output,setOutput]=useState<{result:Output; signature:string}>();
  const [resultKind,setResultKind]=useState("Summary");
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController>(null);
  const signature=JSON.stringify([config,effectiveFilters]);
  const validOutput=output?.signature===signature?output.result:undefined;
  const available=metricAvailability(data,config);
  const resultViews=validOutput ? [
    ...(validOutput.totals.rows.length?[{name:"Summary",result:validOutput.totals}]:[]),
    ...validOutput.groups,
  ] : [];
  const active=resultViews.find(view=>view.name===resultKind)??resultViews[0];
  function change(update:Partial<BusinessConfig>){
    setConfig({...config,...update});
    setConfirmed(false);
    setNotice("");
    setError("");
  }
  useEffect(()=>{
    let live=true;
    void readDataset(data.id).then(record=>{if(live)setSaved(record?.businessAnalyses??[]);}).catch(()=>{});
    return ()=>{live=false;controller.current?.abort();};
  },[data.id]);

  async function run(){
    setBusy(true);
    setError("");
    setNotice("");
    const request=new AbortController();
    controller.current=request;
    try{
      const result=await runBusinessTemplate(data,effectiveFilters,config,request.signal);
      if(!request.signal.aborted){
        setOutput({result,signature});
        setResultKind(result.totals.rows.length?"Summary":result.groups[0]?.name??"");
        onResult(result.totals.rows.length?result.totals:result.groups[0]?.result??result.totals);
      }
    }catch(error){if(!request.signal.aborted)setError(error instanceof Error?error.message:String(error));}
    finally{if(controller.current===request){controller.current=null;setBusy(false);}}
  }
  async function save(){
    setError("");
    const cleanName=name.trim();
    if(!cleanName)return;
    try{
      const updated=await editDataset(data.id,record=>({
        businessAnalyses:[...(record.businessAnalyses??[]).filter(saved=>saved.name!==cleanName),{name:cleanName,config,filters:effectiveFilters}].slice(-30),
      }));
      setSaved(updated.businessAnalyses??[]);
      setNotice("Template configuration saved.");
    }catch(e){setError(e instanceof Error?e.message:String(e));}
  }
  function restore(name:string){
    const selection=saved.find(item=>item.name===name);
    if(!selection)return;
    setConfig(selection.config);
    setName(selection.name);
    setConfirmed(false);
    if(onFiltersChange)onFiltersChange(selection.filters);else setSavedFilters(selection.filters);
    setNotice("Review the saved mappings and confirm the assumptions.");
    setError("");
  }
  return <section className="ws-panel ws-data ws-controls" aria-label="Business templates">
    <h2>Business templates</h2>
    <fieldset disabled={busy}>
      <legend>Map the source data</legend>
      <label>Business template
        <select aria-label="Business template" value={config.template} onChange={e=>{
          setConfig(suggestedBusinessConfig(data,e.target.value as BusinessConfig["template"]));
          setConfirmed(false);setError("");setNotice("");
        }}>{templateNames.map(template=><option key={template}>{template}</option>)}</select>
      </label>
      <p>Suggested mappings are based on names and types. Confirm the business meaning, row grain, units and currencies before calculating.</p>
      {businessRoles(config.template).map(role=><label key={role}>{roleLabel(role)}
        <select aria-label={"Map "+roleLabel(role)} value={config.mapping[role]??""}
          onChange={e=>change({mapping:{...config.mapping,[role]:e.target.value}})}>
          <option value="">Unmapped</option>
          {compatibleFields(data,role).map(c=><option key={c.name}>{c.name}</option>)}
        </select>
      </label>)}
      {businessRoles(config.template).some(r=>["attrited","returned","churned"].includes(r))&&<>
        <label>True status value<input aria-label="True status value" value={config.trueValue} onChange={e=>change({trueValue:e.target.value})}/></label>
        <label>False status value<input aria-label="False status value" value={config.falseValue} onChange={e=>change({falseValue:e.target.value})}/></label>
        <p>Unrecognized statuses are excluded from the denominator.</p>
      </>}
      {config.template==="Education"&&<label>Pass threshold in mark units<input type="number" aria-label="Pass threshold" value={config.passThreshold}
        onChange={e=>change({passThreshold:Number(e.target.value)})}/></label>}
      {config.template==="Customer Analytics"&&<label>Assumed lifetime (months)<input type="number" min="1" aria-label="Assumed lifetime" value={config.lifetimeMonths}
        onChange={e=>change({lifetimeMonths:Number(e.target.value)})}/></label>}
      <details>
        <summary>Compare equal-length periods</summary>
        <p>Both periods use the same category filters. The selected periods take precedence over toolbar date boundaries on the mapped date field.</p>
        {Object.entries(periodLabels).map(([key,label])=><label key={key}>{label}
          <input aria-label={label} type="date" value={config.dates[key as keyof typeof periodLabels]}
            onChange={e=>change({dates:{...config.dates,[key]:e.target.value}})}/>
        </label>)}
      </details>
      <details>
        <summary>Metric definitions and required mappings</summary>
        <ul>{available.filter(item=>!item.reason).map(({metric})=><li key={metric.name}><strong>{metric.name}</strong> — {metric.definition}. Requires {metric.requires.map(roleLabel).join(", ")}.</li>)}</ul>
        {available.some(item=>item.reason)&&<p>Excluded metrics and missing inputs</p>}
        <ul>{available.filter(item=>item.reason).map(({metric,reason})=><li key={metric.name}>{metric.name} — {reason}.</li>)}</ul>
      </details>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirm mappings and calculation assumptions</label>
      <button className="ws-primary" disabled={!confirmed || available.every(m=>m.reason)} onClick={()=>void run()}>Run business template</button>
    </fieldset>
    {busy&&<p role="status">Computing local business metrics… <button onClick={()=>{controller.current?.abort();controller.current=null;setBusy(false);}}>Cancel template</button></p>}
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    <fieldset disabled={busy}>
      <legend>Template configurations</legend>
      <label>Configuration name<input aria-label="Template configuration name" maxLength={60} value={name} onChange={e=>setName(e.target.value)}/></label>
      <button disabled={!confirmed||!name.trim()} onClick={()=>void save()}>Save template configuration</button>
      <label>Saved template
        <select aria-label="Saved template configuration" value="" onChange={e=>restore(e.target.value)}>
          <option value="">Reopen a configuration</option>
          {saved.map(item=><option key={item.name}>{item.name}</option>)}
        </select>
      </label>
    </fieldset>
    {savedFilters&&<p>Using the saved template filters. <button onClick={()=>setSavedFilters(undefined)}>Use toolbar filters</button></p>}
    {active&&<section aria-label="Business template results">
      <label>Business result
        <select aria-label="Business result" value={active.name} onChange={e=>{
          setResultKind(e.target.value);
          const view=resultViews.find(view=>view.name===e.target.value);
          if(view)onResult(view.result);
        }}>{resultViews.map(view=><option key={view.name}>{view.name}</option>)}</select>
      </label>
      {active.name!=="Summary"&&<Chart result={active.result} kind="bar" />}
      <ResultTable result={active.result}/>
      <p>Blank results indicate missing or undefined inputs. Grouped results show up to 30 groups. {validOutput?.comparison&&"Percent changes are relative to the absolute prior value; rate differences are percentage points."}</p>
    </section>}
  </section>;
}
