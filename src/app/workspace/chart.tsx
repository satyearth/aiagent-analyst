"use client";
import { useEffect,useRef } from "react";
import type { Result } from "@/lib/data/analytics";
import type { EChartsOption } from "echarts";

export function ResultTable({result}:{result:Result}) {
  return <div className="ws-grid-scroll"><table><thead><tr>{result.columns.map((c,i)=><th key={i}>{c}</th>)}</tr></thead><tbody>{result.rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v??"NULL"}</td>)}</tr>)}</tbody></table></div>;
}
export function Chart({result,kind,color="#625acb",labels=false,onPick}:{result:Result;kind:string;color?:string;labels?:boolean;onPick?:(value:string)=>void}) {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=ref.current;
    if(!el || kind==="kpi" || kind==="table") return;
    let disposed=false;
    let release=()=>{};
    void import("echarts").then(ec=>{
      if(disposed) return;
      const chart=ec.init(el,undefined,{renderer:"svg"});
      const rows=result.rows, cats=rows.map(r=>r[0]??"NULL");
      const values=rows.map(r=>r[1]===null?null:Number(r[1]));
      const pie=["pie","donut"].includes(kind);
      const ys=Array.from(new Set(rows.map(r=>r[1]??"NULL")));
      const xs=Array.from(new Set(cats));
      const mixed=kind==="heatmap";
      const series=pie?{type:"pie",radius:kind==="donut"?["42%","70%"]:"70%",data:rows.map((_,i)=>({name:cats[i],value:values[i]}))}:
        mixed?{type:"heatmap",data:rows.filter(r=>r[2]!==null).map(r=>[xs.indexOf(r[0]??"NULL"),ys.indexOf(r[1]??"NULL"),Number(r[2])])}:
        kind==="scatter"?{type:"scatter",data:rows.map(r=>r.map(Number))}:
        kind==="box"?{type:"boxplot",data:rows.map(r=>r.slice(1).map(v=>v===null?null:Number(v)))}:
        {type:["line","area"].includes(kind)?"line":"bar",areaStyle:kind==="area"?{}:undefined,data:values};
      function draw(){
        const ink=getComputedStyle(el!).getPropertyValue("--text").trim();
        chart.setOption({animation:false,tooltip:{renderMode:"richText"},color:[color,"#398788","#d58c47","#8b65ad","#67945d"],textStyle:{color:ink},
          grid:{left:55,right:24,top:25,bottom:48},xAxis:pie?undefined:{type:kind==="scatter"?"value":"category",data:mixed?xs:cats,axisLabel:{color:ink}},
          yAxis:pie?undefined:{type:mixed?"category":"value",data:mixed?ys:undefined,axisLabel:{color:ink}},
          visualMap:mixed?{show:false,min:Math.min(...rows.map(r=>Number(r[2]))),max:Math.max(...rows.map(r=>Number(r[2]))),inRange:{color:["#efedff",color]}}:undefined,
          series:[{...series,label:{show:labels,color:ink}}]} as EChartsOption,true);
      }
      draw();chart.on("click",p=>{const val=mixed?xs[(p.value as number[])[0]]:rows[p.dataIndex]?.[0]; if(val!=null)onPick?.(val);});
      const resize=new ResizeObserver(()=>chart.resize());resize.observe(el);
      const theme=new MutationObserver(draw);const ws=el.closest(".ws");if(ws)theme.observe(ws,{attributes:true,attributeFilter:["data-dark"]});
      release=()=>{theme.disconnect();resize.disconnect();chart.dispose();};
    });
    return ()=>{disposed=true;release();};
  },[result,kind,color,labels,onPick]);
  if(!result.rows.length)return <p>No matching rows.</p>;
  if(kind==="table")return <ResultTable result={result}/>;
  if(kind==="kpi")return <strong className="ws-kpi">{result.rows[0]?.[0]??"—"}</strong>;
  return <div ref={ref} className="ws-chart" role="img" aria-label={kind+" chart"}/>;
}
