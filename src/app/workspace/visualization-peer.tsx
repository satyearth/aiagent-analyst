"use client";

import { useEffect,useMemo,useState } from "react";
import type { Dataset,Project } from "@/lib/data/catalog";
import type { SavedViz,VizFilter } from "@/lib/data/visualization-config";
import type { VizResult } from "@/lib/data/visualization-query";
import { runViz } from "@/lib/data/visualization-source";
import { VisualizationCanvas } from "./visualization-canvas";

export function VisualizationPeer({saved,datasets,project,filters,field,values}:{saved:SavedViz;datasets:Dataset[];project:Project;filters:VizFilter[];field?:string;values:readonly string[]}){
  const [outcome,setOutcome]=useState<{key:object;data?:VizResult;error?:string}>();
  const raw=values.join("\n");
  const request=useMemo(()=>({saved,datasets,project,filters,field,raw}),[saved,datasets,project,filters,field,raw]);
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>{controller.abort();setOutcome({key:request,error:"The linked preview timed out."});},15000);
    const selection:VizFilter[]=request.field&&request.raw&&request.raw.length<=300?[{id:"peer-selection",enabled:true,group:0,field:request.field,op:"in",value:request.raw}]:[];
    void runViz(request.saved.config,request.datasets,request.project,request.filters,controller.signal,false,selection).then(data=>{
      if(!controller.signal.aborted)setOutcome({key:request,data});
    }).catch(e=>{if(!controller.signal.aborted)setOutcome({key:request,error:e instanceof Error?e.message:String(e)});}).finally(()=>clearTimeout(timer));
    return ()=>{clearTimeout(timer);controller.abort();};
  },[request]);
  const current=outcome?.key===request?outcome:undefined;
  return <div className="vz-peer">
    <p>{field&&raw?"Filtered by "+field+" · "+values.length+" selected":"Uses workspace filters and the saved chart filters."}</p>
    {current?.data?<VisualizationCanvas data={current.data} config={saved.config}/>:current?.error?<p role="alert">{current.error}</p>:<p role="status">Calculating saved preview…</p>}
  </div>;
}
