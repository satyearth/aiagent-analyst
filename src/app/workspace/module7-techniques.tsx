"use client";

import { useEffect, useRef, useState } from "react";
import type { Filter, Result } from "@/lib/data/analytics";
import { editDataset, readDataset, type Dataset } from "@/lib/data/catalog";
import {
  defaultTechnique, fieldsByType, runTechnique, techniques, techniqueFields, techniqueConfigurations,
  type Technique, type TechniqueConfig, type TechniqueResult, type SavedTechnique,
} from "@/lib/data/module7-techniques";
import { Chart, ResultTable } from "./chart";

type Props={data:Dataset;filters:Filter[];onResult:(result:Result|undefined)=>void;onFiltersChange:(filters:Filter[])=>void};
const methods=Object.keys(techniques) as Technique[];
export function AnalyticalTechniques(props:Props){
  return <TechniquesPane key={props.data.id+"-"+props.data.storageKey} {...props}/>;
}

function TechniquesPane({data,filters,onResult,onFiltersChange}:Props){
  const [config,setConfig]=useState(()=>defaultTechnique("Pareto"));
  const [outcome,setOutcome]=useState<{result:TechniqueResult;signature:string}>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [saved, setSaved] = useState<SavedTechnique[]>();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const request=useRef<AbortController>(null);
  const {technique}=config;
  const filterScope=JSON.stringify(filters);
  const signature=JSON.stringify([config,filterScope]);
  const result=outcome?.signature===signature?outcome.result:undefined;
  useEffect(() => {
    let live = true;
    void readDataset(data.id).then(record => {
      if (live) setSaved(techniqueConfigurations(record ?? data));
    }).catch(e => {
      if (live) {
        setSaved([]);
        setError(String(e));
      }
    });
    return () => { live = false; };
  }, [data]);
  useEffect(()=>()=>request.current?.abort(),[filterScope]);

  function invalidate() {
    setError("");
    setNotice("");
    setOutcome(undefined);
    onResult(undefined);
  }

  function update(change: Partial<TechniqueConfig>) {
    invalidate();
    setConfig(previous => ({ ...previous, ...change }));
  }

  async function save() {
    const actualName = name.trim();
    if (!actualName) return;
    setError("");
    setNotice("");
    setSaving(true);
    try {
      const updated = await editDataset(data.id, record => {
        if (record.storageKey !== data.storageKey) throw new Error("The source changed. Reopen the analysis before saving.");
        const entries = techniqueConfigurations(record).filter(entry => entry.name !== actualName);
        return { techniqueAnalyses: [...entries, { name: actualName, config, filters }].slice(-30) };
      });
      setSaved(techniqueConfigurations(updated));
      setName(actualName);
      setNotice("Technique configuration saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function restore(name: string) {
    const entry = saved?.find(item => item.name === name);
    if (!entry) return;
    invalidate();
    const invalidFields = techniqueFields[entry.config.technique].some(control =>
      entry.config[control.key] && !fieldsByType(data, control.type).some(column => column.name === entry.config[control.key])
    );
    const missingFeatures = entry.config.features.some(feature => !fieldsByType(data, "numeric").some(column => column.name === feature));
    const missingFilters = entry.filters.some(filter => !data.columns.some(column => column.name === filter.field));
    if (invalidFields || missingFeatures || missingFilters) {
      setError("This configuration uses fields that changed in the current dataset.");
      return;
    }
    setConfig(entry.config);
    setName(entry.name);
    onFiltersChange(entry.filters);
    setNotice("Technique configuration restored.");
  }
  async function run(){
    invalidate();
    setBusy(true);
    const controller=new AbortController();
    request.current=controller;
    try{
      const result=await runTechnique(data,filters,config,controller.signal);
      if(!controller.signal.aborted){setOutcome({result,signature});onResult(result.result);}
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:String(e));}
    finally{if(request.current===controller){request.current=null;setBusy(false);}}
  }
  function cancel(){
    request.current?.abort();
    request.current=null;
    setBusy(false);
  }
  return <section className="ws-panel ws-data ws-controls" aria-label="Advanced analytical techniques">
    <h2>Advanced analytical techniques</h2>
    <fieldset disabled={busy || saving || !saved}>
      <legend>Saved configurations</legend>
      <label>Saved technique configurations<select aria-label="Saved technique configurations" value="" onChange={e => restore(e.target.value)}>
        <option value="">Open saved configuration</option>
        {saved?.map(entry => <option key={entry.name}>{entry.name}</option>)}
      </select></label>
      <label>Technique configuration name<input aria-label="Technique configuration name" maxLength={80}
        value={name} onChange={e => setName(e.target.value)}/></label>
      <button disabled={!name.trim()} onClick={() => void save()}>Save technique configuration</button>
    </fieldset>
    {notice && <p role="status">{notice}</p>}
    <fieldset disabled={busy || saving}>
      <legend>Method and field mapping</legend>
      <label>Technique
        <select aria-label="Technique" value={technique} onChange={e=>{
          invalidate();
          setConfig(defaultTechnique(e.target.value as Technique));
        }}>{methods.map(name=><option key={name}>{name}</option>)}</select>
      </label>
      <p>{techniques[technique]}</p>
      {techniqueFields[technique].map(control=><label key={control.key}>{control.label}
        <select aria-label={control.label} value={config[control.key]} onChange={e=>update({[control.key]:e.target.value})}>
          <option value="">{control.optional?"Optional":"Choose a field"}</option>
          {fieldsByType(data,control.type).map(c=><option key={c.name}>{c.name}</option>)}
        </select>
      </label>)}
      {technique==="RFM"&&<label>Reference date (optional)<input type="date" aria-label="Reference date" value={config.asOf} onChange={e=>update({asOf:e.target.value})}/></label>}
      {technique==="Funnel"&&<label>Event steps in order, one per line
        <textarea aria-label="Funnel steps" placeholder={"Viewed\nAdded to cart\nPurchased"} rows={4} value={config.stages.join("\n")}
          onChange={e=>update({stages:e.target.value.split("\n")})}/>
      </label>}
      {technique==="Association rules"&&<>
        <label>Minimum support (0–1)<input type="number" aria-label="Minimum support" min="0" max="1" step=".01" value={config.minSupport}
          onChange={e=>update({minSupport:Number(e.target.value)})}/></label>
        <label>Minimum confidence (0–1)<input type="number" aria-label="Minimum confidence" min="0" max="1" step=".01" value={config.minConfidence}
          onChange={e=>update({minConfidence:Number(e.target.value)})}/></label>
        <label>Minimum lift<input type="number" aria-label="Minimum lift" min="0" step=".1" value={config.minLift}
          onChange={e=>update({minLift:Number(e.target.value)})}/></label>
      </>}
      {technique==="Anomaly"&&<>
        <label>Detection method<select aria-label="Detection method" value={config.anomaly}
          onChange={e=>update({anomaly:e.target.value as TechniqueConfig["anomaly"],threshold:e.target.value==="iqr"?1.5:3})}>
          <option value="iqr">IQR fence</option><option value="zscore">Absolute Z-score</option>
        </select></label>
        <label>Detection threshold<input type="number" aria-label="Detection threshold" min=".01" max="100" step=".1"
          value={config.threshold} onChange={e=>update({threshold:Number(e.target.value)})}/></label>
      </>}
      {technique==="Customer segmentation"&&config.thresholds.map((threshold,i)=><label key={i}>{i===0?"Low threshold":"High threshold"}
        <input type="number" aria-label={i===0?"Low threshold":"High threshold"} value={threshold} step="any"
          onChange={e=>update({thresholds:i===0?[Number(e.target.value),config.thresholds[1]]:[config.thresholds[0],Number(e.target.value)]})}/>
      </label>)}
      {technique==="K-means"?<>
        <label>Numeric features (2–8)
          <select multiple aria-label="Cluster features" value={config.features} onChange={e=>update({features:Array.from(e.target.selectedOptions,o=>o.value)})}>
            {fieldsByType(data,"numeric").map(c=><option key={c.name}>{c.name}</option>)}
          </select>
        </label>
        <label>Cluster count<input type="number" aria-label="Cluster count" min="2" max="12" value={config.clusters} onChange={e=>update({clusters:Number(e.target.value)})}/></label>
        <label>Random seed<input type="number" aria-label="Cluster seed" value={config.seed} onChange={e=>update({seed:Number(e.target.value)})}/></label>
        <label><input type="checkbox" checked={config.standardize} onChange={e=>update({standardize:e.target.checked})}/> Standardize numeric features</label>
      </>: <label>Maximum result rows<input type="number" aria-label="Technique row limit" min="1" max="200" value={config.limit}
        onChange={e=>update({limit:Number(e.target.value)})}/></label>}
      <button className="ws-primary" onClick={()=>void run()}>Run technique</button>
    </fieldset>
    {busy&&<p role="status">Computing local results… <button onClick={cancel}>Cancel technique</button></p>}
    {error&&<p role="alert">{error}</p>}
    {result&&<section aria-label="Technique results">
      <p>{result.note}</p>
      <Chart result={result.chartRows??result.result} kind={result.chart}/>
      <ResultTable result={result.result}/>
    </section>}
  </section>;
}
