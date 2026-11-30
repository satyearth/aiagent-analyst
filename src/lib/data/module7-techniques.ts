import { z } from "zod";
import { field, numeric, query, temporal, where, type Filter, type Result } from "./analytics";
import type { Dataset } from "./catalog";
import { identifier, literal, table } from "./engine";
import type { ClusterResult } from "./module7-techniques-clustering";

export const techniques = {
  Pareto:"Rank nonnegative group totals and calculate cumulative percentage across all eligible groups.",
  ABC:"Classify groups in descending order. A covers the first 80% of value, then B through 95%, then C. The threshold-crossing group stays in its class.",
  RFM:"Summarize transaction dates, distinct orders and monetary value by customer.",
  Cohort:"Assign customers to their first observed activity month and show active counts by months since that first activity.",
  Retention:"Measure the percentage of each monthly cohort active again in later months.",
  Funnel:"Count entities that complete the explicitly ordered steps at strictly later timestamps. Events at the same timestamp do not establish order.",
  "Market basket":"Inspect item frequency per basket and co-occurring items. A basket is identified by the mapped transaction ID.",
  "Association rules":"Calculate directional item rules from shared baskets, with support, confidence and lift.",
  "Customer segmentation":"Group customer-level totals using explicit low and high thresholds for the selected measure.",
  "K-means":"Cluster complete numeric rows using seeded k-means++ and report within-cluster inertia and silhouette.",
  Anomaly:"Identify values outside IQR fences or beyond the selected absolute Z-score. Candidates are preserved in the source.",
  Contribution:"Calculate each group’s share of the filtered total. Signed totals may yield negative shares.",
  Ranking:"Rank grouped totals. Tied groups share a rank.",
  Variance:"Compare matched actual and target values at group grain. Relative differences use the absolute target.",
  "Multi-dimensional pivot":"Sum the mapped measure in a cross-tab with up to three row dimensions and one column dimension.",
};
export type Technique=keyof typeof techniques;
const techniqueSchema = z.object({
  technique: z.enum(Object.keys(techniques) as Technique[]),
  group: z.string(),
  second: z.string(),
  value: z.string(),
  date: z.string(),
  order: z.string(),
  item: z.string(),
  target: z.string(),
  features: z.array(z.string()),
  stages: z.array(z.string()),
  limit: z.number(),
  thresholds: z.tuple([z.number(), z.number()]),
  threshold: z.number(),
  seed: z.number(),
  clusters: z.number(),
  standardize: z.boolean(),
  anomaly: z.enum(["iqr", "zscore"]),
  minSupport: z.number(),
  minConfidence: z.number(),
  minLift: z.number(),
  asOf: z.string(),
});
export type TechniqueConfig = z.infer<typeof techniqueSchema>;

const savedTechniqueSchema = z.object({
  name: z.string().trim().min(1).max(80),
  config: techniqueSchema,
  filters: z.array(z.object({
    field: z.string(),
    mode: z.enum(["equals", "from", "until", "contains", "at least", "at most", "missing"]),
    value: z.string(),
  })),
});
export type SavedTechnique = z.infer<typeof savedTechniqueSchema>;

export function techniqueConfigurations(data: Dataset): SavedTechnique[] {
  if (!Array.isArray(data.techniqueAnalyses)) return [];
  return data.techniqueAnalyses.slice(-30).flatMap(item => {
    const parsed = savedTechniqueSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}
export type TechniqueResult = { result:Result; note:string; chart:"bar"|"line"|"scatter"; chartRows?:Result };
type FieldType="any"|"numeric"|"date";
export type FieldControl={key:"group"|"second"|"value"|"date"|"order"|"item"|"target"; label:string; type:FieldType; optional?:boolean};
const key=(key:FieldControl["key"],label:string,type:FieldType="any",optional=false):FieldControl=>({key,label,type,optional});
const group=key("group","Group"), value=key("value","Measure","numeric");
const entity=key("group","Customer or entity ID"), date=key("date","Activity date","date");
const basket=[key("order","Transaction ID"),key("item","Item")];
export const techniqueFields:Record<Technique,FieldControl[]> = {
  Pareto:[group,value],ABC:[group,value],RFM:[entity,date,basket[0],value],Cohort:[entity,date],Retention:[entity,date],
  Funnel:[entity,key("item","Event stage"),key("date","Event timestamp","date")],
  "Market basket":basket,"Association rules":basket,
  "Customer segmentation":[entity,value],"K-means":[],
  Anomaly:[value,key("group","Record identifier","any",true)],Contribution:[group,value],Ranking:[group,value],
  Variance:[group,key("value","Actual","numeric"),key("target","Target","numeric")],
  "Multi-dimensional pivot":[group,key("second","Additional row dimension","any",true),
    key("target","Third row dimension","any",true),key("item","Column dimension"),value],
};
export function fieldsByType(data:Dataset,type:FieldType) {
  return data.columns.filter(c=>type==="date"?temporal(c.type):type==="numeric"?numeric(c.type):
    !/^(STRUCT|MAP|LIST|UNION)|\[\]/.test(c.type));
}
export function defaultTechnique(technique:Technique):TechniqueConfig {
  return {technique,group:"",second:"",value:"",date:"",order:"",item:"",target:"",features:[],stages:[],
    thresholds:[10,100],threshold:1.5,seed:42,clusters:3,standardize:true,anomaly:"iqr",
    minSupport:.01,minConfidence:.2,minLift:1,limit:30,asOf:""};
}
function asLabel(ref:string) {return `nullif(trim(CAST(${ref} AS VARCHAR)),'')`;}
function asFinite(ref:string) {return `CASE WHEN isfinite(${ref}::DOUBLE) THEN ${ref}::DOUBLE END`;}
const bar = (result:Result,note:string,chartRows?:Result):TechniqueResult=>({result,note,chart:"bar",chartRows});
const project=(result:Result,first:number,second:number):Result=>({
  columns:[result.columns[first],result.columns[second]],rows:result.rows.map(row=>[row[first],row[second]]),
});

export async function runTechnique(data:Dataset,filters:Filter[],config:TechniqueConfig,signal?:AbortSignal):Promise<TechniqueResult>{
  const {technique,limit}=config;
  if(!Object.hasOwn(techniqueFields,technique))throw new Error("Choose an analytical technique.");
  if(!Number.isInteger(limit)||limit<1||limit>200)throw new Error("Choose a result limit between 1 and 200.");
  const select=techniqueFields[technique].flatMap(control=>{
    const name=config[control.key];
    if(!name&&control.optional)return [];
    if(!fieldsByType(data,control.type).some(c=>c.name===name))throw new Error("Choose a valid field for "+control.label+".");
    const col=field(data,name);
    const expression=control.type==="numeric"?asFinite(col):control.type==="any"?asLabel(col):col;
    return [`${expression} AS ${identifier(control.key)}`];
  });
  const source=`FROM ${table(data.id)}${where(data,filters)}`;
  const base=`WITH base AS (SELECT ${select.join(", ")} ${source})`;
  async function execute(sql:string){
    signal?.throwIfAborted();
    const result=await query(data,sql,signal);
    signal?.throwIfAborted();
    return result;
  }
  if(technique==="K-means"){
    const {features,clusters,seed,standardize}=config;
    if(features.length<2||features.length>8||new Set(features).size!==features.length)throw new Error("Select 2–8 distinct numeric features.");
    const expressions=features.map((name,i)=>{
      if(!fieldsByType(data,"numeric").some(c=>c.name===name))throw new Error("K-means features must be numeric.");
      return `${asFinite(field(data,name))} AS f${i}`;
    });
    const complete=features.map((_,i)=>`f${i} IS NOT NULL`).join(" AND ");
    const withPoints=`WITH points AS (SELECT ${expressions.join(", ")} ${source})`;
    const counts=await execute(`${withPoints} SELECT count(*),count(*) FILTER (WHERE ${complete}) FROM points`);
    const sample=await execute(`${withPoints} SELECT * FROM (SELECT * FROM points WHERE ${complete})
      valid USING SAMPLE reservoir(2000 ROWS) REPEATABLE (42)`);
    const valid=Number(counts.rows[0]?.[1]);
    const rows=sample.rows.map(row=>row.map(Number)).sort((a,b)=>{
      const i=a.findIndex((n,i)=>n!==b[i]);return i<0?0:a[i]-b[i];
    });
    const fit=await runKMeans(rows,clusters,seed,standardize,signal);
    const result={columns:["Cluster","Rows","Inertia",...features.map(f=>f+" centroid")],rows:fit.groups.map((g,i)=>
      [i+1,g.size,g.inertia,...g.centroid].map(String))};
    return bar(result,`${rows.length.toLocaleString()} of ${valid.toLocaleString()} complete rows. ${valid>rows.length?"Reproducible reservoir sample. ":""}${Number(counts.rows[0]?.[0])-valid} incomplete rows excluded. Inertia ${fit.inertia.toPrecision(5)} · Silhouette ${fit.silhouette?.toFixed(3)??"undefined"}${rows.length>150?" (estimated from 150 observations)":""} · ${fit.iterations} iterations${fit.converged?"":" (iteration cap reached)"}. ${standardize?"Distances use standardized features; centroids are in source units.":"Distances use source units."}`);
  }
  if(technique==="Cohort"||technique==="Retention"){
    const result=await execute(`${base}, activity AS (
      SELECT DISTINCT "group" AS customer,date_trunc('month',"date")::DATE AS month
      FROM base WHERE "group" IS NOT NULL AND "date" IS NOT NULL
    ), first_seen AS (SELECT customer,min(month) AS cohort FROM activity GROUP BY customer),
    sizes AS (SELECT cohort,count(*) AS size FROM first_seen GROUP BY cohort ORDER BY cohort DESC LIMIT 36),
    active AS (SELECT f.cohort,date_diff('month',f.cohort,a.month) AS age,count(*) AS people
      FROM activity a JOIN first_seen f USING(customer) JOIN sizes s ON f.cohort=s.cohort GROUP BY 1,2),
    end_month AS (SELECT max(month) AS last_month FROM activity),
    grid AS (SELECT s.*,p.age FROM sizes s CROSS JOIN end_month e
      CROSS JOIN LATERAL range(0,least(36,date_diff('month',s.cohort,e.last_month)+1)) p(age))
    SELECT g.cohort AS "Cohort month",g.age AS "Months since first activity",g.size AS "Cohort size",
      coalesce(a.people,0) AS "Active",100.0*coalesce(a.people,0)/g.size AS "Retention %"
    FROM grid g LEFT JOIN active a ON a.cohort=g.cohort AND a.age=g.age
    ORDER BY g.cohort DESC,g.age LIMIT ${limit}`);
    const chartRows={columns:["Cohort and month",technique==="Cohort"?"Active":"Retention %"],
      rows:result.rows.map(row=>[row[0]+" +"+row[1],row[technique==="Cohort"?3:4]])};
    return bar(result,"Cohorts begin at the first activity visible under these filters. Missing observed months count as zero, later unobserved months are omitted, and the latest month may be incomplete.",chartRows);
  }
  if(technique==="Funnel"){
    const stages=config.stages.map(s=>s.trim()).filter(Boolean);
    if(stages.length<2||stages.length>8||new Set(stages).size!==stages.length)throw new Error("Enter 2–8 different event names in the intended order.");
    const steps=stages.map((stage,i)=>{
      const predicate=`e."item"=${literal(stage)} AND e."date" IS NOT NULL AND e."group" IS NOT NULL`;
      return `f${i} AS (SELECT e."group" AS entity,min(e."date") AS t FROM base e
        ${i?`JOIN f${i-1} p ON p.entity=e."group" AND e."date">p.t`:""}
        WHERE ${predicate} GROUP BY e."group")`;
    });
    const values=stages.map((stage,i)=>`SELECT ${i} AS stage_index,${literal(stage)} AS stage,count(*) AS entities FROM f${i}`);
    const result=await execute(`${base},${steps.join(",")}, numbers AS (${values.join(" UNION ALL ")})
      SELECT stage AS "Stage",entities AS "Entities",100.0*entities/nullif(first_value(entities) OVER (ORDER BY stage_index),0) AS "From first %",
      100.0*entities/nullif(lag(entities) OVER (ORDER BY stage_index),0) AS "From previous %"
      FROM numbers ORDER BY stage_index`);
    return bar(result,"Each entity counts once per stage. Repeated events use the earliest event strictly after the preceding stage.");
  }
  if(technique==="Market basket"||technique==="Association rules"){
    if(config.order===config.item)throw new Error("Map different transaction and item fields.");
    if([config.minSupport,config.minConfidence].some(v=>!Number.isFinite(v)||v<0||v>1)||!Number.isFinite(config.minLift)||config.minLift<0) {
      throw new Error("Support and confidence must be between 0 and 1 and lift must be nonnegative.");
    }
    const baskets=`${base}, items AS (SELECT DISTINCT "order" AS basket,"item" AS item FROM base
      WHERE "order" IS NOT NULL AND "item" IS NOT NULL), sizes AS (SELECT basket,count(*) AS n FROM items GROUP BY basket)`;
    const sizes=await execute(`${baskets} SELECT count(*),max(n),sum(n*(n-1)/2) FROM sizes`);
    const [count,max,pairs]=(sizes.rows[0]??[]).map(Number);
    if(count<1)throw new Error("No baskets have both a transaction ID and an item.");
    if(max>50||pairs>1000000)throw new Error("Pair generation exceeded its limit of 50 unique items per basket or one million within-basket pairs. Narrow the filters.");
    if(technique==="Market basket"){
      const result=await execute(`${baskets}, item_frequency AS (SELECT item,count(*) AS occurrences FROM items GROUP BY item),
        pairs AS (SELECT a.item AS left_item,b.item AS right_item,count(*) AS baskets
          FROM items a JOIN items b ON a.basket=b.basket AND a.item<b.item GROUP BY 1,2)
        SELECT left_item || ' + ' || right_item AS "Item pair", baskets AS "Shared baskets",100.0*baskets/${count} AS "Support %"
        FROM pairs ORDER BY baskets DESC,left_item,right_item LIMIT ${limit}`);
      if(result.rows.length) return bar(result,`${count} baskets. Repeated items within a basket count once and blank identifiers are excluded.`);
      const frequencies=await execute(`${baskets} SELECT item AS "Item",count(*) AS "Baskets",100.0*count(*)/${count} AS "Support %"
        FROM items GROUP BY 1 ORDER BY 2 DESC,1 LIMIT ${limit}`);
      return bar(frequencies,`${count} eligible baskets. There are no co-occurring pairs, so item frequencies are shown.`);
    }
    const result=await execute(`${baskets}, frequencies AS (SELECT item,count(*) AS n FROM items GROUP BY item),
      pairs AS (SELECT a.item AS antecedent,b.item AS consequent,count(*) AS n
        FROM items a JOIN items b ON a.basket=b.basket AND a.item<>b.item GROUP BY 1,2),
      metrics AS (SELECT p.*,p.n/${count} AS support,p.n/a.n AS confidence,(p.n/a.n)/(b.n/${count}) AS lift
        FROM pairs p JOIN frequencies a ON p.antecedent=a.item JOIN frequencies b ON p.consequent=b.item)
      SELECT antecedent AS "If basket contains",consequent AS "Then basket contains",n AS "Shared baskets",100*support AS "Support %",
        100*confidence AS "Confidence %",lift AS "Lift" FROM metrics
      WHERE support>=${config.minSupport} AND confidence>=${config.minConfidence} AND lift>=${config.minLift}
      ORDER BY lift DESC,support DESC,antecedent,consequent LIMIT ${limit}`);
    return bar(result,`${count} baskets. Support is the share containing both items. Confidence is the consequent rate among antecedent baskets. Lift compares that rate with the overall consequent rate.`,{
      columns:["Rule","Lift"],rows:result.rows.map(row=>[row[0]+" → "+row[1],row[5]]),
    });
  }
  if(technique==="RFM"){
    if(config.group===config.order)throw new Error("Map distinct customer and transaction IDs.");
    if(config.asOf&&(!/^\d{4}-\d{2}-\d{2}$/.test(config.asOf)||!Number.isFinite(Date.parse(config.asOf))||
      new Date(config.asOf).toISOString().slice(0,10)!==config.asOf))throw new Error("Enter a valid reference date.");
    const orders=`${base}, input AS (SELECT * FROM base WHERE "group" IS NOT NULL AND "order" IS NOT NULL AND "date" IS NOT NULL
      ${config.asOf?'AND CAST("date" AS DATE) <= DATE '+literal(config.asOf):""})`;
    const conflicts=await execute(`${orders} SELECT 1 FROM input GROUP BY "order"
      HAVING count(DISTINCT "group")>1 OR count(DISTINCT CAST("date" AS DATE))>1 LIMIT 1`);
    if(conflicts.rows.length)throw new Error("A transaction must belong to one customer and one calendar date.");
    const reference=config.asOf?`DATE ${literal(config.asOf)}`:`(SELECT max("date")::DATE FROM input)`;
    const result=await execute(`${orders} SELECT "group" AS "Customer",date_diff('day',max("date")::DATE,${reference}) AS "Recency days",
       count(DISTINCT "order") AS "Frequency",sum("value") AS "Monetary value" FROM input
       GROUP BY 1 ORDER BY 4 DESC NULLS LAST,1 LIMIT ${limit}`);
    return bar(result,(config.asOf?`Reference date ${config.asOf}. `:"The most recent eligible transaction date is the reference. ")+"Revenue must be additive at the source row grain.",project(result,0,3));
  }
  if(technique==="Anomaly"){
    if(!Number.isFinite(config.threshold)||config.threshold<=0||config.threshold>100)throw new Error("Enter a threshold above 0 and at most 100.");
    const isZ=config.anomaly==="zscore";
    const bounds=isZ?`avg("value") AS center,stddev_samp("value") AS spread`:
      `quantile_cont("value",.25) AS q1,quantile_cont("value",.75) AS q3`;
    const score=isZ?`abs(("value"-center)/nullif(spread,0))`:
      `CASE WHEN "value"<q1 THEN (q1-"value") WHEN "value">q3 THEN ("value"-q3) ELSE 0 END`;
    const result=await execute(`${base}, stats AS (SELECT ${bounds},count("value") AS n FROM base),
      flagged AS (SELECT ${config.group?'"group"':'row_number() OVER ()::VARCHAR'} AS record,
      "value" AS observation,${score} AS score
      FROM base CROSS JOIN stats WHERE n>=${isZ?2:4} AND "value" IS NOT NULL
      AND (${isZ?`${score}>${config.threshold}`:`${score}>${config.threshold}*(q3-q1)`}))
      SELECT record AS "Record",observation AS "Observed",score AS "${isZ?"Absolute Z-score":"Distance from quartile"}"
      FROM flagged ORDER BY score DESC,record,observation LIMIT ${limit}`);
    return bar(result,isZ?"Z-scores use the sample standard deviation and need at least two finite values. Constant columns have undefined Z-scores.":"IQR fences need at least four finite values. Any positive distance beyond the quartiles is flagged when IQR is zero.");
  }
  if(technique==="Multi-dimensional pivot"){
    const picked=[config.group,config.second,config.target,config.item].filter(Boolean);
    if(new Set(picked).size!==picked.length)throw new Error("Choose different row and column dimensions.");
    const distinct=await execute(`${base} SELECT DISTINCT "item" FROM base WHERE "item" IS NOT NULL ORDER BY 1 LIMIT 41`);
    if(distinct.rows.length>40)throw new Error("The pivot column has more than 40 values. Narrow the filters.");
    const dimensions=['"group" AS "Group"',...(config.second?['"second" AS "Second group"']:[]),
      ...(config.target?['"target" AS "Third group"']:[])];
    const output=distinct.rows.map(([value])=>value!).map((value,i)=>
      `sum("value") FILTER (WHERE "item"=${literal(value)}) AS ${identifier("Column "+(i+1)+" · "+value)}`);
    const m=dimensions.length;
    const result=await execute(`${base} SELECT ${[...dimensions,...output].join(", ")}
       FROM base GROUP BY ${dimensions.map((_,i)=>i+1).join(",")} ORDER BY ${dimensions.map((_,i)=>i+1).join(",")} LIMIT ${limit}`);
    return bar(result,"Cells show total finite values. Blank cells indicate no observed numeric value for the combination.",{
      columns:["Group",result.columns[m]??"Value"],rows:output.length?result.rows.map(row=>[row.slice(0,m).join(" / "),row[m]]):[],
    });
  }
  const groupSums=`${base}, grouped AS (SELECT "group" AS dimension,sum("value") AS amount
    FROM base WHERE "group" IS NOT NULL AND "value" IS NOT NULL GROUP BY 1)`;
  if(technique==="Variance"){
    const result=await execute(`${base}, sums AS (
      SELECT "group" AS dimension,sum("value") AS actual,sum("target") AS target,count(*) AS matched
      FROM base WHERE "group" IS NOT NULL AND "value" IS NOT NULL AND "target" IS NOT NULL GROUP BY 1)
     SELECT dimension AS "Group",actual AS "Actual",target AS "Target",actual-target AS "Variance",
      100*(actual-target)/nullif(abs(target),0) AS "Variance %",matched AS "Matched rows"
      FROM sums ORDER BY abs(actual-target) DESC,dimension LIMIT ${limit}`);
    return bar(result,"Only paired rows in identical units and aggregation grain are eligible. A zero target has undefined relative variance.",project(result,0,3));
  }
  if(technique==="Customer segmentation"){
    const [low,high]=config.thresholds;
    if(!Number.isFinite(low)||!Number.isFinite(high)||high<=low)throw new Error("The high threshold must exceed the low threshold.");
    const result=await execute(`${groupSums}, classified AS (SELECT *,CASE WHEN amount<${low} THEN 'Low'
      WHEN amount<${high} THEN 'Medium' ELSE 'High' END AS segment FROM grouped)
      SELECT dimension AS "Customer",amount AS "Total",segment AS "Segment",count(*) OVER (PARTITION BY segment) AS "Customers in segment"
      FROM classified ORDER BY amount DESC,dimension LIMIT ${limit}`);
    return bar(result,`Customers with totals below ${low} are Low, at least ${low} and below ${high} are Medium, and at least ${high} are High. Null measures are excluded.`);
  }
  if(technique==="Pareto"||technique==="ABC"){
    const negative=await execute(`${groupSums} SELECT 1 FROM grouped WHERE amount<0 LIMIT 1`);
    if(negative.rows.length)throw new Error("Pareto and ABC require nonnegative group totals. Choose an additive nonnegative measure.");
  }
  const withRanks=`${groupSums}, shares AS (SELECT *,
    dense_rank() OVER (ORDER BY amount DESC) AS ranking,
    100*amount/nullif(sum(amount) OVER (),0) AS share,
    100*sum(amount) OVER (ORDER BY amount DESC,dimension ROWS UNBOUNDED PRECEDING)/nullif(sum(amount) OVER (),0) AS cumulative
    FROM grouped)`;
  const abc=technique==="ABC"?`,CASE WHEN cumulative-share<80 THEN 'A' WHEN cumulative-share<95 THEN 'B' WHEN cumulative IS NOT NULL THEN 'C' END AS "Class"`:"";
  const result=await execute(`${withRanks} SELECT dimension AS "Group",amount AS "Total",ranking AS "Rank",share AS "Contribution %",
    cumulative AS "Cumulative %"${abc} FROM shares ORDER BY amount DESC,dimension LIMIT ${limit}`);
  return bar(result,"Ranks and denominator use all qualifying groups, before the display limit. A zero total has undefined percentages.",
    technique==="Ranking"?undefined:project(result,0,technique==="Pareto"?4:3));
}

function runKMeans(rows:number[][],clusters:number,seed:number,scale:boolean,signal?:AbortSignal):Promise<ClusterResult>{
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL("./module7-techniques.worker.ts",import.meta.url));
    const close=()=>{worker.terminate();signal?.removeEventListener("abort",cancel);};
    const cancel=()=>{close();reject(new DOMException("Analysis cancelled","AbortError"));};
    signal?.addEventListener("abort",cancel,{once:true});
    worker.onmessage=(event:MessageEvent<{result?:ClusterResult;error?:string}>)=>{
      close();
      if(event.data.result)resolve(event.data.result);else reject(new Error(event.data.error??"Clustering failed."));
    };
    worker.onerror=()=>{close();reject(new Error("The local clustering worker stopped unexpectedly."));};
    worker.postMessage([rows,clusters,seed,scale]);
  });
}
