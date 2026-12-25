import type { Dataset } from "@/lib/storage/catalog";
import { database, ensureTable, identifier, literal, table } from "@/lib/database/engine";

export interface Result { columns: string[]; rows: (string|null)[][] }
export interface Filter { field: string; value: string; mode: "equals"|"from"|"until"|"contains"|"at least"|"at most"|"missing" }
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
export function filterPredicate(col: string, filter: Filter, type?: string) {
  if(filter.mode==="missing") return (!type || /VARCHAR|TEXT|STRING|CHAR/i.test(type)) ? `(${col} IS NULL OR trim(CAST(${col} AS VARCHAR))='')` : col+" IS NULL";
  const value=literal(filter.value);
  if(filter.mode==="equals") return "CAST("+col+" AS VARCHAR)="+value;
  if(filter.mode==="contains") return "contains(lower(CAST("+col+" AS VARCHAR)),lower("+value+"))";
  if(filter.mode==="at least"||filter.mode==="at most") {
    const n=Number(filter.value); if(!Number.isFinite(n))throw new Error("Enter a finite numeric filter.");
    return finite(col)+(filter.mode==="at least"?">=":"<=")+n;
  }
  if(filter.mode!=="from"&&filter.mode!=="until")throw new Error("Unsupported filter.");
  return "try_cast("+col+" AS DATE) "+(filter.mode==="from"?">=":"<=")+" try_cast("+value+" AS DATE)";
}
export function where(data:Dataset,filters:Filter[]) {
  const terms=filters.filter(f=>f.value!==""||f.mode==="missing").map(f=>{
    const colType=data.columns.find(c=>c.name===f.field)?.type;
    return filterPredicate(field(data,f.field),f,colType);
  });
  return terms.length?" WHERE "+terms.join(" AND "):"";
}
export async function query(data:Dataset,sql:string,signal?:AbortSignal):Promise<Result> {
  await ensureTable(data);signal?.throwIfAborted();
  const conn=await (await database()).connect();
  if(!signal){
    try{
      const result=await conn.query("SELECT COLUMNS(*)::VARCHAR FROM ("+sql+") AS report");
      const vectors=result.schema.fields.map((_,i)=>result.getChildAt(i)!);
      return {columns:result.schema.fields.map(f=>f.name),rows:Array.from({length:result.numRows},(_,i)=>vectors.map(v=>v.get(i) as string|null))};
    }finally{await conn.close();}
  }
  const cancel=()=>{void conn.cancelSent().catch(()=>{});};
  signal?.addEventListener("abort",cancel);
  try {
    signal?.throwIfAborted();
    const reader=await conn.send("SELECT COLUMNS(*)::VARCHAR FROM ("+sql+") AS report",true);
    await reader.open();
    const columns=reader.schema.fields.map(f=>f.name);
    const rows:Result["rows"]=[];
    for await (const batch of reader){
      signal?.throwIfAborted();
      const vectors=batch.schema.fields.map((_,i)=>batch.getChildAt(i)!);
      for(let i=0;i<batch.numRows;i++)rows.push(vectors.map(v=>v.get(i) as string|null));
      if(rows.length>5000)throw new Error("Analytics output exceeds 5,000 rows.");
    }
    signal?.throwIfAborted();
    return {columns,rows};
  }finally{ signal?.removeEventListener("abort",cancel);await conn.close(); }
}
export const finite=(col:string)=>`CASE WHEN isfinite(try_cast(${col} AS DOUBLE)) THEN try_cast(${col} AS DOUBLE) END`;
export async function statistics(data:Dataset,measure:string,second:string,filters:Filter[],signal?:AbortSignal) {
  const c=field(data,measure), x=finite(c), y=finite(field(data,second));
  return query(data,`WITH valueset AS (SELECT ${c} raw, ${x} x, ${y} y FROM ${table(data.id)}${where(data,filters)}),
    bounds AS (SELECT quantile_cont(x,0.25) lo, quantile_cont(x,0.75) hi FROM valueset)
    SELECT count(*) AS Rows,count(raw) AS Present,count(DISTINCT raw) AS Distinct_values,count(x) AS Numeric_count,
    sum(x) AS Sum,avg(x) AS Mean,median(x) AS Median,min(x) AS Minimum,max(x) AS Maximum,stddev_samp(x) AS Sample_SD,
    quantile_cont(x,0.25) AS P25,quantile_cont(x,0.75) AS P75,quantile_cont(x,0.95) AS P95,
    CASE WHEN isfinite(corr(x,y)) THEN corr(x,y) END AS Pearson_r,
    count(*) FILTER (WHERE x<lo-1.5*(hi-lo) OR x>hi+1.5*(hi-lo)) AS IQR_outliers FROM valueset CROSS JOIN bounds`,signal);
}
const measureToken = /\s+|"(?:""|[^"])*"|[A-Za-z_][A-Za-z_0-9]*|\d+(?:\.\d+)?|[+*/(),-]/gy;
const measureFns = new Set(["sum", "avg", "count", "min", "max", "median", "stddev_samp", "abs", "round", "coalesce", "nullif"]);
const aggMeasureFns = new Set(["sum", "avg", "count", "min", "max", "median", "stddev_samp"]);

export function compileMeasureExpr(data: Dataset, source: string): string {
  const trimmed = source.trim();
  if (!trimmed || trimmed.length > 512) throw new Error("Enter a measure expression up to 512 characters.");
  const tokens: string[] = [];
  measureToken.lastIndex = 0;
  while (measureToken.lastIndex < trimmed.length) {
    const t = measureToken.exec(trimmed)?.[0];
    if (!t) throw new Error("Unsupported token in custom measure expression.");
    if (t.trim()) tokens.push(t);
  }
  if (!tokens.length || tokens.length > 64) throw new Error("Simplify the custom measure expression.");
  let depth = 0;
  const fnStack: (string | null)[] = [];
  const out: string[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const t = tokens[idx];
    const lower = t.toLowerCase();
    if (t === "(") {
      depth++;
      const prevFn = idx > 0 && measureFns.has(tokens[idx - 1].toLowerCase()) ? tokens[idx - 1].toLowerCase() : null;
      fnStack.push(prevFn);
      out.push(t);
    }
    else if (t === ")") { if (--depth < 0) throw new Error("Unbalanced parentheses in measure."); fnStack.pop(); out.push(t); }
    else if (/^[+\-*/,]$/.test(t) || /^\d+(?:\.\d+)?$/.test(t)) { out.push(t); }
    else if (lower === "distinct" && idx > 0 && tokens[idx - 1] === "(" && aggMeasureFns.has(fnStack.at(-1) ?? "")) { out.push("DISTINCT"); }
    else if (measureFns.has(lower) && tokens[idx + 1] === "(") { out.push(lower); }
    else if (t.startsWith('"')) {
      const colName = t.slice(1, -1).replaceAll('""', '"');
      const match = data.columns.find(c => c.name.toLowerCase() === colName.toLowerCase());
      if (!match) throw new Error("Unknown field in measure: " + colName);
      out.push(identifier(match.name));
    } else {
      const match = data.columns.find(c => c.name.toLowerCase() === lower);
      if (!match) throw new Error("Unknown field or function in measure: " + t);
      out.push(identifier(match.name));
    }
  }
  if (depth !== 0) throw new Error("Unbalanced parentheses in measure.");
  return out.join(" ");
}

export async function aggregate(data:Dataset,m:Mapping,filters:Filter[],relation=table(data.id),customExpr?:string,signal?:AbortSignal) {
  const x=field(data,m.dimension), y=finite(field(data,m.measure)), z=field(data,m.second);
  if(!(aggregates as readonly string[]).includes(m.aggregation)) throw new Error("Choose a supported aggregation.");
  const metric=customExpr?.trim()?compileMeasureExpr(data,customExpr):(m.aggregation==="count"?"count(*)":`${m.aggregation}(${y})`);
  const from=` FROM ${relation}${where(data,filters)}`;
  const order=m.sort==="dimension"?"1 ASC":m.sort==="ascending"?"2 ASC NULLS LAST":"2 DESC NULLS LAST";
  let sql:string;
  switch(m.kind) {
    case "kpi": sql="SELECT "+metric+" AS Value"+from;break;
    case "table": sql="SELECT *"+from+" LIMIT 100";break;
    case "scatter": sql=`SELECT * FROM (SELECT x,y FROM (SELECT ${finite(x)} x,${y} y${from}) points WHERE x IS NOT NULL AND y IS NOT NULL) valid USING SAMPLE reservoir(1000 ROWS) REPEATABLE (42)`;break;
    case "box": sql=`SELECT ${x} AS category,min(${y}) AS low,quantile_cont(${y},0.25) AS q1,median(${y}) AS median,quantile_cont(${y},0.75) AS q3,max(${y}) AS high${from} GROUP BY 1 ORDER BY 1 LIMIT 100`;break;
    case "histogram": sql=`WITH points AS (SELECT ${y} v${from}), bounds AS (SELECT min(v) lo,max(v) hi FROM points)
      SELECT CASE WHEN hi=lo OR NOT isfinite(hi-lo) THEN lo ELSE lo+least(11,floor((v-lo)/nullif(hi-lo,0)*12))*(hi-lo)/12 END AS bin_start,count(*) AS frequency FROM points CROSS JOIN bounds WHERE v IS NOT NULL GROUP BY 1 ORDER BY 1`;break;
    case "heatmap": sql=`SELECT ${x} AS category,${z} AS series,${metric} AS value${from} GROUP BY 1,2 ORDER BY 3 DESC NULLS LAST LIMIT 300`;break;
    default: sql=`SELECT ${x} AS category,${metric} AS value${from} GROUP BY 1 ORDER BY ${order} LIMIT 100`;
  }
  return query(data,sql,signal);
}

export interface Insight { title: string; detail: string; tone: "neutral" | "warn" | "ok" }

export async function correlationMatrix(data: Dataset, filters: Filter[], signal?: AbortSignal): Promise<Result | null> {
  const nums = data.columns.filter(c => numeric(c.type)).slice(0, 6);
  if (nums.length < 2) return null;
  // Compute the upper triangle in one scan, then mirror it for the heatmap.
  const aggregates: string[] = [];
  const indices: number[][] = nums.map(() => []);
  for (let i = 0; i < nums.length; i++) {
    for (let j = i; j < nums.length; j++) {
      const a = finite(identifier(nums[i].name));
      const b = finite(identifier(nums[j].name));
      indices[i][j] = indices[j][i] = aggregates.length;
      aggregates.push(`CASE WHEN isfinite(corr(${a}, ${b})) THEN round(corr(${a}, ${b}),3) END AS r_${i}_${j}`);
    }
  }
  const { rows: [values] } = await query(data,
    `SELECT ${aggregates.join(",")} FROM ${table(data.id)}${where(data, filters)}`, signal);
  return {
    columns: ["x", "y", "r"],
    rows: nums.flatMap((a, i) => nums.map((b, j) => [a.name, b.name, values[indices[i][j]]])),
  };
}

export async function deriveInsights(data: Dataset, m: Mapping, stats: Result, chart: Result, filters: Filter[]): Promise<Insight[]> {
  const insights: Insight[] = [];
  const cells = Object.fromEntries(stats.columns.map((c, i) => [c, stats.rows[0]?.[i] ?? null]));
  const totalRows = Number(cells.Rows ?? 0);
  const presentRows = Number(cells.Present ?? 0);
  const outliers = Number(cells.IQR_outliers ?? 0);
  const rVal = cells.Pearson_r !== null ? Number(cells.Pearson_r) : NaN;

  if (totalRows > 0 && presentRows < totalRows) {
    const pct = (((totalRows - presentRows) / totalRows) * 100).toFixed(1);
    insights.push({ title: "Completeness notice", detail: `${m.measure} is missing in ${totalRows - presentRows} of ${totalRows} rows (${pct}%).`, tone: "warn" });
  }
  if (outliers > 0) {
    insights.push({ title: "Outlier concentration", detail: `${outliers} observation(s) in ${m.measure} fall outside 1.5 × IQR fences (${cells.P25}–${cells.P75}).`, tone: "warn" });
  }
  if (!Number.isNaN(rVal) && m.measure !== m.second) {
    const strength = Math.abs(rVal) >= 0.7 ? "Strong" : Math.abs(rVal) >= 0.4 ? "Moderate" : "Weak";
    insights.push({ title: `${strength} correlation`, detail: `${m.measure} and ${m.second} show Pearson r = ${rVal.toFixed(3)} under current filters.`, tone: Math.abs(rVal) >= 0.7 ? "ok" : "neutral" });
  }
  if (chart.rows.length >= 2 && !["scatter", "box", "heatmap", "kpi", "table"].includes(m.kind)) {
    const numericRows = chart.rows.map(r => [r[0] ?? "NULL", Number(r[1])] as const).filter(([, v]) => Number.isFinite(v));
    const total = numericRows.reduce((s, [, v]) => s + v, 0);
    if (total > 0 && ["sum","count"].includes(m.aggregation) && !["histogram"].includes(m.kind)) {
      const top = numericRows.slice().sort((a, b) => b[1] - a[1])[0];
      const share = ((top[1] / total) * 100).toFixed(1);
      insights.push({ title: "Top contributor", detail: `"${top[0]}" accounts for ${share}% of ${m.aggregation}(${m.measure}) across the ${numericRows.length} displayed groups.`, tone: "ok" });
    }
  }
  const dateCol = data.columns.find(c => temporal(c.type));
  if (dateCol && numeric(data.columns.find(c => c.name === m.measure)?.type ?? "")) {
    try {
      const dCol = identifier(dateCol.name);
      const yCol = finite(identifier(m.measure));
      const trend = await query(data, `WITH ordered AS (SELECT try_cast(${dCol} AS DATE) d, ${yCol} v FROM ${table(data.id)}${where(data, filters)} ORDER BY 1),
        split AS (SELECT v, ntile(2) OVER (ORDER BY d) half FROM ordered WHERE d IS NOT NULL AND v IS NOT NULL)
        SELECT half, avg(v) FROM split GROUP BY 1 ORDER BY 1`);
      if (trend.rows.length === 2) {
        const firstHalf = Number(trend.rows[0][1]), secondHalf = Number(trend.rows[1][1]);
        if (firstHalf !== 0 && Number.isFinite(firstHalf) && Number.isFinite(secondHalf)) {
          const delta = (((secondHalf - firstHalf) / Math.abs(firstHalf)) * 100).toFixed(1);
          insights.push({ title: "Period momentum", detail: `Mean ${m.measure} changed ${Number(delta) >= 0 ? "+" : ""}${delta}% between the first and second half of ${dateCol.name}.`, tone: Number(delta) >= 0 ? "ok" : "warn" });
        }
      }
    } catch { /* Ignore if date casting is mixed. */ }
  }
  return insights;
}
