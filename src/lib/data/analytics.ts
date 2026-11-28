import type { Dataset } from "./catalog";
import { database, ensureTable, identifier, literal, table } from "./engine";

export interface Result { columns: string[]; rows: (string|null)[][] }
export interface Filter { field: string; value: string; mode: "equals"|"from"|"until" }
export const numeric = (type: string) => /^(U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|FLOAT|DOUBLE|DECIMAL|REAL)/.test(type);
export const temporal = (type: string) => /^(DATE|TIMESTAMP)/.test(type);
export const aggregates = ["sum","avg","count","median","min","max","stddev_samp"] as const;
export interface Mapping { dimension: string; measure: string; second: string; aggregation: string; kind: string; sort: string }
export function recommend(data: Dataset): Mapping {
  const num = data.columns.filter(c=>numeric(c.type));
  const date = data.columns.find(c=>temporal(c.type));
  const category = data.columns.find(c=>c.type==="VARCHAR");
  return {dimension:(date ?? category ?? data.columns[0]).name, measure:(num[0] ?? data.columns[0]).name,
    second:(num[1] ?? num[0] ?? data.columns[0]).name, aggregation:num.length?"sum":"count",
    kind:date?"line":category?"bar":"histogram",sort:date?"dimension":"descending"};
}
export function field(data: Dataset, name: string) {
  if (!data.columns.some(c=>c.name===name)) throw new Error("Choose a field in this dataset.");
  return identifier(name);
}
export function where(data: Dataset,filters: Filter[]) {
  const terms = filters.filter(f=>f.value!=="").map(f=>{
    const col=field(data,f.field);
    if(f.mode==="equals") return `CAST(${col} AS VARCHAR)=${literal(f.value)}`;
    return `try_cast(${col} AS DATE) ${f.mode==="from"?">=":"<="} CAST(${literal(f.value)} AS DATE)`;
  });
  return terms.length?" WHERE "+terms.join(" AND "):"";
}
export async function query(data: Dataset,sql: string): Promise<Result> {
  await ensureTable(data);
  const conn=await (await database()).connect();
  try {
    const result=await conn.query(`SELECT COLUMNS(*)::VARCHAR FROM (${sql}) AS report`);
    const vectors=result.schema.fields.map((_,i)=>result.getChildAt(i)!);
    return {columns:result.schema.fields.map(f=>f.name),rows:Array.from({length:result.numRows},(_,i)=>vectors.map(v=>v.get(i) as string|null))};
  } finally {await conn.close();}
}
const finite=(col:string)=>`CASE WHEN isfinite(try_cast(${col} AS DOUBLE)) THEN try_cast(${col} AS DOUBLE) END`;
export async function statistics(data:Dataset,measure:string,second:string,filters:Filter[]) {
  const c=field(data,measure), x=finite(c), y=finite(field(data,second));
  return query(data,`WITH valueset AS (SELECT ${c} raw, ${x} x, ${y} y FROM ${table(data.id)}${where(data,filters)}),
    bounds AS (SELECT quantile_cont(x,0.25) lo, quantile_cont(x,0.75) hi FROM valueset)
    SELECT count(*) AS Rows,count(raw) AS Present,count(DISTINCT raw) AS Distinct_values,count(x) AS Numeric_count,
    sum(x) AS Sum,avg(x) AS Mean,median(x) AS Median,min(x) AS Minimum,max(x) AS Maximum,stddev_samp(x) AS Sample_SD,
    quantile_cont(x,0.25) AS P25,quantile_cont(x,0.75) AS P75,quantile_cont(x,0.95) AS P95,
    CASE WHEN isfinite(corr(x,y)) THEN corr(x,y) END AS Pearson_r,
    count(*) FILTER (WHERE x<lo-1.5*(hi-lo) OR x>hi+1.5*(hi-lo)) AS IQR_outliers FROM valueset CROSS JOIN bounds`);
}
export async function aggregate(data:Dataset,m:Mapping,filters:Filter[],relation=table(data.id)) {
  const x=field(data,m.dimension), y=finite(field(data,m.measure)), z=field(data,m.second);
  if(!(aggregates as readonly string[]).includes(m.aggregation)) throw new Error("Choose a supported aggregation.");
  const metric=m.aggregation==="count"?"count(*)":`${m.aggregation}(${y})`;
  const from=` FROM ${relation}${where(data,filters)}`;
  const order=m.sort==="dimension"?"1 ASC":m.sort==="ascending"?"2 ASC NULLS LAST":"2 DESC NULLS LAST";
  let sql:string;
  switch(m.kind) {
    case "kpi": sql="SELECT "+metric+" AS Value"+from;break;
    case "table": sql="SELECT *"+from+" LIMIT 100";break;
    case "scatter": sql=`SELECT * FROM (SELECT x,y FROM (SELECT ${finite(x)} x,${y} y${from}) points WHERE x IS NOT NULL AND y IS NOT NULL) valid USING SAMPLE reservoir(1000 ROWS) REPEATABLE (42)`;break;
    case "box": sql=`SELECT ${x} AS category,min(${y}) AS low,quantile_cont(${y},0.25) AS q1,median(${y}) AS median,quantile_cont(${y},0.75) AS q3,max(${y}) AS high${from} GROUP BY 1 ORDER BY 1 LIMIT 100`;break;
    case "histogram": sql=`WITH points AS (SELECT ${y} v${from}), bounds AS (SELECT min(v) lo,max(v) hi FROM points)
      SELECT CASE WHEN hi=lo THEN lo ELSE lo+least(11,floor((v-lo)/nullif(hi-lo,0)*12))*(hi-lo)/12 END AS bin_start,count(*) AS frequency FROM points CROSS JOIN bounds WHERE v IS NOT NULL GROUP BY 1 ORDER BY 1`;break;
    case "heatmap": sql=`SELECT ${x} AS category,${z} AS series,${metric} AS value${from} GROUP BY 1,2 ORDER BY 3 DESC NULLS LAST LIMIT 300`;break;
    default: sql=`SELECT ${x} AS category,${metric} AS value${from} GROUP BY 1 ORDER BY ${order} LIMIT 100`;
  }
  return query(data,sql);
}
