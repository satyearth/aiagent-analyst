import type { Dataset } from "./catalog";
import { compileMeasureExpr, field, finite, numeric, query, temporal, where, type Filter, type Result } from "./analytics";
import { identifier, literal, table } from "./engine";

export const summaryMethods = ["sum", "avg", "count", "count distinct", "min", "max", "median", "mode", "sample SD", "population SD", "sample variance", "population variance"] as const;
export interface Measure { column: string; method: string; expression?: string }

export function summarize(data: Dataset, measure: Measure) {
  const c = field(data, measure.column);
  if (measure.method === "custom") return compileMeasureExpr(data, measure.expression ?? "");
  if (!summaryMethods.some(method => method === measure.method)) throw new Error("Choose a supported aggregation.");
  if (measure.method === "count") return "count(*)";
  if (measure.method === "count distinct") return "count(DISTINCT " + c + ")";
  if (measure.method === "min" || measure.method === "max" || measure.method === "mode") return measure.method + "(" + c + ")";
  if (!numeric(data.columns.find(col => col.name === measure.column)!.type)) throw new Error("Choose a numeric measure for " + measure.method + ".");
  const functions: Record<string, string> = {"sample SD":"stddev_samp","population SD":"stddev_pop","sample variance":"var_samp","population variance":"var_pop"};
  return (functions[measure.method] ?? measure.method) + "(" + finite(c) + ")";
}

export async function describe(data: Dataset, column: string, filters: Filter[], percentile: number, weight: string, signal?: AbortSignal) {
  const c = field(data, column);
  const type = data.columns.find(col => col.name === column)!.type;
  const from = table(data.id) + where(data, filters);
  if (!numeric(type)) {
    const extremes = /^(DATE|TIMESTAMP|VARCHAR|BOOLEAN)/.test(type) ? ", min(raw) AS Minimum, max(raw) AS Maximum" : "";
    return query(data, `SELECT count(*) AS Rows,count(raw) AS Present,count(*)-count(raw) AS Missing,
      count(DISTINCT raw) AS "Distinct values", mode(raw ORDER BY CAST(raw AS VARCHAR)) AS Mode${extremes} FROM (SELECT ${c} raw FROM ${from})`, signal);
  }
  if (!Number.isFinite(percentile) || percentile < 0 || percentile > 100) throw new Error("Percentile must be between 0 and 100.");
  if (weight && !data.columns.some(col => col.name === weight && numeric(col.type))) throw new Error("Choose a numeric weight field.");
  const w = weight ? finite(field(data, weight)) : "NULL::DOUBLE";
  return query(data, `WITH base AS (SELECT ${finite(c)} x, ${w} w FROM ${from})
    SELECT count(*) AS Rows,count(x) AS "Finite numeric values",count(*)-count(x) AS "Excluded values",
    max(x)-min(x) AS Range, quantile_cont(x,0.75)-quantile_cont(x,0.25) AS IQR,
    mode(x ORDER BY x) AS Mode, stddev_samp(x) AS "Sample SD", stddev_pop(x) AS "Population SD",
    var_samp(x) AS "Sample variance", var_pop(x) AS "Population variance",
    quantile_cont(x,${percentile/100}) AS ${identifier("P"+percentile)}, skewness(x) AS Skewness, kurtosis(x) AS "Excess kurtosis",
    stddev_samp(x)/nullif(abs(avg(x)),0)*100 AS "Coefficient of variation (%)",
    CASE WHEN min(x)>0 THEN exp(avg(ln(CASE WHEN x>0 THEN x END))) END AS "Geometric mean",
    CASE WHEN min(w) FILTER(WHERE x IS NOT NULL)>=0
      THEN sum(x*w)/nullif(sum(w) FILTER(WHERE x IS NOT NULL),0) END AS "Weighted average",
    count(*) FILTER(WHERE x IS NOT NULL AND w IS NOT NULL) AS "Weighted pairs"
    FROM base`, signal);
}

export const groupViews = ["Grouped bars", "Pivot", "Histogram", "Box plot", "Frequency"] as const;

export interface GroupOptions {
  groups: string[];
  measures: Measure[];
  limit: number;
  order: "top" | "bottom" | "label";
  totals: boolean;
  presentation?: typeof groupViews[number];
}
export async function groupAnalysis(data: Dataset, options: GroupOptions, filters: Filter[], signal?: AbortSignal): Promise<Result> {
  const { groups, measures, limit, order, totals } = options;
  if (!groups.length || groups.length > 4 || new Set(groups).size !== groups.length || !measures.length || measures.length > 4) throw new Error("Choose 1–4 distinct groups and 1–4 measures.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error("Group limit must be 1–200.");
  const fields = groups.map(g => field(data,g));
  const groupAliases = groups.map((_,i) => "g"+i);
  const metricAliases = measures.map((_,i) => "m"+i);
  const projections = fields.map((c,i)=>c+" AS "+groupAliases[i]);
  const metrics = measures.map((m,i)=>summarize(data,m)+" AS "+metricAliases[i]);
  const grouped = totals ? "ROLLUP("+fields.join(",")+")" : fields.join(",");
  const marker = totals ? `grouping_id(${fields.join(",")})` : "0";
  const additive = ["count","sum"].includes(measures[0].method);
  const rankOrder = order === "bottom" ? "ASC" : "DESC";
  const sort = order === "label" ? groupAliases.join(",") : `m0 ${rankOrder} NULLS LAST,${groupAliases.join(",")}`;
  const columns = [...groupAliases,...metricAliases].join(",");
  const captions = [...groups, ...measures.map(m => m.method+" "+m.column), "Rank","Contribution (%)","Level"];
  const sql = `WITH grouped AS (
    SELECT ${[...projections,...metrics].join(",")}, ${marker} AS level FROM ${table(data.id)}${where(data,filters)} GROUP BY ${grouped}),
    details AS (SELECT ${columns}, dense_rank() OVER(ORDER BY m0 ${rankOrder} NULLS LAST) AS ranking,
      ${additive ? "try_cast(m0 AS DOUBLE)/nullif(sum(try_cast(m0 AS DOUBLE)) OVER(),0)*100" : "NULL"} AS portion, level FROM grouped WHERE level=0 ORDER BY ${sort} LIMIT ${limit}),
    output AS (SELECT ${columns},ranking,portion,level FROM details
      UNION ALL SELECT ${columns},NULL,NULL,level FROM (SELECT * FROM grouped WHERE level<>0 ORDER BY level DESC,${groupAliases.join(",")} LIMIT ${limit}))
    SELECT ${columns},ranking,portion,CASE WHEN level=0 THEN 'Detail' WHEN level=${2**groups.length-1} THEN 'Grand total' ELSE 'Subtotal' END
    FROM output ORDER BY level, ${sort}`;
  const result = await query(data,sql,signal);
  return {...result, columns: captions};
}

export function pivotAnalysis(result:Result, dimensions:number):Result {
  if (dimensions < 2) return result;
  const details=result.rows.filter(row=>row.at(-1)==="Detail");
  const columnKeys=new Map<string|null,string>();
  const rows=new Map<string,{labels:(string|null)[];values:Map<string|null,string|null>}>();
  for (const row of details) {
    const labels=row.slice(0,dimensions-1), key=JSON.stringify(labels), column=row[dimensions-1];
    columnKeys.set(column,column??"(null)");
    if (!rows.has(key)) rows.set(key,{labels,values:new Map()});
    rows.get(key)!.values.set(column,row[dimensions]);
  }
  if (columnKeys.size>40) throw new Error("Pivot supports up to 40 displayed column groups. Reduce the group limit or apply a filter.");
  return {
    columns:[...result.columns.slice(0,dimensions-1), ...columnKeys.values()],
    rows:[...rows.values()].map(item=>[...item.labels,...[...columnKeys.keys()].map(k=>item.values.get(k)??null)]),
  };
}

export async function underlying(data:Dataset,filters:Filter[], group?:{fields:string[]; values:(string|null)[]},signal?:AbortSignal) {
  const scoped=where(data,filters);
  const terms=group?.fields.map((name,i)=>{
    const column=field(data,name), value=group.values[i];
    return value===null?column+" IS NULL":`CAST(${column} AS VARCHAR) IS NOT DISTINCT FROM ${literal(value)}`;
  }) ?? [];
  return query(data,`SELECT * FROM ${table(data.id)}${scoped}${terms.length?(scoped?" AND ":" WHERE ")+terms.join(" AND "):""} LIMIT 100`,signal);
}

export const periods = ["day","week","month","quarter","year"] as const;
export type Period = typeof periods[number];
const toDate = (value:string) => `CAST(${literal(value)} AS DATE)`;
const readable = (n:number|null) => n===null || !Number.isFinite(n) ? null : String(n);
const asNumber = (value:string|null) => value===null ? null : Number(value);

export function difference(current:number|null, reference:number|null) {
  return current===null||reference===null ? [null,null] : [
    readable(current-reference), reference===0 ? null : readable((current-reference)/Math.abs(reference)*100),
  ];
}

export async function timeSeries(data:Dataset, date:string, measure:Measure, period:Period, filters:Filter[], fiscal:number, window:number, missing:"gap"|"zero", signal?:AbortSignal):Promise<Result> {
  if (!periods.includes(period) || !Number.isInteger(fiscal) || fiscal<1 || fiscal>12 || !Number.isInteger(window) || window<2 || window>365) throw new Error("Choose a valid period, fiscal start month (1–12), and moving window (2–365).");
  if (!data.columns.some(c=>c.name===date && temporal(c.type))) throw new Error("Choose a recognized date or timestamp column.");
  if(missing==="zero"&&!["sum","count"].includes(measure.method))throw new Error("Zero fill applies to additive sums and counts.");
  const d=field(data,date), dateSql=`CAST(${d} AS DATE)`;
  const lower=filters.find(f=>f.field===date&&f.mode==="from")?.value;
  const upper=filters.find(f=>f.field===date&&f.mode==="until")?.value;
  const offset=period==="year"||period==="quarter"?fiscal-1:0;
  const bucket=(col:string)=>`(date_trunc('${period}',${col}-INTERVAL '${offset} month')+INTERVAL '${offset} month')::DATE`;
  const fiscalYear=(col:string)=>`date_trunc('year',${col}-INTERVAL '${fiscal-1} month')`;
  const scoped=where(data,filters), base=`${table(data.id)}${scoped}${scoped?" AND ":" WHERE "}${d} IS NOT NULL AND isfinite(${dateSql})`;
  const countWhere=where(data,filters);
  const bounds=await query(data,`SELECT ${lower?toDate(lower):`min(${dateSql}) FILTER(WHERE isfinite(${dateSql}))`},${upper?toDate(upper):`max(${dateSql}) FILTER(WHERE isfinite(${dateSql}))`},
    count(*) FILTER(WHERE ${d} IS NULL OR NOT isfinite(${dateSql})) FROM ${table(data.id)}${countWhere}`,signal);
  const [begin,end,excluded]=bounds.rows[0];
  if(!begin||!end||begin>end)throw new Error("No valid dates in this range.");
  const dateUnit=period==="week"?"week":period;
  const metric=summarize(data,measure), fill=missing==="zero"?"CASE WHEN g.n IS NULL THEN 0 ELSE g.v END":"g.v";
  const sql=`WITH bounds AS (SELECT ${toDate(begin)} lo,${toDate(end)} hi),
    grouped AS (SELECT ${bucket(dateSql)} d,${metric} v,count(*) n FROM ${base} GROUP BY 1),
    grid AS (SELECT s::DATE d FROM bounds, generate_series(${bucket("lo")},${bucket("hi")},INTERVAL '1 ${dateUnit}') periods(s) LIMIT 1501),
    series AS (SELECT grid.d,${fill} v,coalesce(g.n,0) n,
      grid.d<lo OR grid.d+INTERVAL '1 ${dateUnit}'-INTERVAL '1 day'>hi AS partial FROM grid CROSS JOIN bounds LEFT JOIN grouped g USING(d))
    SELECT s.d,s.v,s.n,s.partial,
      sum(try_cast(s.v AS DOUBLE)) OVER(ORDER BY s.d ROWS UNBOUNDED PRECEDING) AS running,
      avg(try_cast(s.v AS DOUBLE)) OVER(ORDER BY s.d ROWS BETWEEN ${window-1} PRECEDING AND CURRENT ROW) AS moving,
      sum(try_cast(s.v AS DOUBLE)) OVER(PARTITION BY ${fiscalYear("s.d")} ORDER BY s.d ROWS UNBOUNDED PRECEDING) AS ytd,
      prior.v AS prev,prior.partial AS prev_partial,year_ago.v AS last_year,year_ago.partial AS year_partial
      FROM series s LEFT JOIN series prior ON prior.d=(s.d-INTERVAL '1 ${dateUnit}')::DATE
      LEFT JOIN series year_ago ON year_ago.d=${period==="week"?"(s.d-INTERVAL '52 weeks')::DATE":bucket("s.d-INTERVAL '1 year'")}
      ORDER BY s.d LIMIT 1501`;
  const report=await query(data,sql,signal);
  if(report.rows.length>1500)throw new Error("This range exceeds 1,500 periods. Narrow the date filter or use a coarser period.");
  const additive=["count","sum"].includes(measure.method);
  const seasonal = period==="week"?"52-week change (%)":"Year-over-year (%)";
  return {
    columns:["Period","Value","Records","Coverage","Period growth (%)",seasonal,"Running total","Moving average","Fiscal YTD","QTD","MTD","Excluded date records"],
    rows:report.rows.map(([date,value,n,partial,running,moving,ytd,prev,priorPartial,lastYear,yearPartial],i,all)=>{
      const current=asNumber(value);
      const delta=(older:string|null, olderPartial:string|null)=>partial==="true"||olderPartial!=="false"?null:difference(current,asNumber(older))[1];
      const accumulate=(months:number)=>{
        if(!additive||!date||!["day","month","quarter"].includes(period))return null;
        if(period==="quarter"&&months===1)return null;
        const offset=months===3?fiscal-1:0;
        const key=(day:string)=>Math.floor((Number(day.slice(0,4))*12+Number(day.slice(5,7))-1-offset)/months);
        const values=all.slice(0,i+1).filter(row=>row[0]&&key(row[0])===key(date)&&row[1]!==null);
        return values.length ? readable(values.reduce((sum,row)=>sum+Number(row[1]),0)):null;
      };
      return [date,value,n,partial==="true"?"Partial":n==="0"?"Missing period":"Observed",delta(prev,priorPartial),delta(lastYear,yearPartial),additive?running:null,moving,additive?ytd:null,accumulate(3),accumulate(1),excluded];
    }),
  };
}
export interface Comparison {
  mode: "dataset" | "category" | "period" | "year-over-year" | "target" | "budget" | "benchmark";
  measure: Measure;
  referenceId?: string;
  referenceColumn: string;
  group: string;
  left: string;
  right: string;
  date: string;
  unit: string;
  confirmed: boolean;
  percentage: boolean;
}

export async function compareAnalysis(data:Dataset, reference:Dataset|undefined, options:Comparison, filters:Filter[], signal?:AbortSignal):Promise<Result> {
  const { measure, mode, group, left, right, date, unit, confirmed, percentage }=options;
  if(!confirmed||!unit.trim())throw new Error("Confirm the same unit, currency where relevant, and aggregation level.");
  if(!numeric(data.columns.find(c=>c.name===measure.column)?.type??"") && !["count","count distinct"].includes(measure.method))
    throw new Error("Choose a numeric measure or a count.");
  const single=async(d:Dataset,m:Measure,f:Filter[])=>{
    const result=await query(d,`SELECT ${summarize(d,m)} FROM ${table(d.id)}${where(d,f)}`,signal);
    return asNumber(result.rows[0][0]);
  };
  let pair:number|null, benchmark:number|null;
  let labelA=data.name; let labelB:string=mode;
  if (mode==="dataset") {
    if(!reference||reference.id===data.id||(reference.projectId??"local-workspace")!==(data.projectId??"local-workspace"))throw new Error("Choose another dataset in this project.");
    const comparisonColumn=reference.columns.find(c=>c.name===options.referenceColumn);
    if(!comparisonColumn||!numeric(comparisonColumn.type)&&!["count","count distinct"].includes(measure.method))throw new Error("Choose a compatible reference measure.");
    const mapped=filters.map(f=>({...f,field:f.field===measure.column?comparisonColumn.name:f.field}));
    for(const f of mapped)if(!reference.columns.some(c=>c.name===f.field))throw new Error("Reference schema does not support filter "+f.field+".");
    [pair,benchmark]=await Promise.all([single(data,measure,filters),single(reference,{...measure,column:comparisonColumn.name},mapped)]);
    labelB=reference.name;
  } else if (mode==="category") {
    if(!left||!right||left===right)throw new Error("Enter two different group values.");
    const keep=filters.filter(f=>f.field!==group||f.mode!=="equals");
    [pair,benchmark]=await Promise.all([single(data,measure,[...keep,{field:group,mode:"equals",value:left}]),single(data,measure,[...keep,{field:group,mode:"equals",value:right}])]);
    labelA=left;labelB=right;
  } else if (mode==="period"||mode==="year-over-year") {
    if(!data.columns.some(c=>c.name===date&&temporal(c.type)))throw new Error("Choose a date column.");
    const from=filters.find(f=>f.field===date&&f.mode==="from")?.value;
    const until=filters.find(f=>f.field===date&&f.mode==="until")?.value;
    if(!from||!until||from>until)throw new Error("Set both bounds for the comparison date field in Filters.");
    const d=toDate(from), e=toDate(until);
    const ranges=await query(data,`SELECT ${mode==="period"?`(${d} - (date_diff('day',${d},${e})::INT+1))`:`(${d}-INTERVAL '1 year')::DATE`},
      ${mode==="period"?`(${d}-1)`:`(${e}-INTERVAL '1 year')::DATE`}`,signal);
    const [a,b]=ranges.rows[0];
    if(!a||!b)throw new Error("Could not align comparison dates.");
    if(Date.parse(until)-Date.parse(from)!==Date.parse(b)-Date.parse(a))throw new Error("These year-over-year dates span unequal numbers of days. Adjust the selected date range.");
    const baseline=filters.filter(f=>f.field!==date||!(["from","until"] as string[]).includes(f.mode));
    [pair,benchmark]=await Promise.all([single(data,measure,filters),single(data,measure,[...baseline,{field:date,mode:"from",value:a},{field:date,mode:"until",value:b}])]);
    labelA=from+" – "+until;labelB=a+" – "+b;
  } else {
    pair=await single(data,measure,filters);
    if((mode==="target"||mode==="budget")&&options.referenceColumn){
      benchmark=await single(data,{...measure,column:options.referenceColumn},filters);
      labelB=options.referenceColumn;
    }else{
      benchmark=Number(right);
      if(!right.trim()||!Number.isFinite(benchmark))throw new Error("Enter a finite benchmark in "+unit+".");
    }
  }
  const [delta, pct]=difference(pair,benchmark);
  return {
    columns:["Current","Reference","Unit","Observed","Baseline","Difference","Difference (%)","Percentage points"],
    rows:[[labelA,labelB,unit,readable(pair),readable(benchmark),delta,pct,percentage?delta:null]],
  };
}
export function timeSignals(result:Result,period:Period) {
  const seasonal={day:7,week:52,month:12,quarter:4,year:1}[period];
  const records=result.rows.filter(r=>r[1]!==null&&r[3]==="Observed");
  const values=records.map(r=>Number(r[1]));
  const complete=records.length===result.rows.length;
  let seasonalText="";
  let seasonalStrength:number|null=null;
  if(seasonal>1 && complete && values.length>=3*seasonal){
    const changes=values.slice(1).map((v,i)=>v-values[i]);
    const a=changes.slice(seasonal),b=changes.slice(0,-seasonal);
    const average=(v:number[])=>v.reduce((s,x)=>s+x,0)/v.length;
    const x=average(a),y=average(b),sxx=average(a.map(v=>(v-x)**2)),syy=average(b.map(v=>(v-y)**2));
    const r=average(a.map((v,i)=>(v-x)*(b[i]-y)))/Math.sqrt(sxx*syy);
    if(Number.isFinite(r)){
      seasonalStrength=r;
      seasonalText=`Lag-${seasonal} correlation of period changes is ${r.toFixed(3)}.`;
    }
  }
  return { seasonal, seasonalText, seasonalStrength, complete:records, values };
}
export function largestPeriodMovement(result: Result) {
  let index = -1;
  let maximum = 0;
  for (const [i, row] of result.rows.entries()) {
    if (i === 0 || row[4] === null) continue;
    const change = Math.abs(Number(row[4]));
    if (change > maximum) {
      maximum = change;
      index = i;
    }
  }
  return index > 0 && maximum >= 20
    ? { current: result.rows[index][0]!, previous: result.rows[index-1][0]!, change: Number(result.rows[index][4]) }
    : undefined;
}

export async function periodContributors(data: Dataset, filters: Filter[], date: string, group: string, measure: Measure,
  period: Period, movement: {current: string; previous: string}, signal: AbortSignal) {
  if (!periods.includes(period) || !["sum", "count"].includes(measure.method)) throw new Error("Use an additive period measure.");
  const dateColumn = `CAST(${field(data,date)} AS DATE)`;
  const dimension = field(data,group);
  const metric = summarize(data, measure);
  const scope = where(data, filters);
  const within = (start: string) => `${dateColumn} >= ${toDate(start)} AND ${dateColumn} < ${toDate(start)} + INTERVAL '1 ${period}'`;
  const previous = within(movement.previous);
  const current = within(movement.current);
  return query(data, `WITH totals AS (
    SELECT ${dimension} AS category,
      coalesce(${metric} FILTER (WHERE ${previous}), 0) AS prior,
      coalesce(${metric} FILTER (WHERE ${current}), 0) AS present
    FROM ${table(data.id)}${scope}${scope?" AND ":" WHERE "}( (${previous}) OR (${current}) )
    GROUP BY 1)
    SELECT category, present-prior, prior, present
    FROM totals WHERE present<>prior ORDER BY abs(present-prior) DESC, category LIMIT 10`, signal)
    .then(result => ({ ...result, columns: [group, "Change", "Prior value", "Current value"] }));
}
