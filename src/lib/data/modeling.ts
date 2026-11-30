import type { Dataset } from "./catalog";
import type { DataModel, ModelRelationship, ModelMeasure } from "./types";
import { database, ensureTable, identifier as id, literal, table, inspectWithMeta } from "./engine";
import { filterPredicate, query, type Filter } from "./analytics";
import { compileSelect } from "./select";

export const emptyModel:DataModel={positions:{},roles:{},relationships:[],measures:[]};
export function suggestRelationships(tables:Dataset[]){
  const result:{left:Dataset;right:Dataset;key:string}[]=[];
  for(const [i,left] of tables.entries())for(const right of tables.slice(i+1)){
    for(const c of left.columns)if(/id$|key$|code$/i.test(c.name)&&right.columns.some(r=>r.name===c.name&&r.type===c.type))result.push({left,right,key:c.name});
  }
  return result;
}
function keyCondition(left:Dataset,right:Dataset,a:string[],b:string[],la:string,ra:string){
  if(!a.length||a.length!==b.length||new Set(a).size!==a.length||new Set(b).size!==b.length)throw new Error("Choose matching composite keys in order.");
  return a.map((name,i)=>{
    const l=left.columns.find(c=>c.name===name),r=right.columns.find(c=>c.name===b[i]);
    if(!l||!r||l.type!==r.type)throw new Error("Key names or data types are incompatible.");
    return la+"."+id(name)+" = "+ra+"."+id(b[i]);
  }).join(" AND ");
}
export async function inspectRelationship(left:Dataset,right:Dataset,a:string[],b:string[]){
  if(left.id===right.id)throw new Error("Choose two different tables.");
  const on=keyCondition(left,right,a,b,"l","r");
  await Promise.all([ensureTable(left),ensureTable(right)]);
  const conn=await (await database()).connect();
  try{
    async function side(d:Dataset,other:Dataset,keys:string[],alias:string,otherAlias:string){
      const grouped=await conn.query(`SELECT coalesce(sum(n-1),0) FROM (SELECT count(*) n FROM ${table(d.id)} WHERE ${keys.map(c=>id(c)+" IS NOT NULL").join(" AND ")} GROUP BY ${keys.map(id).join(", ")})`);
      const present=keys.map(c=>alias+"."+id(c)+" IS NOT NULL").join(" AND ");
      const res=await conn.query(`SELECT count(*) FILTER (WHERE NOT (${present})), count(*) FILTER (WHERE ${present} AND NOT EXISTS (SELECT 1 FROM ${table(other.id)} ${otherAlias} WHERE ${on})) FROM ${table(d.id)} ${alias}`);
      return {duplicates:Number(grouped.getChildAt(0)!.get(0)),nulls:Number(res.getChildAt(0)!.get(0)),orphans:Number(res.getChildAt(1)!.get(0))};
    }
    const l=await side(left,right,a,"l","r"),r=await side(right,left,b,"r","l");
    const cardinality:ModelRelationship["cardinality"]=l.duplicates?(r.duplicates?"N:N":"N:1"):(r.duplicates?"1:N":"1:1");
    return {left:l,right:r,cardinality};
  }finally{await conn.close();}
}
export function validateModel(model:DataModel,datasets:Dataset[]){
  const issues:string[]=[],parent=new Map<string,string>();
  function root(k:string):string{const p=parent.get(k);return p?root(p):k;}
  for(const r of model.relationships.filter(r=>r.active)){
    const l=datasets.find(d=>d.id===r.fromDatasetId),t=datasets.find(d=>d.id===r.toDatasetId);
    if(!l||!t){issues.push("Missing related table.");continue;}
    try{keyCondition(l,t,r.fromColumns,r.toColumns,"l","r");}catch(e){issues.push(String(e));}
    if(r.cardinality==="N:N")issues.push("Many-to-many can double count: "+l.name+" / "+t.name);
    const a=root(l.id),b=root(t.id);
    if(a===b)issues.push("Cycle or ambiguous active paths: "+l.name+" / "+t.name);
    else parent.set(a,b);
  }
  return issues;
}
export async function queryModel(model:DataModel,datasets:Dataset[],measure:ModelMeasure,dimension:Dataset,group:string|string[],filter?:{datasetId:string;field:string;value:string},options?:{filters:{datasetId:string;filter:Filter}[];signal?:AbortSignal}){
  const groups=typeof group==="string"?[group]:group;
  const issues=validateModel(model,datasets);if(issues.length)throw new Error(issues.join(" "));
  const fact=datasets.find(d=>d.id===measure.datasetId);
  if(!fact||!datasets.some(d=>d.id===dimension.id)||!groups.length||groups.length>4||new Set(groups).size!==groups.length||groups.some(g=>!dimension.columns.some(c=>c.name===g)))throw new Error("Choose an available measure and group field.");
  if(datasets.some(d=>(d.projectId??"local-workspace")!==(fact.projectId??"local-workspace")))throw new Error("Model tables must be in the same project.");
  const queue=[{data:fact,path:[] as ModelRelationship[]}],seen=new Set([fact.id]);
  let path:ModelRelationship[]|undefined;
  while(queue.length){
    const item=queue.shift()!;
    if(item.data.id===dimension.id){path=item.path;break;}
    for(const r of model.relationships.filter(r=>r.active)){
      const forward=r.fromDatasetId===item.data.id,backward=r.toDatasetId===item.data.id;
      if(!forward&&!backward)continue;
      // Single-direction filtering flows from the one side into the fact.
      if(forward ? !["N:1","1:1"].includes(r.cardinality) : !["1:N","1:1"].includes(r.cardinality))continue;
      const next=datasets.find(d=>d.id===(forward?r.toDatasetId:r.fromDatasetId));
      if(next&&!seen.has(next.id)){seen.add(next.id);queue.push({data:next,path:[...item.path,r]});}
    }
  }
  if(!path)throw new Error("No active many-to-one path from measure to dimension.");
  await ensureTable(fact);
  let current=fact,from=table(fact.id)+" t0";
  for(const [i,r] of path.entries()){
    const f=r.fromDatasetId===current.id,next=datasets.find(d=>d.id===(f?r.toDatasetId:r.fromDatasetId))!;
    const a=f?r.fromColumns:r.toColumns,b=f?r.toColumns:r.fromColumns;
    const live=await inspectRelationship(current,next,a,b);
    if(live.right.duplicates)throw new Error("The lookup key now contains duplicates. Validate the relationship.");
    from+=" LEFT JOIN "+table(next.id)+" t"+(i+1)+" ON "+keyCondition(current,next,a,b,"t"+i,"t"+(i+1));current=next;
  }
  const filterGroups=new Map<string,Filter[]>();
  const filterTerms:string[]=[];
  const allFilters=[...(options?.filters??[]),...(filter?[{datasetId:filter.datasetId,filter:{field:filter.field,value:filter.value,mode:"equals" as const}}]:[])];
  for(const item of allFilters)filterGroups.set(item.datasetId,[...(filterGroups.get(item.datasetId)??[]),item.filter]);
  for(const [datasetId,filters] of filterGroups){
    const selected=datasets.find(d=>d.id===datasetId);
    if(!selected||filters.some(f=>!selected.columns.some(c=>c.name===f.field)))throw new Error("Choose an available filter column.");
    const paths=[{d:fact,joins:"",conditions:[] as string[],depth:0}],visited=new Set([fact.id]);
    let found=false;
    while(paths.length){
      const item=paths.shift()!;
      const alias=item.depth?"f"+item.depth:"t0";
      if(item.d.id===selected.id){
        const predicates=filters.map(f=>filterPredicate(alias+"."+id(f.field),f));
        filterTerms.push(item.depth?"EXISTS (SELECT 1 FROM "+item.joins+" WHERE "+[...item.conditions,...predicates].join(" AND ")+")":predicates.join(" AND "));
        found=true;break;
      }
      for(const r of model.relationships.filter(r=>r.active)){
        const f=r.fromDatasetId===item.d.id,back=r.toDatasetId===item.d.id;
        if(!f&&!back)continue;
        if(r.direction==="single" && !(f?["N:1","1:1"]:["1:N"]).includes(r.cardinality))continue;
        const next=datasets.find(d=>d.id===(f?r.toDatasetId:r.fromDatasetId));
        if(!next||visited.has(next.id))continue;
        await ensureTable(next);visited.add(next.id);
        const nextAlias="f"+(item.depth+1);
        const condition=keyCondition(item.d,next,f?r.fromColumns:r.toColumns,f?r.toColumns:r.fromColumns,alias,nextAlias);
        paths.push({d:next,depth:item.depth+1,joins:item.joins+(item.depth?" CROSS JOIN ":"")+table(next.id)+" "+nextAlias,conditions:[...item.conditions,condition]});
      }
    }
    if(!found)throw new Error("No active filter path in the configured direction.");
  }
  const aliases=groups.map((_,i)=>{let name="__model_group_"+i;while(fact.columns.some(c=>c.name.toLowerCase()===name))name+="_";return id(name);});
  const expr=compileSelect(fact,measure.expression,table(fact.id),true);
  const selections=groups.map((g,i)=>"t"+path.length+"."+id(g)+" AS "+aliases[i]);
  const filterSQL=filterTerms.length?" WHERE "+filterTerms.join(" AND "):"";
  const result=await query(fact,"SELECT "+aliases.join(",")+", ("+expr+") FROM (SELECT t0.*, "+selections.join(",")+" FROM "+from+filterSQL+") model_rows GROUP BY "+aliases.join(",")+" ORDER BY "+aliases.join(",")+" LIMIT 500",options?.signal);
  return {...result,columns:[...groups,measure.name]};
}

export async function dateTable(start:string,end:string){
  const span=(Date.parse(end)-Date.parse(start))/86400000;
  if(!Number.isFinite(span)||span<0||span>36600)throw new Error("Choose a valid range of up to 100 years.");
  const db=await database(),conn=await db.connect(),path=crypto.randomUUID()+".parquet";
  try{
    await conn.query(`COPY (SELECT d::DATE AS date, year(d) AS year, quarter(d) AS quarter, month(d) AS month, day(d) AS day FROM generate_series(${literal(start)}::DATE,${literal(end)}::DATE, INTERVAL 1 DAY) dates(d)) TO ${literal(path)} (FORMAT PARQUET)`);
    const file=new File([new Uint8Array(await db.copyFileToBuffer(path))],"Calendar.parquet");
    const {dataset}=await inspectWithMeta(file);return {dataset,file};
  }finally{try{await db.dropFile(path).catch(()=>{});}finally{await conn.close();}}
}
