"use client";

import {useEffect,useState} from "react";
import type { Filter } from "@/lib/data/analytics";
import { readProject } from "@/lib/data/catalog";
import { visualizationPinSchema,type Visualization,type VisualizationPin,type VizFilter } from "@/lib/data/visualization-config";
import { runViz } from "@/lib/data/visualization-source";
import type { VizResult } from "@/lib/data/visualization-query";
import { useDatasets } from "./datasets";
import { VisualizationCanvas } from "./visualization-canvas";
import "./visualization.css";

const modes={equals:"equals",from:"min",until:"max",contains:"contains","at least":"min","at most":"max",missing:"missing"} as const;
export function PinnedVisualization({pin,filters,cross,pick}:{pin:VisualizationPin;filters:Filter[];cross?:Filter;pick:(field:string,value:string)=>void}){
  const {datasets,project}=useDatasets();
  const [ready,setReady]=useState<{config?:Visualization;data?:VizResult;error?:string}>();
  useEffect(()=>{
    const controller=new AbortController(),signal=controller.signal;
    const timer=setTimeout(()=>controller.abort(),15000);
    async function run(){
      const parsed=visualizationPinSchema.parse(pin);
      if(!project||parsed.projectId!==project.id)throw new Error("This visualization belongs to another project.");
      let config=parsed.config;
      if(parsed.linkedId){
        const current=await readProject(project.id);
        const record=current?.visualizations?.items.find(v=>v.id===parsed.linkedId);
        if(!record)throw new Error("The linked visualization was removed. Add an independent copy from Visualization Studio.");
        config=record.config;
      }
      const mapped:VizFilter[]=[...filters,...cross?[cross]:[]].map((f,i)=>({id:"dashboard-"+i,op:modes[f.mode],field:f.field,value:f.value,enabled:true,group:0}));
      const groups=[...new Set(parsed.filters.filter(f=>f.enabled).map(f=>f.group))];
      const combined=groups.length?[...parsed.filters,...groups.flatMap(group=>mapped.map(f=>({...f,group})))]:mapped;
      const data=await runViz(config,datasets,project,combined,signal);
      if(!signal.aborted)setReady({config,data});
    }
    void run().catch(e=>{if(!signal.aborted)setReady({error:e instanceof Error?e.message:String(e)});}).finally(()=>clearTimeout(timer));
    return ()=>{clearTimeout(timer);controller.abort();};
  },[pin,filters,cross,project,datasets]);
  if(ready?.error)return <p role="alert">{ready.error}</p>;
  if(!ready?.data||!ready.config)return <p role="status">Loading visualization…</p>;
  const {data,config}=ready;
  return <div className="vz-pinned">
    {config.title&&<strong>{config.title}</strong>}
    {config.subtitle&&<p>{config.subtitle}</p>}
    <VisualizationCanvas data={data} config={config} onSelect={rows=>{
      const position=data.columns.findIndex(c=>c.zone==="category"),binding=data.columns[position]?.binding;
      const value=data.result.rows[rows[0]]?.[position];
      if(binding&&value!=null&&!binding.datasetId&&!binding.bin&&!binding.period)pick(binding.field,value);
    }}/>
  </div>;
}
