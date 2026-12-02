"use client";

import { useMemo,useState } from "react";
import { numeric,temporal } from "@/lib/data/analytics";
import { aggregations,charts,valueZones,zoneLimit,zoneLabels,type Aggregation,type Binding,type Visualization,type VizFilter,type Zone } from "@/lib/data/visualization-config";
import { chooseAggregation,type VizField } from "@/lib/data/visualization-source";

export const fieldKey=(field:VizField)=>JSON.stringify([field.datasetId??"",field.measureId??"",field.name]);
const boundKey=(binding:Binding)=>JSON.stringify([binding.datasetId??"",binding.measureId??"",binding.field]);
const recordOnly=new Set(["scatter","bubble","histogram","box","candlestick","table"]);
export function useFieldMapping(config:Visualization,fields:VizField[],change:(config:Visualization)=>void){
  function accepts(zone:Zone,field:VizField){
    if(field.measureId)return valueZones.has(zone)&&!recordOnly.has(config.kind);
    const countsAllowed=zone==="value"&&!recordOnly.has(config.kind)&&!config.source.queryId&&!config.source.analysisId;
    return valueZones.has(zone)?numeric(field.type)||countsAllowed:true;
  }
  function put(zone:Zone,list:Binding[]){
    change({...config,bindings:{...config.bindings,[zone]:list}});
  }
  function assign(zone:Zone,key:string,at?:number){
    const field=fields.find(f=>fieldKey(f)===key);
    if(!field||!accepts(zone,field))return;
    const list=config.bindings[zone]??[];
    const agg=valueZones.has(zone)&&!field.measureId?chooseAggregation(field.type,Boolean(config.source.queryId||config.source.analysisId),recordOnly.has(config.kind)):"none";
    const binding:Binding={field:field.name,agg,datasetId:field.datasetId,measureId:field.measureId};
    if(at!==undefined){put(zone,list.map((item,i)=>i===at?binding:item));return;}
    if(list.some(b=>boundKey(b)===key))return;
    if(zoneLimit(config.kind,zone)>1){if(list.length<zoneLimit(config.kind,zone))put(zone,[...list,binding]);}
    else put(zone,[binding,...list.slice(1)]);
  }
  function click(field:VizField){
    const scope=charts[config.kind];
    const empty=[...scope.required,...scope.zones].find(zone=>!(config.bindings[zone]?.length)&&accepts(zone,field));
    const available=empty??scope.zones.find(zone=>zoneLimit(config.kind,zone)>1&&accepts(zone,field));
    if(available)assign(available,fieldKey(field));
  }
  return {assign,put,click,accepts};
}

export function FieldCatalog({fields,onPick}:{fields:VizField[];onPick:(field:VizField)=>void}){
  const [search,setSearch]=useState(""),[scroll,setScroll]=useState(0);
  const visible=useMemo(()=>fields.filter(f=>(f.name+" "+(f.table??"")+" "+f.type).toLowerCase().includes(search.toLowerCase())),[fields,search]);
  const size=31,from=Math.min(Math.max(0,visible.length-12),Math.max(0,Math.floor(scroll/size)-3)),to=Math.min(visible.length,from+18);
  return <>
    <label className="vz-field-search">Search fields<input type="search" value={search} onChange={e=>{setSearch(e.target.value);setScroll(0);}}/></label>
    <div className="vz-field-list" role="list" aria-label="Available fields" onScroll={e=>setScroll(e.currentTarget.scrollTop)} key={search}>
      {from>0&&<div aria-hidden="true" style={{height:from*size}}/>}
      {visible.slice(from,to).map(field=><div key={fieldKey(field)} role="listitem">
        <button draggable onDragStart={e=>{e.dataTransfer.setData("application/x-cleanlytics-field",fieldKey(field));e.dataTransfer.effectAllowed="copy";}} onClick={()=>onPick(field)}
          title={field.table?field.table+" · "+field.type:field.type}><span className="vz-field-type" aria-label={field.type}>{field.measureId?"ƒ":numeric(field.type)?"#":temporal(field.type)?"Date":"Aa"}</span><span>{field.name}</span></button>
      </div>)}
      {to<visible.length&&<div aria-hidden="true" style={{height:(visible.length-to)*size}}/>}
      {!visible.length&&<p>No matching fields.</p>}
    </div>
  </>;
}

export function FieldZones({config,fields,mapping}:{config:Visualization;fields:VizField[];mapping:ReturnType<typeof useFieldMapping>}){
  const spec=charts[config.kind],prepared=Boolean(config.source.queryId||config.source.analysisId),incompatible=Object.keys(config.bindings).filter(key=>!spec.zones.includes(key as Zone)&&(config.bindings[key as Zone]?.length??0)>0);
  const [options,setOptions]=useState(false),[invalid,setInvalid]=useState("");
  function zoneUI(zone:Zone){
    const list=config.bindings[zone]??[],valid=fields.filter(f=>mapping.accepts(zone,f));
    const write=(i:number,patch:Partial<Binding>)=>mapping.put(zone,list.map((b,j)=>i===j?{...b,...patch}:b));
    const move=(i:number)=>{
      if(i===0)return;
      const next=[...list];[next[i-1],next[i]]=[next[i],next[i-1]];mapping.put(zone,next);
    };
    return <div key={zone} className="vz-zone" aria-label={zoneLabels[zone]+" drop zone"} onDragOver={e=>e.preventDefault()} onDrop={e=>{
      e.preventDefault();
      const key=e.dataTransfer.getData("application/x-cleanlytics-field"),field=fields.find(f=>fieldKey(f)===key);
      if(!field||!mapping.accepts(zone,field))setInvalid("Choose a compatible field for "+zoneLabels[zone]+".");
      else {setInvalid("");mapping.assign(zone,key);}
    }}>
      <label>{zoneLabels[zone]}{spec.required.includes(zone)&&!list.length?" (required)":""}
        <select aria-label={zoneLabels[zone]} value={zoneLimit(config.kind,zone)===1&&list[0]?boundKey(list[0]):""} onChange={e=>{setInvalid("");if(e.target.value)mapping.assign(zone,e.target.value);else if(zoneLimit(config.kind,zone)===1)mapping.put(zone,[]);}}>
          <option value="">{list.length&&zoneLimit(config.kind,zone)>1?"Add field…":"Drop or select a field"}</option>
          {zoneLimit(config.kind,zone)===1&&list[0]&&!valid.some(f=>fieldKey(f)===boundKey(list[0]))&&<option value={boundKey(list[0])}>{list[0].field} · unavailable</option>}
          {valid.map(f=><option key={fieldKey(f)} value={fieldKey(f)}>{f.table?f.table+" · ":""}{f.name}</option>)}
        </select>
      </label>
      {list.map((binding,i)=><details key={i} className="vz-bound">
        <summary>{binding.alias||binding.field} <small>{binding.measureId?"Calculated measure":aggregations[binding.agg]}</small></summary>
        <div className="vz-controls">
          <label>Replace field<select aria-label={"Replace "+binding.field} value={boundKey(binding)} onChange={e=>mapping.assign(zone,e.target.value,i)}>
            {!valid.some(f=>fieldKey(f)===boundKey(binding))&&<option value={boundKey(binding)}>{binding.field} · unavailable</option>}
            {valid.map(f=><option key={fieldKey(f)} value={fieldKey(f)}>{f.table?f.table+" · ":""}{f.name}</option>)}
          </select></label>
          <label>Field alias<input value={binding.alias??""} maxLength={300} onChange={e=>write(i,{alias:e.target.value})}/></label>
          {valueZones.has(zone)&&!prepared&&!binding.measureId&&<><label>Aggregation<select value={binding.agg} onChange={e=>write(i,{agg:e.target.value as Aggregation})}>{Object.entries(aggregations).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
            {binding.agg==="weighted"&&<label>Weight field<select value={binding.weight??""} onChange={e=>write(i,{weight:e.target.value||undefined})}><option value="">Select weight</option>{fields.filter(f=>numeric(f.type)&&!f.datasetId).map(f=><option key={f.name}>{f.name}</option>)}</select></label>}
            {binding.agg==="percentile"&&<label>Percentile<input type="number" min="0" max="100" value={binding.percentile??50} onChange={e=>write(i,{percentile:Math.min(100,Math.max(0,Number(e.target.value)))})}/></label>}
            {!recordOnly.has(config.kind)&&<label>Aggregate expression<input value={binding.expression??""} maxLength={500} onChange={e=>write(i,{expression:e.target.value||undefined})}/></label>}</>}
          {!valueZones.has(zone)&&temporal(fields.find(f=>fieldKey(f)===boundKey(binding))?.type??"")&&<label>Date hierarchy<select value={binding.period??""} onChange={e=>write(i,{period:(e.target.value||undefined) as Binding["period"]})}><option value="">Exact value</option>{["day","week","month","quarter","year","fiscal-quarter","fiscal-year"].map(x=><option key={x}>{x}</option>)}</select></label>}
          {zone==="category"&&numeric(fields.find(f=>fieldKey(f)===boundKey(binding))?.type??"")&&<label>Numeric bin width<input type="number" min="0" value={binding.bin??0} onChange={e=>write(i,{bin:+e.target.value>0?+e.target.value:undefined})}/></label>}
          <div className="vz-inline"><button className="ws-tool" disabled={!i} onClick={()=>move(i)}>Move field up</button><button className="ws-tool" onClick={()=>mapping.put(zone,list.filter((_,j)=>j!==i))}>Remove field</button></div>
        </div>
      </details>)}
    </div>;
  }
  return <div className="vz-controls">
    {spec.required.map(zoneUI)}
    {spec.zones.length>spec.required.length&&<details open={options} onToggle={e=>setOptions(e.currentTarget.open)}><summary>Optional fields</summary>{spec.zones.filter(zone=>!spec.required.includes(zone)).map(zoneUI)}</details>}
    {incompatible.length>0&&<p>Retained mappings for other charts · {incompatible.map(key=>zoneLabels[key as Zone]).join(", ")}.</p>}
    {invalid&&<p role="alert">{invalid}</p>}
  </div>;
}

const operators:Record<VizFilter["op"],string>={equals:"Equals",in:"Any of",contains:"Contains",min:"At least",max:"At most",between:"Between",missing:"Is missing",present:"Is present",recent:"In last N days"};
export function VisualizationFilters({label,fields,filters,change}:{label:string;fields:VizField[];filters:VizFilter[];change:(filters:VizFilter[])=>void}){
  const actual=fields.filter(f=>!f.measureId);
  const [editing,setEditing]=useState<string>();
  function update(id:string,patch:Partial<VizFilter>){change(filters.map(f=>f.id===id?{...f,...patch}:f));}
  function add(){
    const first=actual[0];if(!first)return;
    const id=crypto.randomUUID();
    change([...filters,{id,field:first.name,datasetId:first.datasetId,op:"equals",value:"",group:0,enabled:false}]);
    setEditing(id);
  }
  return <details className="vz-disclosure"><summary>{label} · {filters.filter(f=>f.enabled).length} active</summary>
    {filters.map(f=><div key={f.id} className="vz-filter">
      <div className="vz-inline"><button className="ws-tool" onClick={()=>setEditing(editing===f.id?undefined:f.id)}>{f.field} {operators[f.op].toLowerCase()} {f.value}</button>
        <label><input type="checkbox" aria-label={"Enable "+label+" "+f.field} checked={f.enabled} onChange={e=>update(f.id,{enabled:e.target.checked})}/>Active</label><button aria-label={"Remove filter "+f.field} className="ws-tool" onClick={()=>change(filters.filter(item=>item.id!==f.id))}>Remove</button></div>
      {editing===f.id&&<div className="vz-controls">
        <label>Filter field<select value={fieldKey({name:f.field,type:"",datasetId:f.datasetId})} onChange={e=>{const match=actual.find(field=>fieldKey(field)===e.target.value);if(match)update(f.id,{field:match.name,datasetId:match.datasetId});}}>{actual.map(field=><option value={fieldKey(field)} key={fieldKey(field)}>{field.table?field.table+" · ":""}{field.name}</option>)}</select></label>
        <label>Condition<select aria-label="Filter condition" value={f.op} onChange={e=>update(f.id,{op:e.target.value as VizFilter["op"]})}>{Object.entries(operators).map(([op,name])=><option key={op} value={op}>{name}</option>)}</select></label>
        {f.op==="in"?<label>Categories (one per line)<textarea value={f.value} maxLength={300} onChange={e=>update(f.id,{value:e.target.value})}/></label>:!["missing","present"].includes(f.op)&&<label>Filter value<input value={f.value} maxLength={300} onChange={e=>update(f.id,{value:e.target.value})}/></label>}
        {f.op==="between"&&<label>Upper bound<input value={f.until??""} onChange={e=>update(f.id,{until:e.target.value})}/></label>}
        <label>AND group<select value={f.group} onChange={e=>update(f.id,{group:+e.target.value})}>{[0,1,2,3,4].map(n=><option key={n} value={n}>{n+1}</option>)}</select></label>
      </div>}
    </div>)}
    {filters.length>1&&<p>All conditions in a group must match. A match in any group is included.</p>}
    <div className="vz-inline"><button className="ws-tool" disabled={!actual.length||filters.length>=24} onClick={add}>Add {label.toLowerCase().replace(" filters","")} filter</button>{filters.length>0&&<button className="ws-tool" onClick={()=>change([])}>Clear {label.toLowerCase()}</button>}</div>
  </details>;
}
