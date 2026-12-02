"use client";

import { useEffect,useMemo,useRef,useState } from "react";
import type { ECharts } from "echarts";
import { createChart,observeChart } from "@/lib/data/chart-renderer";
import { paperChart, workspaceChart } from "@/lib/data/chart-theme";
import { charts,type Visualization } from "@/lib/data/visualization-config";
import { visualizationOption } from "@/lib/data/visualization-option";
import type { VizResult } from "@/lib/data/visualization-query";

export function VisualizationTable({data,select}:{data:VizResult;select?:(row:number)=>void}){
  const [position,page]=useState(0),[search,setSearch]=useState(""),[sort,setSort]=useState<{column:number;reverse:boolean}>();
  const rows=useMemo(()=>{
    const term=search.toLowerCase(),hits=data.result.rows.map((cells,i)=>({cells,i})).filter(({cells})=>!term||cells.some(value=>value?.toLowerCase().includes(term)));
    if(sort)hits.sort((a,b)=>{
      const x=a.cells[sort.column],y=b.cells[sort.column];
      const comp=x===null?Number(y!==null):y===null?-1:x.localeCompare(y,undefined,{numeric:true});
      return sort.reverse?-comp:comp;
    });
    return hits;
  },[data,search,sort]);
  const pages=Math.max(1, Math.ceil(rows.length/30)), at=Math.min(position,pages-1);
  return <div className="vz-table">
    <div className="vz-inline"><label>Find in result<input type="search" value={search} onChange={e=>{setSearch(e.target.value);page(0);}}/></label>
      <button className="ws-tool" disabled={!at} onClick={()=>page(at-1)}>Previous rows</button>
      <button className="ws-tool" disabled={at+1>=pages} onClick={()=>page(at+1)}>Next rows</button>
      <small>Page {at+1} of {pages}</small></div>
    <div className="ws-grid-scroll"><table><thead><tr>{select&&<th scope="col">Rows</th>}{data.result.columns.map((col,i)=><th scope="col" key={i}><button aria-label={"Sort by "+col} onClick={()=>setSort({column:i,reverse:sort?.column===i?!sort.reverse:false})}>{col}</button></th>)}</tr></thead>
      <tbody>{rows.slice(at*30,(at+1)*30).map(({cells,i})=><tr key={i}>{select&&<th scope="row"><button onClick={()=>select(i)} aria-label={"Select row "+(i+1)}>{i+1}</button></th>}
        {cells.map((value,j)=><td key={j}>{value??<em>Missing</em>}</td>)}</tr>)}</tbody></table></div>
    {!rows.length&&<p>No rows match.</p>}
  </div>;
}

export function VisualizationCanvas({data,config,selection,onSelect,zoomKey=0,ready}:{data:VizResult;config:Visualization;selection?:ReadonlySet<string>;onSelect?:(rows:number[],multiple:boolean)=>void;zoomKey?:number;ready?:(instance:ECharts)=>void}){
  const host=useRef<HTMLDivElement>(null);
  const callbacks=useRef({onSelect,ready}); 
  const [failure,setFailure]=useState<{config:Visualization;data:VizResult;message:string}>();
  useEffect(()=>{callbacks.current={onSelect,ready};},[onSelect,ready]);
  const check=useMemo(()=>{
    if(config.kind==="table"||!data.result.rows.length)return "";
    try{visualizationOption(data,config,paperChart,selection);return "";}
    catch(error){return error instanceof Error?error.message:String(error);}
  },[data,config,selection]);
  useEffect(()=>{
    const element=host.current;if(!element||check||config.kind==="table")return;
    let cancelled=false,dispose=()=>{};
    const controller=new AbortController();
    void createChart(element,"svg",undefined,undefined,controller.signal).then(chart=>{
      if(cancelled){chart.dispose();return;}
      dispose=()=>chart.dispose();
      dispose=observeChart(element,chart,()=>visualizationOption(data,config,workspaceChart(element),selection));
      chart.on("click",params=>{
        const hit=(params.data as {rowIndex?:number}|undefined)?.rowIndex;
        if(hit===undefined||hit<0)return;
        const mouse=params.event?.event as MouseEvent|undefined;
        callbacks.current.onSelect?.([hit],Boolean(mouse?.ctrlKey||mouse?.metaKey||mouse?.shiftKey));
      });
      chart.on("brushSelected",params=>{
        const {batch}=params as unknown as {batch?:{selected:{seriesIndex:number;dataIndex:number[]}[]}[]};
        const options=chart.getOption().series as {data?:{rowIndex?:number}[]}[];
        const selected=batch?.flatMap(item=>item.selected.flatMap((series)=>series.dataIndex.flatMap(i=>{
          const pos=options[series.seriesIndex]?.data?.[i]?.rowIndex;
          return pos===undefined||pos<0?[]:[pos];
        })))??[];
        if(selected.length)callbacks.current.onSelect?.([...new Set(selected)],true);
      });
      callbacks.current.ready?.(chart);
    }).catch(error=>{if(!cancelled){dispose();dispose=()=>{};setFailure({config,data,message:String(error)});}});
    return ()=>{cancelled=true;controller.abort();dispose();};
  },[data,config,selection,check,zoomKey]);
  const error=check||(failure?.config===config&&failure.data===data?failure.message:"");
  if(error)return <p className="vz-state" role="alert">{error}</p>;
  if(!data.result.rows.length)return <p className="vz-state">No records match the current mappings and filters.</p>;
  if(config.kind==="table")return <VisualizationTable data={data} select={onSelect?(row)=>onSelect([row],false):undefined}/>;
  return <div className="vz-chart" ref={host} role="img" aria-label={charts[config.kind].label+" visualization of "+data.result.rows.length+" results"}/>;
}
