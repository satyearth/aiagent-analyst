"use client";

import Link from "next/link";
import { useState } from "react";
import { editProject, type Dataset, type Project } from "@/lib/data/catalog";
import { emptyModel, queryModel } from "@/lib/data/modeling";
import type { Filter, Result } from "@/lib/data/analytics";
import { AnalysisJob, FieldChoice } from "./module7-panels";
import { Chart, ResultTable } from "./chart";

export function RelatedAnalysis({data,datasets,project,filters,onResult,refresh}:{
  data:Dataset; datasets:Dataset[]; project:Project; filters:Filter[]; onResult:(r:Result)=>void;refresh:()=>Promise<void>;
}){
  const model=project.model??emptyModel;
  const [measureId,setMeasure]=useState("");
  const [dimensionId,setDimension]=useState("");
  const [group,setGroup]=useState(""),[drillField,setDrillField]=useState(""),[picked,setPicked]=useState("");
  const [filterTable,setFilterTable]=useState(""),[filterField,setFilterField]=useState(""),[filterValue,setFilterValue]=useState("");
  const [measureName,setMeasureName]=useState(""),[expression,setExpression]=useState("COUNT(*)"),[message,setMessage]=useState("");
  const available=model.measures.filter(m=>m.datasetId===data.id);
  const measure=available.find(m=>m.id===measureId)??available[0];
  const dimension=datasets.find(d=>d.id===dimensionId)??data;
  const dimGroup=group||dimension.columns[0].name;
  const currentGroup=picked&&drillField?drillField:dimGroup;
  const filterDataset=datasets.find(d=>d.id===filterTable);
  const applied=[...filters.map(filter=>({datasetId:data.id,filter}))];
  if(picked)applied.push({datasetId:dimension.id,filter:{field:dimGroup,mode:"equals",value:picked}});
  if(filterDataset&&filterValue)applied.push({datasetId:filterDataset.id,filter:{field:filterField||filterDataset.columns[0].name,mode:"equals",value:filterValue}});
  async function save(){
    if(!measureName.trim())return;
    const item={id:crypto.randomUUID(),datasetId:data.id,name:measureName.trim(),expression};
    try{
      await queryModel(emptyModel,[data],item,data,data.columns[0].name);
      await editProject(project.id,p=>({model:{...(p.model??emptyModel),measures:[...(p.model?.measures??[]),item]}}));
      await refresh();setMeasure(item.id);setMessage("Calculated measure saved.");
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
    {measure?<><fieldset><legend>Grouping and filters</legend>
      <label>Fact measure<select aria-label="Fact measure" value={measure.id} onChange={e=>setMeasure(e.target.value)}>{available.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label>Dimension table<select aria-label="Dimension table" value={dimension.id} onChange={e=>{setDimension(e.target.value);setGroup("");setDrillField("");setPicked("");}}>{tableOptions}</select></label>
      <FieldChoice label="Dimension grouping" value={dimGroup} options={dimension.columns.map(c=>c.name)} change={g=>{setGroup(g);setPicked("");setDrillField("");}}/>
      <FieldChoice label="Drill dimension field" value={drillField} options={dimension.columns.map(c=>c.name).filter(c=>c!==dimGroup)} change={v=>{setDrillField(v);setPicked("");}} empty="No further grouping"/>
      <label>Related filter table<select aria-label="Related filter table" value={filterTable} onChange={e=>{setFilterTable(e.target.value);setFilterField("");}}><option value="">No related filter</option>{tableOptions}</select></label>
      {filterDataset&&<><FieldChoice label="Related filter field" value={filterField||filterDataset.columns[0].name} options={filterDataset.columns.map(c=>c.name)} change={setFilterField}/>
        <label>Related filter equals<input aria-label="Related filter equals" value={filterValue} onChange={e=>setFilterValue(e.target.value)}/></label></>}
      {picked&&<button onClick={()=>setPicked("")}>Drill up from {picked}</button>}
    </fieldset>
    <AnalysisJob key={JSON.stringify([model,measure.id,dimension.id,currentGroup,applied])} label="Run related analysis" accept={onResult} run={signal=>queryModel(model,datasets,measure,dimension,currentGroup,undefined,{filters:applied,signal})}>
      {r=><><Chart result={r} kind="bar" onPick={drillField&&!picked?setPicked:undefined}/>
        {drillField&&!picked&&<FieldChoice label="Drill into group" value="" options={r.rows.flatMap(row=>row[0]===null?[]:[row[0]])} change={setPicked} empty="Select group"/>}
        <ResultTable result={r}/></>}
    </AnalysisJob></>:<p>Save a calculated measure for this fact table to begin.</p>}
  </section>;
}
