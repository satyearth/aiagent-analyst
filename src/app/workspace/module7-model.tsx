"use client";

import Link from "next/link";
import { useState } from "react";
import { editProject, type Dataset, type Project } from "@/lib/data/catalog";
import { emptyModel, queryModel } from "@/lib/data/modeling";
import type { Filter, Result } from "@/lib/data/analytics";
import { AnalysisJob, FieldChoice } from "./module7-panels";
import { Chart, ResultTable } from "./chart";

export type RelatedSettings = {
  measureId: string;
  dimensionId: string;
  group: string;
  drillField: string;
  picked: string;
  filterTable: string;
  filterField: string;
  filterValue: string;
};
export const defaultRelatedSettings: RelatedSettings = {
  measureId: "", dimensionId: "", group: "", drillField: "", picked: "",
  filterTable: "", filterField: "", filterValue: "",
};

export function RelatedAnalysis({data,datasets,project,filters,onResult,refresh,settings,changeSettings}:{
  data:Dataset; datasets:Dataset[]; project:Project; filters:Filter[]; onResult:(r:Result)=>void;refresh:()=>Promise<void>;
  settings:RelatedSettings; changeSettings:(settings:RelatedSettings)=>void;
}){
  const model=project.model??emptyModel;
  const {measureId,dimensionId,group,drillField,picked,filterTable,filterField,filterValue}=settings;
  const update=(patch:Partial<RelatedSettings>)=>changeSettings({...settings,...patch});
  const [measureName,setMeasureName]=useState(""),[expression,setExpression]=useState("COUNT(*)"),[message,setMessage]=useState("");
  const available=model.measures.filter(m=>m.datasetId===data.id);
  const measure = measureId ? available.find(m => m.id === measureId) : available[0];
  const dimension = dimensionId ? datasets.find(d => d.id === dimensionId) : data;
  const filterDataset = datasets.find(d => d.id === filterTable);
  const invalidMapping = !dimension || (filterTable && !filterDataset) ||
    (group && !dimension.columns.some(c => c.name === group)) ||
    (drillField && !dimension.columns.some(c => c.name === drillField)) ||
    (filterField && !filterDataset?.columns.some(c => c.name === filterField));
  const dimGroup = group || dimension?.columns[0].name || "";
  const currentGroup = picked && drillField ? drillField : dimGroup;
  const applied=[...filters.map(filter=>({datasetId:data.id,filter}))];
  if(picked&&dimension)applied.push({datasetId:dimension.id,filter:{field:dimGroup,mode:"equals",value:picked}});
  if(filterDataset&&filterValue)applied.push({datasetId:filterDataset.id,filter:{field:filterField||filterDataset.columns[0].name,mode:"equals",value:filterValue}});
  async function save(){
    if(!measureName.trim())return;
    const item={id:crypto.randomUUID(),datasetId:data.id,name:measureName.trim(),expression};
    try{
      await queryModel(emptyModel,[data],item,data,data.columns[0].name);
      await editProject(project.id,p=>({model:{...(p.model??emptyModel),measures:[...(p.model?.measures??[]),item]}}));
      await refresh();update({measureId:item.id});setMessage("Calculated measure saved.");
    }catch(e){setMessage(String(e));}
  }
  const tableOptions=datasets.map(d=><option key={d.id} value={d.id}>{d.name}{d.step?" · "+d.step.label:""}</option>);
  return <section className="ws-panel ws-data ws-controls"><h2>Related tables</h2>
    <p>Choose a fact dataset and a measure. The model validates lookup paths before grouping. <Link href="/workspace/data-model">Open Data Model</Link></p>
    <details><summary>Create a calculated measure</summary><fieldset><legend>{data.name}</legend>
      <label>Name<input aria-label="Calculated measure name" value={measureName} onChange={e=>setMeasureName(e.target.value)}/></label>
      <label>Expression<input aria-label="Calculated measure expression" value={expression} onChange={e=>setExpression(e.target.value)}/></label>
      <button disabled={!measureName.trim()} onClick={()=>void save()}>Save calculated measure</button>
    </fieldset>{message&&<p role="status">{message}</p>}</details>
    {measure&&dimension&&!invalidMapping?<><fieldset><legend>Grouping and filters</legend>
      <label>Fact measure<select aria-label="Fact measure" value={measure.id} onChange={e=>update({measureId:e.target.value})}>{available.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label>Dimension table<select aria-label="Dimension table" value={dimension.id} onChange={e=>update({dimensionId:e.target.value,group:"",drillField:"",picked:""})}>{tableOptions}</select></label>
      <FieldChoice label="Dimension grouping" value={dimGroup} options={dimension.columns.map(c=>c.name)} change={group=>update({group,picked:"",drillField:""})}/>
      <FieldChoice label="Drill dimension field" value={drillField} options={dimension.columns.map(c=>c.name).filter(c=>c!==dimGroup)} change={drillField=>update({drillField,picked:""})} empty="No further grouping"/>
      <label>Related filter table<select aria-label="Related filter table" value={filterTable} onChange={e=>update({filterTable:e.target.value,filterField:""})}><option value="">No related filter</option>{tableOptions}</select></label>
      {filterDataset&&<><FieldChoice label="Related filter field" value={filterField||filterDataset.columns[0].name} options={filterDataset.columns.map(c=>c.name)} change={filterField=>update({filterField})}/>
        <label>Related filter equals<input aria-label="Related filter equals" value={filterValue} onChange={e=>update({filterValue:e.target.value})}/></label></>}
      {picked&&<button onClick={()=>update({picked:""})}>Drill up from {picked}</button>}
    </fieldset>
    <AnalysisJob key={JSON.stringify([model,measure.id,dimension.id,dimension.storageKey,filterDataset?.storageKey,currentGroup,applied])} label="Run related analysis" accept={onResult} run={signal=>queryModel(model,datasets,measure,dimension,currentGroup,undefined,{filters:applied,signal})}>
      {r=><><Chart result={r} kind="bar" onPick={drillField&&!picked?picked=>update({picked}):undefined}/>
        {drillField&&!picked&&<FieldChoice label="Drill into group" value="" options={r.rows.flatMap(row=>row[0]===null?[]:[row[0]])} change={picked=>update({picked})} empty="Select group"/>}
        <ResultTable result={r}/></>}
    </AnalysisJob></>:
      measureId||invalidMapping?<p role="alert">A saved model table, measure or field is unavailable. <button className="ws-tool" onClick={()=>changeSettings(defaultRelatedSettings)}>Reset related settings</button></p>:
      <p>Save a calculated measure for this fact table to begin.</p>}
  </section>;
}
