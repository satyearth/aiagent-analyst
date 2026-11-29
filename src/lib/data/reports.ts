import type {Dataset} from "./catalog";
import {readDataset} from "./catalog";
import {query,aggregate,recommend,statistics,type Result} from "./analytics";
import {table} from "./engine";
import {execute} from "./sql-run";
import {widgetResult} from "./boards";

export interface Section {id:string;title:string;text:string;kind:string;result?:Result;color?:string;labels?:boolean}
export interface Report {id:string;title:string;description:string;layout:"single"|"columns";sections:Section[]}
export function freshReport(data:Dataset):Report{return {id:crypto.randomUUID(),title:data.name+" report",description:"",layout:"single",sections:[]};}
export async function capture(data:Dataset,all:Dataset[],source:string,signal:AbortSignal):Promise<Section>{
  const d=await readDataset(data.id);if(!d)throw new Error("Dataset is no longer available.");
  const section:Section={id:crypto.randomUUID(),title:source,text:"",kind:"text"};
  const mapping=recommend(data);
  if(source==="Dataset summary") section.text=`${data.name} contains ${data.rowCount.toLocaleString()} rows and ${data.columns.length} columns. Source format: ${data.format.toUpperCase()}.`;
  else if(source==="KPI"){section.title="Row count";section.kind="kpi";section.result=await execute(data,"SELECT count(*) AS rows FROM dataset",signal);}
  else if(source==="Data table"){section.kind="table";section.result=await query(data,"SELECT * FROM "+table(data.id)+" LIMIT 25");section.text="First 25 rows, or all rows for smaller datasets.";}
  else if(source==="Recommended chart"){section.kind=mapping.kind;section.title=mapping.measure+" by "+mapping.dimension;section.result=await aggregate(data,mapping,[]);}
  else if(source==="Analytical findings"){
    const r=await statistics(data,mapping.measure,mapping.second,[]), cells=Object.fromEntries(r.columns.map((c,i)=>[c,r.rows[0][i]]));
    section.text=`${mapping.measure}: ${cells.Numeric_count} finite numeric observations. Mean ${cells.Mean??"unavailable"}, median ${cells.Median??"unavailable"}. ${cells.IQR_outliers} observations fall outside the IQR fences.`;
  }else if(source==="Cleaning summary"){
    const steps=[];let item:Dataset|undefined=data;const visited=new Set<string>();
    while(item?.step&&!visited.has(item.id)){visited.add(item.id);steps.unshift(item.step.label+" · "+item.step.affected+" affected rows");const parent:string|undefined=item.parentId;item=all.find(x=>x.id===parent);}
    section.text=steps.join("\n")||"Original dataset. No cleaning steps recorded.";
  }else if(source.startsWith("query:")){
    const saved=d.queries?.saved.find(q=>q.id===source.slice(6));if(!saved)throw new Error("Saved query is unavailable.");
    section.title=saved.name;section.kind="table";section.result=await execute(data,saved.sql,signal);
  }else{
    const board=d.boards?.items.find(b=>b.widgets.some(w=>"widget:"+w.id===source));
    const w=board?.widgets.find(w=>"widget:"+w.id===source);if(!w||!board)throw new Error("Widget is unavailable.");
    section.title=w.title||w.mapping.measure;section.kind=w.mapping.kind;section.color=w.color;section.labels=w.labels;
    section.result=await widgetResult(data,w,board.filters,d.queries?.saved.find(q=>q.id===w.queryId));
  }
  signal.throwIfAborted();return section;
}
