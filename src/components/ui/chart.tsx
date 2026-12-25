"use client";
import { useEffect,useEffectEvent,useRef,useState } from "react";
import type { Result } from "@/lib/analytics/analytics";
import type { EChartsOption } from "echarts";
import { buildChartOption } from "@/lib/charts/chart-option";
import { chartPalette, workspaceChart, type ChartTheme } from "@/lib/charts/chart-theme";
import {createChart,observeChart} from "@/lib/charts/chart-renderer";

function resolveChartColor(color: string | undefined, theme: ChartTheme): string | undefined {
  if (!color) return undefined;
  const idx = chartPalette.findIndex(hex => hex.toLowerCase() === color.toLowerCase());
  return idx >= 0 ? theme.palette[idx] : color;
}

type DrawPlot = (theme: ChartTheme) => EChartsOption;

export function ChartPlot({ draw, label }: { draw: DrawPlot; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [failure, setFailure] = useState<{ draw: DrawPlot }>();
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const controller = new AbortController();
    let release = () => {};
    void createChart(element, "svg", undefined, undefined, controller.signal).then(chart => {
      release = () => chart.dispose();
      release = observeChart(element, chart, () => draw(workspaceChart(element)));
    }).catch(() => {
      if (!controller.signal.aborted) {
        release();
        release = () => {};
        setFailure({ draw });
      }
    });
    return () => { controller.abort(); release(); };
  }, [draw]);
  if (failure?.draw === draw) return <p role="alert">The chart could not render.</p>;
  return <div className="ws-chart" role="img" aria-label={label} ref={host} />;
}

export function ResultTable({result, nullLabel = "NULL", label = "Result table"}:{result:Result; nullLabel?:string; label?:string}) {
  const numeric = result.columns.map((_, index) => {
    const values = result.rows.flatMap(row => row[index] == null ? [] : [row[index]]);
    return values.length > 0 && values.every(value => value.trim() !== "" && Number.isFinite(Number(value)));
  });
  return <div className="ws-grid-scroll" tabIndex={0} role="region" aria-label={label}><table><thead><tr>{result.columns.map((c,i)=><th scope="col" key={i}>{c}</th>)}</tr></thead><tbody>{result.rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j} data-numeric={numeric[j] || undefined}>{v??nullLabel}</td>)}</tr>)}</tbody></table></div>;
}
export function Chart({result,kind,color,labels=false,legend=false,integerTicks=false,smoothLines=true,onPick}:{result:Result;kind:string;color?:string;labels?:boolean;legend?:boolean;integerTicks?:boolean;smoothLines?:boolean;onPick?:(value:string)=>void}) {
  const ref=useRef<HTMLDivElement>(null);
  const [failure,setFailure]=useState<Result>();
  const selectValue = useEffectEvent((value:string) => onPick?.(value));
  useEffect(()=>{
    const el=ref.current;
    if(!el || kind==="kpi" || kind==="table") return;
    const controller=new AbortController();
    let release=()=>{};
    void createChart(el,"svg",undefined,undefined,controller.signal,kind).then(chart=>{
      if(controller.signal.aborted){chart.dispose();return;}
      release=()=>chart.dispose();
      release=observeChart(el,chart,()=>{const theme=workspaceChart(el);return buildChartOption(result,kind,theme,resolveChartColor(color,theme),labels,legend,integerTicks,smoothLines);});
      chart.on("click",p=>{const xs=Array.from(new Set(result.rows.map(r=>r[0]??"NULL")));const val=kind==="heatmap"?xs[(p.value as number[])[0]]:result.rows[p.dataIndex]?.[0]; if(val!=null)selectValue(val);});
    }).catch(()=>{if(!controller.signal.aborted){release();setFailure(result);}});
    return ()=>{controller.abort();release();};
  },[result,kind,color,labels,legend,integerTicks,smoothLines]);
  if(failure===result)return <p role="alert">The chart could not render.</p>;
  if(!result.rows.length)return <p className="ws-chart-state">No matching rows. Change the filters to see more data.</p>;
  if(kind==="table")return <ResultTable result={result}/>;
  if(kind==="kpi")return <strong className="ws-kpi">{result.rows[0]?.[0]??"—"}</strong>;
  return <div ref={ref} className="ws-chart" role="img" aria-label={kind+" chart"} aria-description={result.columns.length > 1 ? result.columns[1]+" by "+result.columns[0] : undefined}/>;
}
