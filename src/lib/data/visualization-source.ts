import type { Dataset, Project } from "./catalog";
import { readQueries } from "./catalog";
import { numeric,temporal,type Filter,type Result } from "./analytics";
import { database, ensureTable, identifier, literal } from "./engine";
import { queryModel } from "./modeling";
import { runTechnique, techniqueConfigurations } from "./module7-techniques";
import { catalogNames, validateScript } from "./studio-sql";
import { charts, valueZones, versionOf, type Binding, type Visualization, type VizFilter } from "./visualization-config";
import { runVisualization, vizDataset, type VizResult, type VizSource } from "./visualization-query";

export type VizField = { name:string; type:string; datasetId?:string; measureId?:string; table?:string };
const noteRows=(name:string)=>"Source · "+name+" · Uses returned rows as-is.";
const sanitizeName=(name:string)=>name.toLowerCase();
function fromResult(data:Dataset,result:Result,knownTypes?:string[]){
  const names=new Set<string>();
  const schema={...data,columns:result.columns.map((column,i)=>{
    let name=column || "Column "+(i+1),suffix=2;
    while(names.has(sanitizeName(name)))name=column+" ("+suffix+++ ")";
    names.add(sanitizeName(name));
    const items=result.rows.map(row=>row[i]).filter(v=>v!==null);
    const inferred=items.length&&items.every(v=>v!==undefined&&/^-?\d+$/.test(v.trim())&&Number.isSafeInteger(Number(v)))?"BIGINT":
      items.length&&items.every(v=>v!==undefined&&v.trim()!==""&&Number.isFinite(Number(v)))?"DOUBLE":
      items.length&&items.every(v=>/^\d{4}-\d{2}-\d{2}$/.test(v??""))?"DATE":"VARCHAR";
    const requested=knownTypes?.[i];
    const type=requested?(numeric(requested)?"DOUBLE":/^TIMESTAMP/.test(requested)?"TIMESTAMP":requested==="DATE"?"DATE":"VARCHAR"):inferred;
    return {name,type};
  })};
  const rows=result.rows.slice(0,1000);
  const typed=(v:string|null|undefined,i:number)=>{
    const type=schema.columns[i].type;
    return (v==null?"NULL":literal(v))+"::"+type;
  };
  const alias=schema.columns.map(c=>identifier(c.name)).join(",");
  const relation=rows.length?"(VALUES "+rows.map(r=>"("+schema.columns.map((_,i)=>typed(r[i],i)).join(",")+")").join(",")+") AS visual_input("+alias+")":
    "(SELECT "+schema.columns.map(c=>"NULL::"+c.type+" AS "+identifier(c.name)).join(",")+" WHERE false) AS visual_input";
  return {schema,data,relation,prepared:true} satisfies VizSource;
}

export async function preparedVizSource(data:Dataset,datasets:Dataset[],source:Visualization["source"],signal:AbortSignal):Promise<{input:VizSource;deps:Dataset[];notes:string[]}>{
  if(source.queryId){
    const queryBook=await readQueries(data.id),saved=queryBook.saved.find(q=>q.id===source.queryId);
    if(!saved)throw new Error("The saved SQL query is missing.");
    const conn=await (await database()).connect();
    const cancel=()=>{void conn.cancelSent().catch(()=>{});};
    signal.addEventListener("abort",cancel);
    try{
      const [statement,...other]=await validateScript(conn,catalogNames(data,datasets),saved.sql,signal,queryBook.studioViews);
      if(other.length||statement.parameters.length)throw new Error("Visualize one saved SQL statement without named parameters. Use the SQL Studio snapshot action for parameterized results.");
      if(saved.dependencies?.some(dep=>!statement.dependencies.some(d=>d.id===dep.id&&d.storageKey===dep.version)))throw new Error("The saved query has a changed source version. Review and save it in SQL Studio.");
      await Promise.all(statement.dependencies.map(ensureTable));
      signal.throwIfAborted();
      const desc=await conn.query("DESCRIBE ("+statement.sql+")");
      const columns=desc.toArray().map(r=>({name:String(r.column_name),type:String(r.column_type)}));
      if(!columns.length||columns.length>64||new Set(columns.map(c=>sanitizeName(c.name))).size!==columns.length)throw new Error("Use up to 64 uniquely named SQL result columns.");
      return {input:{schema:{...data,columns},data,relation:"("+statement.sql+") AS visual_input",prepared:true},deps:statement.dependencies,notes:[noteRows(saved.name)]};
    }finally{signal.removeEventListener("abort",cancel);await conn.close();}
  }
  if(source.analysisId){
    const saved=techniqueConfigurations(data).find(a=>a.name===source.analysisId);
    if(!saved)throw new Error("The saved analytical configuration is missing.");
    const analysis=await runTechnique(data,saved.filters,saved.config,signal);
    return {input:fromResult(data,analysis.chartRows??analysis.result),deps:[data],notes:[noteRows(saved.name),analysis.note, "The analytical source retains its own bounded result and configured filters."]};
  }
  return {input:{schema:data,data},deps:[data],notes:[]};
}

function plainModelFilters(filters:VizFilter[],data:Dataset,datasets:Dataset[]){
  const active=filters.filter(f=>f.enabled);
  if(new Set(active.map(f=>f.group)).size>1)throw new Error("Modeled charts use one AND group for each filter scope.");
  const result:{datasetId:string;filter:Filter}[]=[];
  for(const item of active){
    const datasetId=item.datasetId??data.id;
    const modes={equals:"equals",contains:"contains",min:"at least",max:"at most",missing:"missing"} as const;
    const mode=modes[item.op as keyof typeof modes];
    if(!mode)throw new Error("Modeled filters support equality, text search, numeric bounds and missing values.");
    const type=datasets.find(d=>d.id===datasetId)?.columns.find(c=>c.name===item.field)?.type??"";
    const valueMode=temporal(type)&&item.op==="min"?"from":temporal(type)&&item.op==="max"?"until":mode;
    result.push({datasetId,filter:{field:item.field,value:item.value,mode:valueMode}});
  }
  return result;
}

function modelBindings(config:Visualization){
  return charts[config.kind].zones.filter(zone=>zone!=="detail"||["treemap","heatmap","table"].includes(config.kind)).flatMap(zone=>(config.bindings[zone]??[]).map(binding=>({zone,binding})));
}
async function fromModel(data:Dataset,datasets:Dataset[],project:Project,config:Visualization,filters:VizFilter[],signal:AbortSignal,contextFilters:VizFilter[]){
  const model=project.model;
  if(!model)throw new Error("Configure active relationships in Data Model.");
  const selected=modelBindings(config).filter(item=>item.binding.measureId);
  const dimensions=modelBindings(config).filter(item=>!item.binding.measureId);
  const dimIds=new Set(dimensions.map(({binding})=>binding.datasetId??data.id));
  if(dimIds.size>1||dimensions.length>4||!dimensions.length||!selected.length||selected.length>4)
    throw new Error("Model charts use one related dimension table, one to four group fields and one to four calculated measures.");
  const dimension=datasets.find(d=>d.id===[...dimIds][0]);
  if(!dimension)throw new Error("The related dimension is outside the project.");
  if(dimensions.some(({binding,zone})=>binding.agg!=="none"||binding.period||binding.bin||valueZones.has(zone)))throw new Error("Map model measures in value zones and unaggregated related fields in grouping zones.");
  const groups=[...new Set(dimensions.map(item=>item.binding.field))];
  const measures=selected.map(({binding})=>{
    const measure=model.measures.find(m=>m.id===binding.measureId);
    if(!measure||measure.datasetId!==data.id)throw new Error("Select a calculated measure from the fact dataset.");
    return measure;
  });
  const filterOptions=[...plainModelFilters(filters,data,datasets),...plainModelFilters(config.filters,data,datasets),...contextFilters.flatMap(f=>plainModelFilters([f],data,datasets))];
  const rows=new Map<string,Result["rows"][number]>();
  for(const [i,measure] of measures.entries()){
    signal.throwIfAborted();
    const result=await queryModel(model,datasets,measure,dimension,groups,undefined,{filters:filterOptions,signal});
    for(const row of result.rows){
      const dims=row.slice(0,groups.length),key=JSON.stringify(dims);
      const next=rows.get(key)??[...dims,...measures.map(()=>null)];
      next[groups.length+i]=row[groups.length];rows.set(key,next);
    }
  }
  const fields=groups.concat(measures.map((m,i)=>"Calculated "+(i+1)+" · "+m.name));
  const input=fromResult(data,{columns:fields,rows:[...rows.values()]},[...groups.map(field=>dimension.columns.find(c=>c.name===field)?.type??"VARCHAR"),...measures.map(()=>"DOUBLE")]);
  const bindings:Visualization["bindings"]={};
  for(const [i,{zone,binding}] of selected.entries()){
    const mapped:Binding={field:fields[groups.length+i],alias:binding.alias??measures[i].name,agg:"none"};
    bindings[zone]=[...(bindings[zone]??[]),mapped];
  }
  for(const {zone,binding} of dimensions)bindings[zone]=[...(bindings[zone]??[]),{field:binding.field,agg:"none",alias:binding.alias}];
  const activeIds=new Set(model.relationships.filter(r=>r.active).flatMap(r=>[r.fromDatasetId,r.toDatasetId]));
  return {input, config:{...config,bindings,filters:[]}, notes:["Validated fact-to-dimension grouping. The model planner returns up to 500 groups per measure."],
    deps:datasets.filter(d=>[data.id,dimension.id].includes(d.id)||activeIds.has(d.id))};
}

export async function loadVizFields(data:Dataset,datasets:Dataset[],project:Project,source:Visualization["source"],signal:AbortSignal):Promise<VizField[]>{
  if(source.queryId||source.analysisId)return (await preparedVizSource(data,datasets,source,signal)).input.schema.columns;
  return [
    ...data.columns,
    ...datasets.filter(d=>d.id!==data.id&&project.model?.relationships.some(r=>r.active&&(r.toDatasetId===d.id||r.fromDatasetId===d.id))).flatMap(d=>d.columns.map(c=>({...c,datasetId:d.id,table:d.name}))),
    ...project.model?.measures.filter(m=>m.datasetId===data.id).map(m=>({name:m.name,type:"DOUBLE",datasetId:m.datasetId,measureId:m.id,table:"Calculated measure"}))??[],
  ];
}

export async function runViz(config:Visualization,datasets:Dataset[],project:Project,filters:VizFilter[],signal:AbortSignal,records=false,contextFilters:VizFilter[]=[]):Promise<VizResult&{dependencies:NonNullable<Visualization["dependencies"]>}>{
  const scoped=datasets.filter(d=>(d.projectId??"local-workspace")===project.id);
  const data=vizDataset(scoped,config);
  if(config.dependencies?.some(dep=>!scoped.some(d=>d.id===dep.id&&versionOf(d)===dep.version)))throw new Error("A related or saved query input changed. Confirm refresh before recalculating.");
  const modeled=modelBindings(config).some(item=>item.binding.measureId);
  const source=modeled?
    await fromModel(data,scoped,project,config,filters,signal,contextFilters):
    {...await preparedVizSource(data,scoped,config.source,signal),config};
  if(records&&modeled)throw new Error("Inspect the underlying fact dataset in Data Preview for modeled results.");
  const result=await runVisualization(source.input,source.config,modeled?[]:filters,signal,records,modeled?[]:contextFilters);
  return {...result,notes:[...source.notes,...result.notes],dependencies:source.deps.map(d=>({id:d.id,version:versionOf(d)}))};
}

export function chooseAggregation(type:string,prepared:boolean,distribution:boolean){
  return prepared||distribution?"none":numeric(type)?"avg":"count";
}
