"use client";

import {useEffect,useMemo,useRef} from "react";
import {buildChartOption} from "@/lib/data/chart-option";
import type {Result} from "@/lib/data/analytics";
import {Chart} from "./chart";

import type {StudioChartSettings} from '@/lib/data/studio-session';

export const defaultStudioChart:StudioChartSettings={kind:"table",x:0,y:1,series:"",title:"",color:"#625acb",labels:false,legend:true,sort:"query"};

function mapped(result:Result,settings:StudioChartSettings):Result{
  const x=Math.min(settings.x,result.columns.length-1),y=Math.min(settings.y,result.columns.length-1);
  if(settings.kind==="kpi")return {columns:[result.columns[y]],rows:result.rows.slice(0,1).map(row=>[row[y]])};
  if(settings.kind==="histogram"){
    const values=result.rows.map(row=>row[y]===null?NaN:Number(row[y])).filter(Number.isFinite);
    const min=Math.min(...values),max=Math.max(...values),bins=new Map<number,number>(),step=(max-min)/12;
    for(const value of values){const index=step?Math.min(11,Math.floor((value-min)/step)):0;bins.set(index,(bins.get(index)??0)+1);}
    return {columns:["Bin start","Frequency"],rows:[...bins].sort(([a],[b])=>a-b).map(([i,n])=>[String(min+i*step),String(n)])};
  }
  let rows=result.rows.map(row=>[row[x],row[y],...settings.series!==""?[row[Number(settings.series)]]:[]]);
  const aggregation=settings.aggregation;
  if(aggregation&&aggregation!=="none"){
    const groups=new Map<string,{label:string|null;series:string|null;sum:number;count:number}>();
    for(const [label,value,series=null] of rows){
      const key=JSON.stringify([label,series]);
      const group=groups.get(key)??{label,series,sum:0,count:0};
      const number=value===null||value.trim()===""?NaN:Number(value);
      if(aggregation==="count"||Number.isFinite(number)){group.count++;if(Number.isFinite(number))group.sum+=number;}
      groups.set(key,group);
    }
    rows=[...groups.values()].map(g=>{const amount=aggregation==="count"?g.count:aggregation==="sum"?g.sum:g.sum/g.count;return [g.label,g.count&&Number.isFinite(amount)?String(amount):null,g.series];});
  }
  if(settings.sort!=="query")rows.sort((a,b)=>settings.sort==="label"?String(a[0]).localeCompare(String(b[0])):Number(b[1])-Number(a[1]));
  return {columns:[result.columns[x],result.columns[y]],rows};
}

export function StudioChart({result,settings}:{result:Result;settings:StudioChartSettings}){
  const view=useMemo(()=>mapped(result,settings),[result,settings]);
  const series=useMemo(()=>{
    if(settings.series===""||!["line","area","bar","column"].includes(settings.kind))return null;
    const groups=new Map<string,Map<string,string|null>>();
    const labels=new Set<string>();
    for(const [label,value,group] of view.rows){
      const name=label??"NULL",key=group??"NULL";
      labels.add(name);const bucket=groups.get(key)??new Map();
      if(bucket.has(name))return null;
      bucket.set(name,value);groups.set(key,bucket);
    }
    if(groups.size>20)return null;
    return {groups,categories:[...labels]};
  },[view,settings.series,settings.kind]);
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const element=host.current;if(!element||!series)return;
    let alive=true,dispose=()=>{};
    void import("echarts").then(ec=>{
      if(!alive)return;
      const chart=ec.init(element,undefined,{renderer:"svg"});
      function draw(){
        const palette=getComputedStyle(element!);
        const option=buildChartOption(view,settings.kind,palette.getPropertyValue("--text").trim(),settings.color,settings.labels,settings.legend);
        chart.setOption({...option,xAxis:{...option.xAxis,type:"category",data:series!.categories} as typeof option.xAxis,
          series:[...series!.groups].map(([name,values])=>({name,type:settings.kind==="bar"||settings.kind==="column"?"bar":"line",areaStyle:settings.kind==="area"?{}:undefined,
            data:series!.categories.map(c=>values.get(c)==null?null:Number(values.get(c))),label:{show:settings.labels}}))});
      }
      draw();const resize=new ResizeObserver(()=>chart.resize());resize.observe(element);
      const theme=new MutationObserver(draw);const shell=element.closest(".ws");if(shell)theme.observe(shell,{attributes:true,attributeFilter:["data-dark"]});
      dispose=()=>{resize.disconnect();theme.disconnect();chart.dispose();};
    });
    return ()=>{alive=false;dispose();};
  },[series,settings,view]);
  return <>{settings.title&&<h3>{settings.title}</h3>}
    {series?<div className="ws-chart" role="img" aria-label="Query series chart" ref={host}/>:<Chart result={view} kind={settings.kind} color={settings.color} labels={settings.labels} legend={settings.legend}/>}
    {!series&&settings.series!==""&&["line","area","bar","column"].includes(settings.kind)&&<p>Series need unique category and series pairs and up to 20 series. Showing individual result rows.</p>}
  </>;
}
