import { currencyInName, words } from "@/lib/analytics/semantic-analysis";
import { z } from "zod";
import type { Dataset } from "@/lib/storage/catalog";
import { database, ensureTable, identifier as id, literal, safeType, table, inspectWithMeta } from "@/lib/database/engine";
import { compileSelect } from "@/lib/database/select";
import { cleaningPlan, parsedNumber } from "@/lib/cleaning/cleaning";
import { operations, castTypes } from "@/lib/cleaning/cleaning-options";

export const actions = ["Clean","Reference","Duplicate table","Calculate","Rename","Remove","Reorder","Duplicate column","Cast","Split","Merge text","Extract","Group by","Pivot","Unpivot","Transpose","Index","Bin","Fill down","Fill up","Append","Join","Filter","Sort","Rank","Cumulative sum","Percentage change","Normalize","Standardize","Month start"] as const;
const joins = ["Inner","Left","Right","Full","Left anti","Right anti","Lookup"] as const;
export const recipeSchema = z.array(z.object({
  action: z.enum(actions), field: z.string(), second: z.string(), name: z.string(), value: z.string(),
  keys: z.array(z.string()), sources: z.array(z.string()), join: z.enum(joins),
  mapping: z.record(z.string(),z.record(z.string(),z.string())).optional(),
  cleaning: z.object({op:z.enum(operations),column:z.string(),value:z.string(),replacement:z.string(),keys:z.array(z.string()).optional(),orderBy:z.string().optional(),threshold:z.number().finite().optional(),selectedRow:z.number().int().optional(),duplicateAction:z.enum(["keep first","keep last","keep selected","remove selected","merge"]).optional(),method:z.enum(["iqr","zscore"]).optional(),locale:z.enum(["decimal-dot","decimal-comma"]).optional()}).optional(),
  provenance: z.boolean().optional(), allowGrowth: z.boolean().optional(),
})).min(1).max(64);
export type Transform = z.infer<typeof recipeSchema>[number];
type Connection = Awaited<ReturnType<Awaited<ReturnType<typeof database>>["connect"]>>;
export const newTransform = (data: Dataset): Transform => ({
  action: "Calculate", field: data.columns[0].name, second: data.columns[1]?.name ?? data.columns[0].name,
  name: "Result", value: "1", keys: [], sources: [], join: "Left",
});
const numberType = /^(U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|FLOAT|DOUBLE|DECIMAL)/;
const compatible = (a:string,b:string) => a === b || numberType.test(a) && numberType.test(b);
async function scalar(conn: Connection, sql:string) {
  return Number((await conn.query(sql)).getChildAt(0)!.get(0));
}
async function compile(conn:Connection, data:Dataset, source:string, step:Transform, datasets:Dataset[], notes:string[], changes:number[]) {
  const names = data.columns.map(c => c.name);
  function field(key:string) {
    if (!names.includes(key)) throw new Error("Missing input column: " + key);
    return id(key);
  }
  const all = (projection:string) => "SELECT " + projection + " FROM " + source;
  const add = (expression:string) => {
    if (!step.name.trim() || names.some(n => n.toLowerCase() === step.name.trim().toLowerCase())) throw new Error("Choose a new, unique output column name.");
    return all(`*, ${expression} AS ${id(step.name.trim())}`);
  };
  const column = () => field(step.field);
  const keys = () => (step.keys.length ? step.keys : [step.field]).map(field);
  switch(step.action) {
    case "Clean": {
      if(!step.cleaning)throw new Error("Choose a cleaning operation.");
      const plan=cleaningPlan(data,step.cleaning,source);
      const before=await scalar(conn,"SELECT count(*) FROM "+source);
      const after=await scalar(conn,"SELECT count(*) FROM ("+plan.sql+") reviewed");
      const deleted=before-after;
      const modified=plan.dedup || deleted || step.cleaning.op==="Rename column" ? 0 : await scalar(conn,"SELECT count(*) FROM "+plan.source+" WHERE "+plan.condition);
      changes.push(modified+deleted);
      notes.push(step.cleaning.op+": "+modified+" modified, "+deleted+" deleted, "+after+" expected rows.");
      if(step.cleaning.op==="Fuzzy duplicate merge")notes.push("Fuzzy resolution is limited to the first 400 records. Merge fills missing fields in the retained record.");
      return plan.sql;
    }
    case "Reference": case "Duplicate table": return all("*");
    case "Calculate": return add(compileSelect(data,step.value,source,true));
    case "Duplicate column": return add(column());
    case "Rename":
      column();
      if(!step.name.trim() || names.some(n => n.toLowerCase()===step.name.trim().toLowerCase())) throw new Error("Choose a unique column name.");
      return all(names.map(n => n===step.field ? column()+" AS "+id(step.name.trim()) : id(n)).join(", "));
    case "Remove":
      column(); if(names.length===1) throw new Error("Keep at least one column.");
      return all(names.filter(n=>n!==step.field).map(id).join(", "));
    case "Reorder": return all([...new Set([...keys(),...names.map(id)])].join(", "));
    case "Cast":
      if(!castTypes.includes(step.value)) throw new Error("Choose a supported target type.");
      return all(`* REPLACE(CAST(${column()} AS ${safeType(step.value)}) AS ${column()})`);
    case "Split":
      if(!step.value) throw new Error("Enter a delimiter.");
      if (!step.name.trim() || [step.name+"_1",step.name+"_2"].some(n=>names.some(c=>c.toLowerCase()===n.toLowerCase()))) throw new Error("Choose a unique split prefix.");
      return all(`*,split_part(CAST(${column()} AS VARCHAR),${literal(step.value)},1) AS ${id(step.name+"_1")}, substr(CAST(${column()} AS VARCHAR),nullif(strpos(CAST(${column()} AS VARCHAR),${literal(step.value)}),0)+length(${literal(step.value)})) AS ${id(step.name+"_2")}`);
    case "Merge text": return add(`concat_ws(${literal(step.value)},${column()},${field(step.second)})`);
    case "Extract": return add(`regexp_extract(CAST(${column()} AS VARCHAR),${literal(step.value)})`);
    case "Group by": {
      const group=keys().join(", ");
      return all(group+", "+compileSelect(data,step.value,source,true)+" AS "+id(step.name))+" GROUP BY "+group;
    }
    case "Pivot": {
      const dim=column(), measure=field(step.second);
      const measureCol=data.columns.find(c=>c.name===step.second);
      if(!measureCol || !numberType.test(measureCol.type)) throw new Error("Choose a numeric measure for Pivot.");
      const distinct=await conn.query(`SELECT DISTINCT CAST(${dim} AS VARCHAR) FROM ${source} WHERE ${dim} IS NOT NULL ORDER BY 1 LIMIT 101`);
      if(!distinct.numRows || distinct.numRows>100) throw new Error("Pivot needs 1–100 distinct column labels.");
      const values=Array.from({length:distinct.numRows},(_,i)=>literal(String(distinct.getChildAt(0)!.get(i))));
      const groups=step.keys.length ? " GROUP BY "+step.keys.map(field).join(", ") : "";
      return `PIVOT ${source} ON ${dim} IN (${values.join(", ")}) USING sum(${measure})${groups}`;
    }
    case "Unpivot": return `UNPIVOT ${source} ON ${keys().join(", ")} INTO NAME attribute VALUE value`;
    case "Transpose": {
      const n=await scalar(conn,"SELECT count(*) FROM "+source);
      if(n>100 || !n) throw new Error("Transpose supports 1–100 input rows.");
      const projections=names.map(n=>`CAST(${id(n)} AS VARCHAR) AS ${id(n)}`).join(", ");
      let seq="__sequence"; while(names.includes(seq)) seq+="_";
      let attr="__attribute"; while(names.includes(attr)) attr+="_";
      let val="__value"; while(names.includes(val)) val+="_";
      return `PIVOT (UNPIVOT (SELECT row_number() OVER () AS ${id(seq)}, ${projections} FROM ${source}) ON ${names.map(id).join(", ")} INTO NAME ${id(attr)} VALUE ${id(val)}) ON ${id(seq)} IN (${Array.from({length:n},(_,i)=>i+1).join(",")}) USING first(${id(val)}) GROUP BY ${id(attr)}`;
    }
    case "Filter":
      return all("*")+" WHERE "+compileSelect(data,step.value,source,true);
    case "Sort":
      return all("*")+" ORDER BY "+column()+(step.value==="Descending"?" DESC":" ASC")+", "+names.map(id).join(", ");
    case "Month start":
      return add("date_trunc('month',"+column()+")");
    case "Rank":
      return add("CASE WHEN "+column()+" IS NOT NULL THEN rank() OVER (ORDER BY "+column()+" DESC NULLS LAST) END");
    case "Normalize":
    case "Standardize": {
      const x=column();
      const min="min("+x+") OVER ()";
      return step.action==="Normalize"
        ? add("("+x+"-"+min+")/nullif(max("+x+") OVER ()-"+min+",0)")
        : add("("+x+"-avg("+x+") OVER ())/nullif(stddev_samp("+x+") OVER (),0)");
    }
    case "Percentage change":
    case "Cumulative sum": {
      const order=field(step.second);
      if(await scalar(conn,"SELECT count(*)-count(DISTINCT "+order+") FROM "+source)) {
        throw new Error("Choose a unique ordering field without missing values.");
      }
      const x=column();
      const previous="lag("+x+") OVER (ORDER BY "+order+")";
      const expression=step.action==="Cumulative sum"
        ? "sum("+x+") OVER (ORDER BY "+order+" ROWS UNBOUNDED PRECEDING)"
        : "100.0*("+x+"-"+previous+")/nullif(abs("+previous+"),0)";
      return add(expression)+" ORDER BY "+order;
    }
    case "Index": return add("row_number() OVER (ORDER BY "+[...new Set([...keys(),...names.map(id)])].join(", ")+")");
    case "Bin": {
      const size=Number(step.value); if(!Number.isFinite(size)||size<=0) throw new Error("Bin width must be positive.");
      return add(`floor(${column()}/${size})*${size}`);
    }
    case "Fill down": case "Fill up": {
      const down=step.action==="Fill down";
      const orderCols=[field(step.second),...names.filter(n=>n!==step.field && n!==step.second).map(id)].join(", ");
      return all(`* REPLACE (${down?"last_value":"first_value"}(${column()} IGNORE NULLS) OVER (ORDER BY ${orderCols} ROWS BETWEEN ${down?"UNBOUNDED PRECEDING AND CURRENT ROW":"CURRENT ROW AND UNBOUNDED FOLLOWING"}) AS ${column()})`);
    }
    case "Append": case "Join": {
      const others=step.sources.map(key=>datasets.find(d=>d.id===key));
      if(!others.length || others.some(d=>!d) || new Set(step.sources).size!==step.sources.length) throw new Error("Choose available project datasets.");
      const inputs=others.filter((d):d is Dataset=>!!d);
      await Promise.all(inputs.map(ensureTable));
      if(step.action==="Append") {
        const output=new Map<string,string>();
        const selects=[data,...inputs].map((d,i)=>{
          const seen=new Set<string>();
          const projection=d.columns.map(c=>{
            const name=(step.mapping?.[d.id]?.[c.name]??c.name).trim();
            const key=name.toLowerCase(), existing=output.get(key);
            if(!name || seen.has(key)) throw new Error("Append mapping needs unique column names per input.");
            if(existing && !compatible(existing,c.type)) throw new Error("Incompatible append column: "+name);
            seen.add(key); output.set(key,c.type);
            return id(c.name)+" AS "+id(name);
          });
          if(step.provenance) {
            if(seen.has("source_file")||seen.has("source_sheet"))throw new Error("Rename existing provenance columns first.");
            projection.push(literal(d.workbookName??d.name)+" AS source_file", literal(d.sheet??"")+" AS source_sheet");
          }
          return "SELECT "+projection.join(", ")+" FROM "+(i?table(d.id):source);
        });
        notes.push("Missing mapped fields are filled with NULL.");
        return selects.join(" UNION ALL BY NAME ");
      }
      if(inputs.length!==1) throw new Error("Choose one right table per join.");
      const right=inputs[0], leftKeys=step.keys.length?step.keys:[step.field];
      const mapped=leftKeys.map((key,i)=>step.mapping?.[right.id]?.[key]??(i===0?step.second:key));
      const conditions=leftKeys.map((key,i)=>{
        const l=data.columns.find(c=>c.name===key), r=right.columns.find(c=>c.name===mapped[i]);
        if(!l||!r||!compatible(l.type,r.type)) throw new Error("Incompatible join keys: "+key+" / "+mapped[i]);
        return "l."+field(key)+" = r."+id(r.name);
      });
      const group=(tableName:string,cols:string[])=>{
        const aliases=cols.map((c,i)=>id(c)+" AS k"+i).join(", ");
        return "SELECT "+aliases+", count(*) AS n FROM "+tableName+" GROUP BY "+cols.map((_,i)=>"k"+i).join(", ");
      };
      const stats=await conn.query(`WITH l AS (${group(source,leftKeys)}), r AS (${group(table(right.id),mapped)})
        SELECT coalesce(sum(l.n*r.n),0),coalesce(sum(l.n) FILTER(WHERE r.n IS NULL),0),coalesce(sum(r.n) FILTER(WHERE l.n IS NULL),0),
        coalesce(max(l.n),0),coalesce(max(r.n),0),count(*) FILTER(WHERE l.n>1 AND r.n>1) FROM l FULL JOIN r USING (${leftKeys.map((_,i)=>"k"+i).join(",")})`);
      const [matches,unleft,unright,maxl,maxr,many]=Array.from({length:6},(_,i)=>Number(stats.getChildAt(i)!.get(0)));
      const nullCount=async(rel:string,cols:string[])=>scalar(conn,"SELECT count(*) FROM "+rel+" WHERE "+cols.map(c=>id(c)+" IS NULL").join(" OR "));
      notes.push(`Matched pairs ${matches}; unmatched left/right ${unleft}/${unright}; maximum key multiplicity ${maxl}/${maxr}; null keys ${await nullCount(source,leftKeys)}/${await nullCount(table(right.id),mapped)}.`);
      if(step.join==="Lookup" && maxr>1) throw new Error("Lookup requires unique right keys. "+notes.at(-1));
      if(matches>5_000_000 || (many>0 && !step.allowGrowth)) throw new Error("Review possible row multiplication. "+notes.at(-1));
      const on=conditions.join(" AND "), rightSource=table(right.id);
      if(step.join==="Right anti")return `SELECT r.* FROM ${rightSource} r ANTI JOIN ${source} l ON ${on}`;
      if(step.join==="Left anti")return `SELECT l.* FROM ${source} l ANTI JOIN ${rightSource} r ON ${on}`;
      return `SELECT l.*, r.* FROM ${source} l ${step.join==="Lookup"?"LEFT":step.join.toUpperCase()} JOIN ${rightSource} r ON ${on}`;
    }
  }
}

// Compare the actual staged result with the same original projection, including
// numeric text. Never add unit prices together or display a partial sum as complete.
export interface CleaningImpact {
  rows: { name: string; before: string; after: string }[];
  warning?: string;
  currency?: string;
}

async function financialImpact(conn: Connection, root: Dataset, final: Dataset, source: string): Promise<CleaningImpact> {
  const names = root.columns.map(c => c.name).filter(name => final.columns.some(c => c.name === name));
  const matching = (pattern: RegExp) => names.filter(name => pattern.test(name.replaceAll("_", " ")));
  const quantity = matching(/^(quantity|qty|units sold)$/i);
  const price = matching(/^(unit price|price per unit|selling price)\b/i);
  const amounts = matching(/\b(amount|revenue|sales|expenses?|discount|profit|total cost)\b/i)
    .filter(n => !/date|channel|id\b|name|category|code|person|percent|rate|%|quantity|price/i.test(n));
  const measures: {name:string;fields:string[];aggregate?:"min"|"max"|"mismatch"}[] = amounts.map(name => ({name,fields:[name]}));
  const recorded = matching(/^(?:sales? amount|net sales|revenue|total sales)(?:$|[ (])/i);
  const discounts = matching(/^(discount|rebate)\b/i);
  if (quantity.length === 1 && price.length === 1) {
    measures.push({name:"Quantity × price",fields:[quantity[0],price[0]]});
    if (recorded.length===1 && discounts.length <= 1 && discounts.every(d=>/amount|INR|USD|GBP|EUR|JPY|CAD|AUD/i.test(d) && !/rate|%|percent/i.test(d))) {
      measures.push({name:"Sales formula mismatches",fields:[recorded[0],quantity[0],price[0],...discounts],aggregate:"mismatch"});
    }
  } else {
    for (const name of matching(/\b(price|unit cost|cost per unit)\b/i)) {
      measures.push({name:"Lowest "+name, fields:[name],aggregate:"min"},{name:"Highest "+name, fields:[name],aggregate:"max"});
    }
  }
  if (!measures.length) return { rows: [] };
  // Never add values from different currencies, even when the proposed fix only changes text.
  const fields = [...new Set(measures.flatMap(m => m.fields))];
  const units = new Set(fields.map(currencyInName).filter((code): code is string => Boolean(code)));
  const codes = root.columns.filter(c => /^currency$|\bcurrency\s*code\b/.test(words(c.name)));
  const blocked = { rows: [], warning: "Money totals are hidden. Check for mixed, missing or conflicting currencies." };
  if (codes.length > 1 || units.size > 1) return blocked;
  if (codes.length) {
    const code = `nullif(upper(trim(cast(${id(codes[0].name)} as varchar))), '')`;
    const result = await conn.query(`SELECT CASE WHEN count(${code})=count(*) AND count(distinct ${code})=1
      THEN min(${code}) END FROM ${table(root.id)}`);
    const unit = result.getChildAt(0)!.get(0);
    if (!unit || !/^[A-Z]{3}$/.test(unit)) return blocked;
    units.add(unit);
  }
  const textFields = root.columns.filter(c => fields.includes(c.name) && /VARCHAR|TEXT|STRING/i.test(c.type));
  if (textFields.length) {
    const markers = textFields.map(c => `regexp_extract(upper(${id(c.name)}), 'INR|USD|GBP|EUR|CAD|AUD|JPY|[$₹€£]')`);
    const result = await conn.query(`SELECT DISTINCT marker FROM (SELECT unnest([${markers.join(",")}]) AS marker FROM ${table(root.id)}) WHERE marker <> ''`);
    for (let i = 0; i < result.numRows; i++) {
      const code = currencyInName(result.getChildAt(0)!.get(i));
      if (code) units.add(code);
    }
  }
  if (units.size > 1) return blocked;
  const project = (data: Dataset, relation: string) => {
    const terms = measures.map(({fields,aggregate}) => {
      const values = fields.map(name => {
        const type = data.columns.find(c=>c.name===name)!.type;
        return /VARCHAR|TEXT|STRING/i.test(type) ? parsedNumber(id(name)) : `try_cast(${id(name)} AS DOUBLE)`;
      });
      if (aggregate==="mismatch") {
        const [recorded,qty,price,discount="0"] = values;
        const diff = `abs(${recorded} - (${qty} * ${price} - ${discount}))`;
        return `CASE WHEN count(${diff}) = count(*) THEN count(*) FILTER (WHERE ${diff} > 0.005) END`;
      }
      const expr = values.join(" * ");
      if (aggregate) return `${aggregate}(${expr})`;
      return `CASE WHEN count(${expr}) = count(*) THEN coalesce(sum(${expr}),0) END`;
    });
    return "SELECT " + terms.join(",") + " FROM " + relation;
  };
  const before = await conn.query(project(root,table(root.id)));
  const after = await conn.query(project(final,source));
  const rows = measures.map(({name},i) => {
    const format = (result:typeof before) => {
      const value = result.getChildAt(i)!.get(0);
      return value == null ? "incomplete" : Number(value).toLocaleString("en-US",{maximumFractionDigits: 4});
    };
    return { name, before: format(before), after: format(after) };
  });
  return { rows, currency: [...units][0] };
}

export async function runPipeline(root:Dataset, datasets:Dataset[], raw:unknown, materialize=false) {
  const steps=recipeSchema.parse(raw);
  await ensureTable(root);
  const db=await database(), conn=await db.connect();
  const path=crypto.randomUUID()+".parquet", notes:string[]=[],changes:number[]=[];
  try {
    let source=table(root.id), data=root;
    for(const [i,step] of steps.entries()){
      try {
        const sql=await compile(conn,data,source,step,datasets,notes,changes);
        source=id("stage_"+i);
        // Avoid re-evaluating all earlier conversions for every count and preview.
        const stage = (materialize || step.action === "Clean") && root.rowCount * root.columns.length <= 100_000 ? "TABLE" : "VIEW";
        await conn.query(`CREATE TEMP ${stage} ${source} AS ${sql}`);
        const schema=await conn.query("DESCRIBE "+source);
        const columns=Array.from({length:schema.numRows},(_,r)=>({name:String(schema.getChildAt(0)!.get(r)),type:String(schema.getChildAt(1)!.get(r))}));
        data={...data,columns};
      } catch(e){throw new Error("Step "+(i+1)+" ("+step.action+"): "+(e instanceof Error?e.message:String(e)));}
    }
    const count=await scalar(conn,"SELECT count(*) FROM "+source);
    const sample=await conn.query("SELECT COLUMNS(*)::VARCHAR FROM "+source+" LIMIT 25");
    const rows=Array.from({length:sample.numRows},(_,r)=>data.columns.map((_,c)=>sample.getChildAt(c)!.get(r) as string|null));
    let output: {dataset:Dataset;file:File}|undefined;
    if(materialize){
      await conn.query(`COPY (SELECT * FROM ${source}) TO ${literal(path)} (FORMAT PARQUET)`);
      const file=new File([new Uint8Array(await db.copyFileToBuffer(path))],path);
      const {dataset}=await inspectWithMeta(file,undefined,undefined,true);
      output={file,dataset};
    }
    const impact = !materialize && steps.every(s=>s.action==="Clean")
      ? await financialImpact(conn,root,data,source) : { rows: [] };
    return {columns:data.columns.map(c=>c.name),rows,count,notes,changes,output,impact};
  } finally {try { if(materialize)await db.dropFile(path).catch(()=>{}); } finally {await conn.close();} }
}
