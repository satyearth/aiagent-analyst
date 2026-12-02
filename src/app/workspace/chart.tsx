"use client";
import { useEffect,useRef,useState } from "react";
import type { Result } from "@/lib/data/analytics";
import { buildChartOption } from "@/lib/data/chart-option";
import {createChart,observeChart} from "@/lib/data/chart-renderer";

export function ResultTable({result}:{result:Result}) {
  return <div className="ws-grid-scroll"><table><thead><tr>{result.columns.map((c,i)=><th key={i}>{c}</th>)}</tr></thead><tbody>{result.rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v??"NULL"}</td>)}</tr>)}</tbody></table></div>;
}
export function Chart({result,kind,color="#625acb",labels=false,legend=false,onPick}:{result:Result;kind:string;color?:string;labels?:boolean;legend?:boolean;onPick?:(value:string)=>void}) {
  const ref=useRef<HTMLDivElement>(null);
  const [failure,setFailure]=useState<Result>();
  useEffect(()=>{
    const el=ref.current;
    if(!el || kind==="kpi" || kind==="table") return;
    const controller=new AbortController();
    let release=()=>{};
    void createChart(el,"svg",undefined,undefined,controller.signal).then(chart=>{
      if(controller.signal.aborted){chart.dispose();return;}
      release=()=>chart.dispose();
      release=observeChart(el,chart,()=>{
        const ink=getComputedStyle(el).getPropertyValue("--text").trim();
        return buildChartOption(result,kind,ink,color,labels,legend);
      });
      chart.on("click",p=>{const xs=Array.from(new Set(result.rows.map(r=>r[0]??"NULL")));const val=kind==="heatmap"?xs[(p.value as number[])[0]]:result.rows[p.dataIndex]?.[0]; if(val!=null)onPick?.(val);});
    }).catch(()=>{if(!controller.signal.aborted){release();setFailure(result);}});
    return ()=>{controller.abort();release();};
  },[result,kind,color,labels,legend,onPick]);
  if(failure===result)return <p role="alert">The chart could not render.</p>;
  if(!result.rows.length)return <p>No matching rows.</p>;
  if(kind==="table")return <ResultTable result={result}/>;
  if(kind==="kpi")return <strong className="ws-kpi">{result.rows[0]?.[0]??"—"}</strong>;
  return <div ref={ref} className="ws-chart" role="img" aria-label={kind+" chart"}/>;
}
