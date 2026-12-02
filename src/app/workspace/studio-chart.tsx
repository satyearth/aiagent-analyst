"use client";

import type { EChartsOption } from "echarts";

import {useCallback,useMemo} from "react";
import {buildChartOption} from "@/lib/data/chart-option";
import type {Result} from "@/lib/data/analytics";
import {Chart,ChartPlot} from "./chart";
import { chartPalette, type ChartTheme } from "@/lib/data/chart-theme";

import type {StudioChartSettings} from '@/lib/data/studio-session';

export const defaultStudioChart:StudioChartSettings={kind:"table",x:0,y:1,series:"",title:"",color:chartPalette[0],labels:false,legend:true,sort:"query"};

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
  const draw = useCallback((theme: ChartTheme): EChartsOption => {
    const option = buildChartOption(view, settings.kind, theme, settings.color, settings.labels, settings.legend);
    if (!series) return option;
    const kind = settings.kind === "bar" || settings.kind === "column" ? "bar" : "line";
    return {
      ...option,
      xAxis: { ...option.xAxis, type: "category", data: series.categories } as typeof option.xAxis,
      series: [...series.groups].map(([name, values]) => ({
        name, type: kind, areaStyle: settings.kind === "area" ? { opacity: .17 } : undefined,
        lineStyle: { width: 2 }, symbolSize: 5, showSymbol: series.categories.length <= 30, barMaxWidth: 38,
        data: series.categories.map(category => values.get(category) == null ? null : Number(values.get(category))),
        label: { show: settings.labels, color: theme.text, fontSize: 11 }, labelLayout: { hideOverlap: true },
      })),
    };
  }, [series, settings, view]);

  return <>{settings.title&&<h3>{settings.title}</h3>}
    {series?<ChartPlot label="Query series chart" draw={draw}/>:<Chart result={view} kind={settings.kind} color={settings.color} labels={settings.labels} legend={settings.legend}/>}
    {!series&&settings.series!==""&&["line","area","bar","column"].includes(settings.kind)&&<p>Series need unique category and series pairs and up to 20 series. Showing individual result rows.</p>}
  </>;
}
