"use client";
import { useEffect,useRef } from "react";
import type { Result } from "@/lib/data/analytics";
import { buildChartOption } from "@/lib/data/chart-option";

export function ResultTable({result}:{result:Result}) {
  return <div className="ws-grid-scroll"><table><thead><tr>{result.columns.map((c,i)=><th key={i}>{c}</th>)}</tr></thead><tbody>{result.rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v??"NULL"}</td>)}</tr>)}</tbody></table></div>;
}
export function Chart({result,kind,color="#625acb",labels=false,legend=false,onPick}:{result:Result;kind:string;color?:string;labels?:boolean;legend?:boolean;onPick?:(value:string)=>void}) {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=ref.current;
    if(!el || kind==="kpi" || kind==="table") return;
    let disposed=false;
    let release=()=>{};
    void import("echarts").then(ec=>{
      if(disposed) return;
      const chart=ec.init(el,undefined,{renderer:"svg"});
      function draw(){
        const ink=getComputedStyle(el!).getPropertyValue("--text").trim();
        chart.setOption(buildChartOption(result,kind,ink,color,labels,legend),true);
      }
      draw();chart.on("click",p=>{const xs=Array.from(new Set(result.rows.map(r=>r[0]??"NULL")));const val=kind==="heatmap"?xs[(p.value as number[])[0]]:result.rows[p.dataIndex]?.[0]; if(val!=null)onPick?.(val);});
      const resize=new ResizeObserver(()=>chart.resize());resize.observe(el);
      const theme=new MutationObserver(draw);const ws=el.closest(".ws");if(ws)theme.observe(ws,{attributes:true,attributeFilter:["data-dark"]});
      release=()=>{theme.disconnect();resize.disconnect();chart.dispose();};
    });
    return ()=>{disposed=true;release();};
  },[result,kind,color,labels,legend,onPick]);
  if(!result.rows.length)return <p>No matching rows.</p>;
  if(kind==="table")return <ResultTable result={result}/>;
  if(kind==="kpi")return <strong className="ws-kpi">{result.rows[0]?.[0]??"—"}</strong>;
  return <div ref={ref} className="ws-chart" role="img" aria-label={kind+" chart"}/>;
}
