import { compileMeasureExpr, field, finite, numeric, query, temporal, type Result } from "./analytics";
import type { Dataset } from "./catalog";
import { identifier, literal, table } from "./engine";
import { charts, valueZones, versionOf,zoneLimit, type Binding, type Visualization, type VizFilter, type Zone } from "./visualization-config";

export interface VizColumn { zone:Zone; name:string; type:string; binding:Binding }
export interface VizResult { result:Result; columns:VizColumn[]; truncated:boolean; sampled:boolean; notes:string[]; elapsed:number }
export interface VizSource { schema:Dataset; data:Dataset; relation?:string; prepared?:boolean }

function date(text:string){
  const stamp=Date.parse(text+"T00:00:00Z");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(text)||!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==text)throw new Error("Use a valid date in YYYY-MM-DD format.");
  return "DATE "+literal(text);
}
function number(text:string){
  const value=Number(text);
  if(!text.trim()||!Number.isFinite(value))throw new Error("Enter finite numeric bounds.");
  return value;
}
export function compileVizFilters(data:Dataset,filters:VizFilter[]){
  const groups=new Map<number,string[]>();
  for(const filter of filters.filter(f=>f.enabled)){
    if(filter.datasetId&&filter.datasetId!==data.id)throw new Error("Use a modeled source for filters on another table.");
    const col=field(data,filter.field),value=literal(filter.value),type=data.columns.find(c=>c.name===filter.field)!.type;
    let term:string;
    switch(filter.op){
      case "missing":term=col+" IS NULL";break;
      case "present":term=col+" IS NOT NULL";break;
      case "equals":term=col+"::VARCHAR="+value;break;
      case "in":{
        const values=filter.value.split(/\r?\n/).filter(Boolean);
        if(!values.length)throw new Error("Enter at least one category on its own line.");
        term=col+"::VARCHAR IN ("+values.map(literal).join(",")+")";break;
      }
      case "contains":term="contains(lower("+col+"::VARCHAR),lower("+value+"))";break;
      case "recent":{
        const days=number(filter.value);
        if(!temporal(type)||!Number.isInteger(days)||days<1||days>3660)throw new Error("Relative dates require a date field and 1–3,660 whole days.");
        term=col+"::DATE BETWEEN current_date - "+(days-1)+" AND current_date";break;
      }
      default:{
        if(!temporal(type)&&!numeric(type))throw new Error("Choose a numeric or date field for a range.");
        const parse=temporal(type)?date:number;
        const operand=temporal(type)?col+"::DATE":finite(col);
        const start=parse(filter.value);
        if(filter.op==="between"){
          const end=parse(filter.until??"");
          if(start>end)throw new Error("The range start must be on or before its end.");
          term=operand+" BETWEEN "+start+" AND "+end;
        }else term=operand+(filter.op==="min"?">=":"<=")+start;
      }
    }
    groups.set(filter.group,[...(groups.get(filter.group)??[]),term]);
  }
  return [...groups.values()].map(terms=>"("+terms.join(" AND ")+")").join(" OR ");
}

function compileBindings(source:VizSource,config:Visualization){
  const specs=charts[config.kind],data=source.schema;
  for(const role of specs.required)if(!config.bindings[role]?.length)throw new Error("Map the required "+role+" field.");
  const result=specs.zones.filter(zone=>zone!=="detail"||["treemap","heatmap","table"].includes(config.kind)).flatMap(zone=>(config.bindings[zone]??[]).slice(0,zoneLimit(config.kind,zone)).map(binding=>{
    if(binding.datasetId&&binding.datasetId!==data.id||binding.measureId)throw new Error("Use a modeled source for related fields and measures.");
    const item=data.columns.find(c=>c.name===binding.field);
    if(!item)throw new Error("Field missing. Remap "+binding.field+".");
    if(source.prepared&&(binding.agg!=="none"||binding.expression))throw new Error("Computed sources use returned rows as-is. Apply aggregation in the source analysis or query.");
    const counted=binding.agg==="count"||binding.agg==="distinct";
    const numericSlot=valueZones.has(zone);
    if((numericSlot||binding.agg!=="none")&&!numeric(item.type)&&!counted&&!binding.expression)
      throw new Error(item.name+" needs a numeric value or a count aggregation.");
    if(binding.period&&(!temporal(item.type)||numericSlot||binding.agg!=="none"))throw new Error(item.name+" needs a date grouping field.");
    if(binding.bin&&(!numeric(item.type)||numericSlot||binding.agg!=="none"))throw new Error(item.name+" needs a numeric grouping field.");
    if(binding.expression&&(!numericSlot||source.prepared))throw new Error("Custom expressions belong in a dataset value mapping.");
    const sqlField=identifier(item.name);
    const integerType=/^(U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT))$/.test(item.type);
    let sql=numericSlot&&numeric(item.type)&&!counted&&!integerType?finite(sqlField):sqlField;
    if(binding.period){
      const fiscal=binding.period.startsWith("fiscal-"), shift=config.options.fiscalMonth-1;
      sql=fiscal?"(date_trunc("+literal(binding.period.slice(7))+","+sqlField+"-INTERVAL "+literal(shift+" months")+")+INTERVAL "+literal(shift+" months")+")::DATE":
        "date_trunc("+literal(binding.period)+","+sqlField+")::DATE";
    }
    if(binding.bin)sql="floor("+finite(sqlField)+"/"+binding.bin+")*"+binding.bin;
    return {zone,name:binding.alias?.trim()||item.name,type:counted||binding.expression||binding.agg!=="none"?"DOUBLE":item.type,binding,sql};
  }));
  if(!result.length||result.length>24)throw new Error("Map between one and 24 fields.");
  return result;
}
type Column=ReturnType<typeof compileBindings>[number];
const joined=(criteria:string[])=>criteria.filter(Boolean).map(term=>"("+term+")").join(" AND ");
function where(criteria:string[]){const predicates=joined(criteria);return predicates?" WHERE "+predicates:"";}

function metric(data:Dataset,entry:Column){
  const {sql,binding}=entry;
  if(binding.expression)return compileMeasureExpr(data,binding.expression);
  switch(binding.agg){
    case "none":return sql;
    case "count":return "count("+sql+")";
    case "distinct":return "count(DISTINCT "+sql+")";
    case "percentile":return "quantile_cont("+sql+","+((binding.percentile??50)/100)+")";
    case "stddev":return "stddev_samp("+sql+")";
    case "variance":return "var_samp("+sql+")";
    case "weighted":{
      if(!binding.weight||!data.columns.some(c=>c.name===binding.weight&&numeric(c.type)))throw new Error("Select a numeric weight.");
      const w=finite(field(data,binding.weight));
      const good="CASE WHEN "+sql+" IS NOT NULL AND "+w+">=0 THEN "+w+" END";
      return "sum("+sql+"*("+good+"))/nullif(sum("+good+"),0)";
    }
    default:return binding.agg+"("+sql+")";
  }
}

function deductions(config:Visualization,columns:VizColumn[], rows:Result["rows"], incomplete:boolean){
  const {calculation,window}=config.options;
  if(calculation==="none")return rows;
  const measure=columns.findIndex(c=>c.zone==="value");
  if(measure<0||incomplete||columns.filter(c=>c.zone==="value").length!==1||columns.some(c=>c.zone==="series"||c.zone==="facet"))
    throw new Error("This calculation needs one value, one series and a complete result. Raise the point limit or narrow the filters.");
  const values=rows.map(row=>row[measure]===null?null:Number(row[measure]));
  const total=values.reduce<number>((sum,x)=>sum+(x??0),0);
  const ranks=[...new Set(values.filter(x=>x!==null))].sort((a,b)=>b-a);
  let running=0;
  return rows.map((row,i)=>{
    const value=values[i];
    if(value===null)return row;
    running+=value;
    const bucket=values.slice(Math.max(0,i-window+1),i+1).filter(x=>x!==null);
    const output=calculation==="percent"?total?100*value/total:null:calculation==="running"?running:
      calculation==="rank"?ranks.indexOf(value)+1:bucket.reduce((sum,x)=>sum+x,0)/bucket.length;
    return row.map((cell,j)=>measure===j?(output===null?null:String(output)):cell);
  });
}

export function vizDataset(datasets:Dataset[],config:Visualization){
  const data=datasets.find(item=>item.id===config.source.datasetId);
  if(!data)throw new Error("This visualization references a dataset outside the current project.");
  if(versionOf(data)!==config.source.version)throw new Error("The source version changed. Review fields and confirm the current version.");
  return data;
}

export async function runVisualization(source:VizSource,config:Visualization,globalFilters:VizFilter[],signal:AbortSignal,records=false,contextFilters:VizFilter[]=[]):Promise<VizResult>{
  const start=performance.now(),data=source.schema,sourceSQL=source.relation??table(source.data.id);
  const mapped=compileBindings(source,config);
  const runtimePredicates=[compileVizFilters(data,globalFilters),compileVizFilters(data,config.filters),...contextFilters.filter(f=>f.enabled).map(f=>compileVizFilters(data,[f]))];
  const notes:string[]=[];
  if(charts[config.kind].zones.some(zone=>(config.bindings[zone]?.length??0)>zoneLimit(config.kind,zone)))notes.push("Some retained mappings exceed this chart’s field limits. They remain available when switching chart types.");
  const rowsLimit=records?100:config.options.limit;
  let points=rowsLimit,sql:string,columns:VizColumn[]=mapped,sampling=false,downsampled=false;
  const val=mapped.find(c=>c.zone==="value");
  const category=mapped.find(c=>c.zone==="category");
  const q=(statement:string)=>query(source.data,statement,signal);
  if(records){
    columns=mapped.map(c=>({...c,name:c.binding.field}));
    sql="SELECT "+mapped.map(c=>identifier(c.binding.field)).join(",")+" FROM "+sourceSQL+where(runtimePredicates)+" LIMIT "+(rowsLimit+1);
  }else if(config.kind==="histogram"&&val){
    const bins=config.style.bins??12, value=val.sql;
    const distribution="SELECT "+value+" AS value FROM "+sourceSQL+where([...runtimePredicates,value+" IS NOT NULL"]);
    columns=[{...val,zone:"category",name:"Bin start"},{...val,name:"Frequency"}];
    points=bins;
    sql="WITH input AS ("+distribution+"), bounds AS (SELECT min(value) lo,max(value) hi FROM input), binned AS (SELECT CASE WHEN lo=hi THEN lo ELSE lo + least("+(bins-1)+",floor((value-lo)/(hi-lo)*"+bins+"))*(hi-lo)/"+bins+" END bin FROM input CROSS JOIN bounds) SELECT bin,count(*) FROM binned GROUP BY bin ORDER BY bin";
    notes.push("Equal-width bins use all filtered finite values.");
  }else if(config.kind==="box"&&val){
    const groups=category?category.sql:"'All rows'", value=val.sql;
    const categoryColumn:VizColumn={...(category??val),zone:"category",name:category?.name??"Group"};
    columns=[categoryColumn,...["Lower whisker","Q1","Median","Q3","Upper whisker"].map(name=>({...val,name}))];
    const input="SELECT "+groups+" AS grp,"+value+" AS v FROM "+sourceSQL+where([...runtimePredicates,value+" IS NOT NULL"]);
    const quartiles="SELECT grp,quantile_cont(v,0.25) q1,median(v) med,quantile_cont(v,0.75) q3 FROM input GROUP BY grp";
    const fences=config.style.whiskers==="range";
    sql="WITH input AS ("+input+"), qs AS ("+quartiles+") SELECT qs.grp,min(v)"+(fences?"":" FILTER (WHERE v>=q1-1.5*(q3-q1))")+",q1,med,q3,max(v)"+(fences?"":" FILTER (WHERE v<=q3+1.5*(q3-q1))")+
      " FROM input JOIN qs ON input.grp IS NOT DISTINCT FROM qs.grp GROUP BY qs.grp,q1,med,q3 ORDER BY qs.grp LIMIT "+(points+1);
    notes.push(fences?"Whiskers show the full range.":"Whiskers end at observed values within 1.5 × IQR.");
  }else{
    const hasAggregates=mapped.some(c=>c.binding.agg!=="none"||c.binding.expression);
    if(hasAggregates&&mapped.some(c=>valueZones.has(c.zone)&&c.binding.agg==="none"&&!c.binding.expression))
      throw new Error("Aggregate all value fields together or choose Rows as-is for each.");
    if(config.options.missing==="drop")runtimePredicates.push(mapped.map(c=>c.sql+" IS NOT NULL").join(" AND "));
    const selections=mapped.map((c,i)=>{
      const value=metric(data,c);
      return (config.options.missing==="zero"&&valueZones.has(c.zone)?"coalesce("+value+",0)":value)+" AS v"+i;
    });
    const groupIndices=mapped.flatMap((c,i)=>c.binding.agg==="none"&&!c.binding.expression?[i+1]:[]);
    const sortIndex=mapped.findIndex(c=>c.zone==="value");
    const order=config.options.sort==="manual"&&config.options.order?.length&&category?
      " ORDER BY CASE v"+mapped.indexOf(category)+"::VARCHAR "+config.options.order.map((key,i)=>"WHEN "+literal(key)+" THEN "+i).join(" ")+" ELSE 1000 END, 1":config.options.sort==="query"?"":
      config.options.sort==="category"||config.options.sort==="manual"||sortIndex<0?" ORDER BY 1":
      " ORDER BY "+(sortIndex+1)+(config.options.sort==="descending"?" DESC":" ASC")+" NULLS LAST, 1";
    const grouped="SELECT "+selections.join(",")+" FROM "+sourceSQL+where(runtimePredicates)+(hasAggregates&&groupIndices.length?" GROUP BY "+groupIndices.join(","):"");
    sampling=!source.prepared&&!hasAggregates&&["scatter","bubble"].includes(config.kind)&&source.data.rowCount>points;
    if(sampling){
      sql=grouped+" ORDER BY hash("+mapped.map(c=>c.sql).join(",")+") LIMIT "+(points+1);
      notes.push("Point selection is deterministic by field-value hash when the limit is exceeded.");
    }else if(config.options.other&&mapped.length===2&&groupIndices.length===1&&groupIndices[0]===1&&["sum","count"].includes(mapped[1].binding.agg)&&!mapped[1].binding.expression){
      const rankOrder=config.options.sort==="descending"?"v1 DESC NULLS LAST, v0":config.options.sort==="ascending"?"v1 ASC NULLS LAST, v0":"v0";
      sql="WITH levels AS ("+grouped+"), ranked AS (SELECT v0,v1,row_number() OVER(ORDER BY "+rankOrder+") idx FROM levels), combined AS ("+
        "SELECT v0::VARCHAR AS v0,v1,idx FROM ranked WHERE idx<="+points+" UNION ALL SELECT 'Other categories',sum(v1),"+(points+1)+
        " FROM ranked WHERE idx>"+points+" HAVING count(*)>0) SELECT v0,v1 FROM combined ORDER BY idx";
      points++;
      notes.push("Remaining categories are combined into an additive total.");
    }else if(points>1&&["line","area"].includes(config.kind)&&config.options.sort==="category"&&mapped.length===2&&category&&temporal(category.type)&&!config.options.other){
      const cat="v"+mapped.indexOf(category);
      downsampled=true;
      sql="WITH data AS ("+grouped+"), numbered AS (SELECT *,row_number() OVER(ORDER BY "+cat+") ix,count(*) OVER() n FROM data) "+
        "SELECT v0,v1,n FROM numbered WHERE n<="+points+" OR ix=1 OR floor((ix-1)*"+(points-1)+"/nullif(n-1,0))>floor((ix-2)*"+(points-1)+"/nullif(n-1,0)) ORDER BY ix";
    }else {
      if(config.options.other)notes.push("Other-category totals require one grouping and one sum or count.");
      sql=grouped+order+" LIMIT "+(points+1);
    }
  }
  const result=await q(sql);
  const truncated=result.rows.length>points;
  const temporalSample=downsampled&&Number(result.rows[0]?.[columns.length]??0)>points;
  let rows=result.rows.slice(0,points).map(row=>downsampled?row.slice(0,columns.length):row);
  if(temporalSample)notes.push("The timeline was reduced to evenly spaced periods, including its endpoints. Each retained period uses all matching records.");
  if(!records&&config.options.sort==="manual"&&config.options.order?.length){
    const rank=new Map(config.options.order.map((key,i)=>[key,i]));
    rows=[...rows].sort((a,b)=>(rank.get(a[0]??"")??999)-(rank.get(b[0]??"")??999));
  }
  if(!records)rows=deductions(config,columns,rows,truncated||temporalSample);
  if(truncated)notes.push(sampling?"Sampled points. The result is not a full-dataset calculation.":"Point limit reached. Only the displayed groups or rows are shown.");
  return {result:{columns:columns.map(c=>c.name),rows},columns,truncated,sampled:temporalSample||sampling&&truncated,notes,elapsed:performance.now()-start};
}
