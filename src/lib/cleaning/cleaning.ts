import { z } from "zod";
import type { Dataset } from "@/lib/storage/catalog";
import { database, ensureTable, identifier, literal, safeType, table } from "@/lib/database/engine";
import { castTypes, type Step } from "@/lib/cleaning/cleaning-options";

const typedReplacement = (raw: string, colType: string) => {
  const target = safeType(colType);
  if (/VARCHAR|TEXT|STRING|CHAR/i.test(target)) return literal(raw);
  if (raw === "") return `CAST(NULL AS ${target})`;
  return `CAST(${literal(raw)} AS ${target})`;
};

export type { Operation, Step } from "@/lib/cleaning/cleaning-options";
const numeric = /^(U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|FLOAT|DOUBLE|DECIMAL)/;
const trimmed = (col: string) => `regexp_replace(${col}, '^\\s+|\\s+$', '', 'g')`;
// Keep words separated when tabs or line breaks are normalized. Preserve
// joiners used by emoji and non-Latin scripts.
export const normalizeSpacing = (col: string) =>
  `trim(regexp_replace(regexp_replace(${col}, '[\\x{200B}\\x{FEFF}]', '', 'g'), '[\\s\\x{00A0}]+', ' ', 'g'))`;
const missing = (col: string, type: string) => type === "VARCHAR" ? `(${col} IS NULL OR ${trimmed(col)} = '')` : `${col} IS NULL`;

/** Parse only complete, unambiguous values. Shared by review, impact and execution. */
export function parsedNumber(col: string, percent = false, decimalComma = false) {
  const text = `upper(trim(CAST(${col} AS VARCHAR)))`;
  const currency = "(?:INR|USD|EUR|GBP|CAD|AUD|JPY|[$₹€£])";
  const digits = decimalComma
    ? "(?:[0-9]+|[0-9]{1,3}(?:[.][0-9]{3})+)(?:,[0-9]+)?"
    : "(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3})(?:[.][0-9]+)?";
  const pattern = percent ? `[-+]?${digits} *%` : `(?:${currency} *)?[-+]?${digits}|[-+]?${digits} *${currency}`;
  const stripped = `regexp_replace(${text}, '[^0-9.,+-]', '', 'g')`;
  const value = decimalComma ? `replace(replace(${stripped}, '.', ''), ',', '.')` : `replace(${stripped}, ',', '')`;
  return `CASE WHEN regexp_full_match(${text}, '${pattern}') AND length(regexp_replace(${value}, '[^0-9]', '', 'g')) <= 15 THEN try_cast(${value} AS DOUBLE)${percent ? " / 100.0" : ""} END`;
}

export function parsedDate(col: string) {
  const text = `replace(trim(CAST(${col} AS VARCHAR)), '/', '-')`;
  const parse = (fmt: string) => `try_strptime(${text}, '${fmt}')::DATE`;
  const day = parse("%d-%m-%Y"), month = parse("%m-%d-%Y");
  return `CASE WHEN regexp_matches(${text}, '[0-9]{4}') AND (${day} IS NULL OR ${month} IS NULL OR ${day} = ${month})
    THEN coalesce(${["%Y-%m-%d","%d %b %Y","%d %B %Y","%b %d, %Y","%B %d, %Y","%d-%b-%Y"].map(parse).join(",")}, ${day}, ${month}) END`;
}

export async function profile(data: Dataset) {
  await ensureTable(data);
  const conn = await (await database()).connect();
  const source = table(data.id);
  try {
    const distinct = await conn.query(`SELECT count(*) FROM (SELECT DISTINCT * FROM ${source})`);
    const duplicates = data.rowCount - Number(distinct.getChildAt(0)!.get(0));
    const columns = [];
    for (const { name, type } of data.columns) {
      const col = identifier(name);
      const text = type === "VARCHAR";
      const number = numeric.test(type);
      const present = `NOT (${missing(col, type)})`;
      const count = (condition: string) => `count(*) FILTER (WHERE ${condition})`;
      const formats = ["DOUBLE", "DATE", "BOOLEAN"];
      const matches = formats.map(t => text ? count(`${present} AND try_cast(${col} AS ${t}) IS NOT NULL`) : "0");
      const bounds = number ? ` CROSS JOIN (SELECT quantile_cont(${col}::DOUBLE,0.25) q1, quantile_cont(${col}::DOUBLE,0.75) q3 FROM ${source}) bounds` : "";
      const qualified = "src." + col;
      const result = await conn.query(`SELECT ${count(missing(qualified, type))}, count(DISTINCT ${qualified}),
        ${text ? count(`${qualified} <> ${trimmed(qualified)}`) : "0"}, ${matches.join(",")},
        ${number ? count(`${qualified}::DOUBLE < bounds.q1-1.5*(bounds.q3-bounds.q1) OR ${qualified}::DOUBLE > bounds.q3+1.5*(bounds.q3-bounds.q1)`) : "0"}
        FROM ${source} src${bounds}`);
      const [absent, unique, whitespace, nums, dates, bools, extremes] = Array.from({ length: 7 }, (_, i) => Number(result.getChildAt(i)!.get(0)));
      const populated = data.rowCount - absent;
      const counts = [nums, dates, bools];
      const most = Math.max(...counts);
      const inconsistent = most > populated / 2 ? populated - most : 0;
      columns.push({ name, type, absent, unique, whitespace, outliers: extremes, inconsistent, expected: formats[counts.indexOf(most)] });
    }
    const checks = data.rowCount * (data.columns.length * 4 + 1);
    const issues = columns.reduce((sum, c) => sum + c.absent + c.whitespace + c.inconsistent + c.outliers, duplicates);
    return { duplicates, columns, score: checks ? Math.round(100 * (1 - issues / checks)) : null };
  } finally { await conn.close(); }
}

function fuzzyRows(data:Dataset,source=table(data.id)){
  let key="__analyst_record";
  while(data.columns.some(c=>c.name.toLowerCase()===key))key+="_";
  const hasRowId=data.columns.some(c=>c.name.toLowerCase()==="rowid");
  const order=source===table(data.id)&&!hasRowId
    ?"rowid"
    :data.columns.map(c=>identifier(c.name)).join(", ");
  return {key,sql:`SELECT *,row_number() OVER (ORDER BY ${order}) AS ${identifier(key)} FROM ${source}`};
}
export async function fuzzyCandidates(data:Dataset, field:string, threshold:number){
  if(!Number.isFinite(threshold)||threshold<=0||threshold>1)throw new Error("Choose a similarity above 0 and at most 1.");
  const c=data.columns.find(c=>c.name===field&&c.type==="VARCHAR");if(!c)throw new Error("Choose a text field.");
  await ensureTable(data);const conn=await (await database()).connect();
  const {key,sql}=fuzzyRows(data),k=identifier(key),col=identifier(c.name);
  try{
    const result=await conn.query(`WITH s AS (SELECT ${k} n,lower(trim(${col})) v FROM (${sql}) WHERE ${k}<=400 AND trim(${col})<>'')
      SELECT a.n,a.v,b.n,b.v,jaro_winkler_similarity(a.v,b.v) FROM s a JOIN s b ON a.n<b.n WHERE jaro_winkler_similarity(a.v,b.v)>=${threshold} ORDER BY 5 DESC,1,3 LIMIT 100`);
    return Array.from({length:result.numRows},(_,i)=>({a:Number(result.getChildAt(0)!.get(i)),left:String(result.getChildAt(1)!.get(i)),b:Number(result.getChildAt(2)!.get(i)),right:String(result.getChildAt(3)!.get(i)),score:Number(result.getChildAt(4)!.get(i))}));
  }finally{await conn.close();}
}

export function cleaningPlan(data: Dataset, step: Step, relation = table(data.id)) {
  let source = relation;
  const column = data.columns.find(c => c.name === step.column);
  if (!column) throw new Error("Choose a column.");
  const col = identifier(column.name);
  const absent = missing(col, column.type);
  const value = literal(step.value);
  let expression = col;
  let condition = "true";
  let alias = col;
  let projection = "*";
  let where = "";
  let suffix = "";

  switch (step.op) {
    case "Remove duplicates":
      projection = "DISTINCT *";
      break;
    case "Deduplicate by columns": {
      const keys = (step.keys?.length ? step.keys : [column.name]).map(k => {
        if (!data.columns.some(c => c.name === k)) throw new Error("Choose valid key columns.");
        return identifier(k);
      });
      suffix = ` QUALIFY row_number() OVER (PARTITION BY ${keys.join(", ")}) = 1`;
      break;
    }
    case "Drop blank rows": {
      const anyPopulated = data.columns
        .map(c => `NOT (${missing(identifier(c.name), c.type)})`)
        .join(" OR ");
      condition = anyPopulated ? `NOT (${anyPopulated})` : "false";
      where = anyPopulated ? ` WHERE (${anyPopulated})` : "";
      break;
    }
    case "Drop missing rows":
      condition = absent;
      where = " WHERE NOT (" + absent + ")";
      break;
    case "Fill missing values":
      condition = absent;
      expression = `CASE WHEN ${absent} THEN ${typedReplacement(step.value, column.type)} ELSE ${col} END`;
      break;
    case "Fuzzy duplicate merge": {
      if(column.type !== "VARCHAR") throw new Error("Choose a text field for fuzzy matching.");
      const threshold = step.threshold ?? 0.9;
      if(!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) throw new Error("Similarity must be between 0 and 1.");
      const anchor = Number(step.selectedRow);
      if(!Number.isSafeInteger(anchor) || anchor < 1 || anchor > 400) throw new Error("Select a record in the 400-row candidate sample.");
      const numbered = fuzzyRows(data,source);
      const rid = identifier(numbered.key), target = literal(String(anchor));
      const candidates = `SELECT * FROM numbered WHERE ${rid} <= 400 AND trim(${col}) <> '' AND jaro_winkler_similarity(lower(trim(${col})), (SELECT lower(trim(${col})) FROM numbered WHERE ${rid}=${target}::INT)) >= ${threshold}`;
      const method=step.duplicateAction??"keep first";
      const winner=method==="keep first"?`min(${rid})`:method==="keep last"?`max(${rid})`:target+"::INT";
      const chosen=method==="keep first"||method==="keep last" ? `(SELECT ${winner} FROM candidates)` : target+"::INT";
      const remove=method==="remove selected"?`${rid}=${target}::INT`:`${rid} <> ${chosen}`;
      const withRows=`WITH numbered AS (${numbered.sql}), candidates AS (${candidates})`;
      const marked=`${rid} IN (SELECT ${rid} FROM candidates) AND (SELECT count(*) FROM candidates)>1`;
      const exprs=data.columns.map(c=>{
        const n=identifier(c.name);
        return method==="merge" ? `CASE WHEN ${rid}=${chosen} THEN coalesce(${n},(SELECT first(${n} ORDER BY ${rid}) FROM candidates WHERE ${n} IS NOT NULL)) ELSE ${n} END AS ${n}` : n;
      });
      const sql=`${withRows} SELECT ${exprs.join(", ")} FROM numbered WHERE NOT (${marked} AND ${remove}) ORDER BY ${rid}`;
      return {sql,source,col,expression,colName:column.name,condition:"true",dedup:true,
        examples:`${withRows} SELECT CAST(${rid} AS VARCHAR)||': '||CAST(${col} AS VARCHAR), CASE WHEN ${remove} THEN 'Remove' ELSE 'Retain' END FROM candidates ORDER BY ${rid}`};
    }
    case "Fill missing (mean)":
    case "Fill missing (median)":
    case "Fill missing (mode)": {
      const agg = step.op === "Fill missing (mean)" ? "avg" : step.op === "Fill missing (median)" ? "median" : "mode";
      if (agg !== "mode" && !numeric.test(column.type)) throw new Error("Choose a numeric column.");
      const valFilter = agg !== "mode" ? `NOT (${absent}) AND isfinite(try_cast(${col} AS DOUBLE))` : `NOT (${absent})`;
      const fillExpr = agg !== "mode"
        ? `(SELECT CASE WHEN isfinite(CAST(${agg}(${col}) AS DOUBLE)) THEN ${agg}(${col}) END FROM ${source} WHERE ${valFilter})`
        : `(SELECT ${agg}(${col} ORDER BY ${col}) FROM ${source} WHERE ${valFilter})`;
      expression = `CASE WHEN ${absent} THEN ${fillExpr} ELSE ${col} END`;
      break;
    }
    case "Forward fill":
    case "Backward fill": {
      const order = data.columns.find(c => c.name === step.orderBy);
      if (!order) throw new Error("Choose an explicit ordering column.");
      const forward = step.op === "Forward fill";
      let filled = "__analyst_fill";
      while (data.columns.some(c => c.name.toLowerCase() === filled)) filled += "_";
      const sort = [order, ...data.columns.filter(c => c !== order && c !== column)].map(c => identifier(c.name)).join(", ");
      const frame = forward ? "UNBOUNDED PRECEDING AND CURRENT ROW" : "CURRENT ROW AND UNBOUNDED FOLLOWING";
      source = `(SELECT *, ${forward ? "last_value" : "first_value"}(CASE WHEN ${absent} THEN NULL ELSE ${col} END IGNORE NULLS) OVER (ORDER BY ${sort} ROWS BETWEEN ${frame}) AS ${identifier(filled)} FROM ${source}) filled_rows`;
      expression = identifier(filled);
      break;
    }
    case "Conditional replacement": {
      const when = data.columns.find(c => c.name === step.orderBy);
      if (!when) throw new Error("Choose the condition column.");
      expression = `CASE WHEN CAST(${identifier(when.name)} AS VARCHAR) = ${value} THEN ${typedReplacement(step.replacement, column.type)} ELSE ${col} END`;
      break;
    }
    case "Remove unwanted characters":
    case "Regex replace":
      if (!step.value) throw new Error("Enter a pattern or characters to remove.");
      expression = step.op === "Regex replace" ? `regexp_replace(${col}, ${value}, ${literal(step.replacement)}, 'g')` : `translate(${col}, ${value}, '')`;
      break;
    case "Standardize categories":
      if (step.value) {
        const parsed = z.array(z.string()).safeParse((() => { try { return JSON.parse(step.value); } catch { return null; } })());
        if (!parsed.success) throw new Error("Enter a valid list of category labels.");
        const targets = parsed.data;
        const cases = targets.map(label => `WHEN lower(${literal(label)}) THEN ${literal(label)}`);
        expression = cases.length ? `CASE lower(${trimmed(col)}) ${cases.join(" ")} ELSE ${col} END` : col;
        break;
      }
      expression = `lower(regexp_replace(trim(${col}), '\\s+', ' ', 'g'))`;
      break;
    case "Normalize number":
    case "Normalize percentage":
    case "Normalize currency": {
      const parsed = parsedNumber(col, step.op === "Normalize percentage", step.locale === "decimal-comma");
      expression = `CASE WHEN ${absent} THEN NULL ELSE coalesce(${parsed}, error('Review ambiguous or invalid numeric text before converting.')) END`;
      break;
    }
    case "Standardize date": {
      if (/^(DATE|TIMESTAMP)/.test(column.type)) { expression = `CAST(${col} AS DATE)`; break; }
      if (!step.value) throw new Error("Enter a date format such as %d/%m/%Y.");
      expression = step.value === "auto"
        ? `CASE WHEN ${absent} THEN NULL ELSE coalesce(${parsedDate(col)}, error('Choose an explicit date format for ambiguous or invalid dates.')) END`
        : `CASE WHEN ${absent} THEN NULL ELSE strptime(CAST(${col} AS VARCHAR), ${value})::DATE END`;
      break;
    }
    case "Mask column":
      expression = `CASE WHEN ${col} IS NOT NULL THEN '***' END`;
      break;
    case "Partial mask":
      expression = `CASE WHEN ${col} IS NOT NULL THEN repeat('*', greatest(1,length(CAST(${col} AS VARCHAR))-4)) || CASE WHEN length(CAST(${col} AS VARCHAR)) > 4 THEN right(CAST(${col} AS VARCHAR),4) ELSE '' END END`;
      break;
    case "Pseudonymize":
      if (!step.value) throw new Error("Enter a private salt.");
      expression = `sha256(${value} || ':' || CAST(${col} AS VARCHAR))`;
      break;
    case "Trim whitespace":
      expression = trimmed(col);
      break;
    case "Normalize spaces":
      expression = normalizeSpacing(col);
      break;
    case "Strip invisible characters":
      expression = `regexp_replace(regexp_replace(CAST(${col} AS VARCHAR), '[\\x00-\\x1F\\x7F\\u200B-\\u200D\\uFEFF]', '', 'g'), '^\\s+|\\s+$', '', 'g')`;
      break;
    case "Clear formula errors":
      condition = `regexp_matches(upper(trim(CAST(${col} AS VARCHAR))), '^#(N/A|REF!|VALUE!|NAME\\?|DIV/0!|NUM!|NULL!|SPILL!|CALC!)$')`;
      expression = `CASE WHEN ${condition} THEN NULL ELSE ${col} END`;
      break;
    case "Uppercase":
      expression = `upper(${col})`;
      break;
    case "Lowercase":
      expression = `lower(${col})`;
      break;
    case "Title case":
      expression = `list_aggr(list_transform(string_split(lower(${trimmed(col)}), ' '), w -> CASE WHEN length(w) > 0 THEN upper(w[1]) || w[2:] ELSE '' END), 'string_agg', ' ')`;
      break;
    case "Replace value":
      expression = `CASE WHEN CAST(${col} AS VARCHAR) = ${value} THEN ${typedReplacement(step.replacement, column.type)} ELSE ${col} END`;
      break;
    case "Split column": {
      if (!step.value) throw new Error("Enter a delimiter to split on.");
      const n1 = column.name + "_1";
      const n2 = column.name + "_2";
      const others = data.columns.filter(c => c.name !== column.name).map(c => c.name.toLowerCase());
      if (others.includes(n1.toLowerCase()) || others.includes(n2.toLowerCase())) {
        throw new Error(`Split column names "${n1}" and "${n2}" conflict with existing columns.`);
      }
      const p1 = identifier(n1);
      const p2 = identifier(n2);
      const pos = `strpos(CAST(${col} AS VARCHAR), ${value})`;
      const rest = `CASE WHEN ${pos} > 0 THEN substr(CAST(${col} AS VARCHAR), ${pos} + length(${value})) ELSE '' END`;
      projection = data.columns.flatMap(c => c.name !== column.name ? [identifier(c.name)] :
        [`split_part(CAST(${col} AS VARCHAR), ${value}, 1) AS ${p1}`, `${rest} AS ${p2}`]).join(", ");
      condition = `${col} IS NOT NULL`;
      return { sql: `SELECT ${projection} FROM ${source}`, condition, col, expression: `split_part(CAST(${col} AS VARCHAR), ${value}, 1)`, source, dedup: false };
    }
    case "Merge columns": {
      const second = data.columns.find(c => c.name === step.replacement);
      if (!second) throw new Error("Choose a second column to merge.");
      const rawMerged = `${column.name}_${second.name}`;
      if (data.columns.some(c => c.name.toLowerCase() === rawMerged.toLowerCase())) {
        throw new Error(`Merged column name "${rawMerged}" already exists.`);
      }
      const mergedName = identifier(rawMerged);
      const expr = `concat_ws(${value}, CAST(${col} AS VARCHAR), CAST(${identifier(second.name)} AS VARCHAR))`;
      projection = data.columns.map(c => identifier(c.name)).join(", ") + `, ${expr} AS ${mergedName}`;
      return { sql: `SELECT ${projection} FROM ${source}`, condition: "true", col, expression: expr, source, dedup: false };
    }
    case "Inspect outliers":
    case "Replace outliers":
    case "Remove outliers (IQR)":
    case "Cap outliers (IQR)": {
      if (!numeric.test(column.type)) throw new Error("Choose a numeric column.");
      const z = step.method === "zscore";
      const k = step.threshold ?? (z ? 3 : 1.5);
      if (!Number.isFinite(k) || k <= 0) throw new Error("Enter a positive threshold.");
      const finiteCol = `CASE WHEN isfinite(CAST(${col} AS DOUBLE)) THEN CAST(${col} AS DOUBLE) END`;
      const stat = (fn: string) => `(SELECT ${fn} FROM ${source})`;
      const low = z ? stat(`avg(${finiteCol})`) : stat(`quantile_cont(${finiteCol}, 0.25)`);
      const high = z ? low : stat(`quantile_cont(${finiteCol}, 0.75)`);
      const spread = z ? stat(`stddev_samp(${finiteCol})`) : `(${high} - ${low})`;
      const lo = `(${low} - ${k} * ${spread})`, hi = `(${high} + ${k} * ${spread})`;
      const validBounds = `(${spread} > 0 AND isfinite(${spread}) AND isfinite(${low}) AND isfinite(${high}))`;
      condition = `(${validBounds} AND isfinite(CAST(${col} AS DOUBLE)) AND (${col} < ${lo} OR ${col} > ${hi})) IS TRUE`;
      if (step.op === "Remove outliers (IQR)") where = ` WHERE NOT (${condition})`;
      if (step.op === "Cap outliers (IQR)") expression = `CASE WHEN ${validBounds} AND isfinite(CAST(${col} AS DOUBLE)) AND ${col} < ${lo} THEN ${lo} WHEN ${validBounds} AND isfinite(CAST(${col} AS DOUBLE)) AND ${col} > ${hi} THEN ${hi} ELSE ${col} END`;
      if (step.op === "Replace outliers") expression = `CASE WHEN ${condition} THEN ${typedReplacement(step.replacement, column.type)} ELSE ${col} END`;
      break;
    }
    case "Convert type":
      if (!castTypes.includes(step.value)) throw new Error("Choose a supported data type.");
      expression = `CAST(${col} AS ${safeType(step.value)})`;
      break;
    case "Rename column":
      if (!step.value.trim() || data.columns.some(c => c.name !== column.name && c.name.toLowerCase() === step.value.trim().toLowerCase())) throw new Error("Enter a unique column name.");
      alias = identifier(step.value.trim());
      break;
    case "Remove column":
      if (data.columns.length === 1) throw new Error("Keep at least one column.");
      break;
  }

  if (["Trim whitespace", "Normalize spaces", "Strip invisible characters", "Clear formula errors", "Uppercase", "Lowercase", "Title case"].includes(step.op) && column.type !== "VARCHAR") {
    throw new Error("Choose a text column.");
  }
  if (!["Drop blank rows", "Drop missing rows", "Remove duplicates", "Deduplicate by columns", "Remove outliers (IQR)"].includes(step.op)) {
    projection = data.columns.flatMap(c => c.name !== column.name ? [identifier(c.name)] :
      step.op === "Remove column" ? [] : [expression + " AS " + alias]).join(", ");
    if (step.op.startsWith("Fill missing (")) condition = `${absent} AND (${expression}) IS NOT NULL`;
    else if (["Normalize number", "Normalize currency", "Normalize percentage"].includes(step.op)) {
      condition = `try_cast(${col} AS DOUBLE) IS DISTINCT FROM (${expression})`;
    }
    else if (expression !== col && !["Convert type", "Cap outliers (IQR)"].includes(step.op)) {
      condition = `CAST(${col} AS VARCHAR) IS DISTINCT FROM CAST(${expression} AS VARCHAR)`;
    }
  }
  const dedup = step.op === "Remove duplicates" || step.op === "Deduplicate by columns";
  return { sql: `SELECT ${projection} FROM ${source}${where}${suffix}`, condition, col, expression, source, dedup };
}

export async function review(data: Dataset, step: Step) {
  await ensureTable(data);
  const { sql, condition, col, expression, source, dedup, examples: customExamples } = cleaningPlan(data, step);
  const conn = await (await database()).connect();
  try {
    if (step.op === "Convert type") {
      const targetType = safeType(step.value);
      const invalid = await conn.query(`SELECT count(*) FROM ${source} WHERE ${col} IS NOT NULL AND try_cast(${col} AS ${targetType}) IS NULL`);
      const count = Number(invalid.getChildAt(0)!.get(0));
      if (count) throw new Error(`${count} values cannot convert to ${targetType}.`);
    }
    const affectedQuery = step.op === "Rename column"
      ? "SELECT 0"
      : dedup
        ? `SELECT ${data.rowCount}-count(*) FROM (${sql})`
        : `SELECT count(*) FROM ${source} WHERE ${condition}`;
    const affected = Number((await conn.query(affectedQuery)).getChildAt(0)!.get(0));
    const removal = step.op === "Drop missing rows" || step.op === "Drop blank rows" || step.op === "Remove column" || step.op === "Remove outliers (IQR)";
    const dedupExamples = step.op === "Deduplicate by columns"
      ? (() => {
          const keyCols = step.keys?.length ? step.keys : [step.column];
          const labelExpr = `concat_ws(' | ', ${keyCols.map(k => `coalesce(CAST(${identifier(k)} AS VARCHAR), 'NULL')`).join(", ")})`;
          return `SELECT ${labelExpr}, CAST(count(*) AS VARCHAR) || ' copies → 1' FROM ${source} src GROUP BY ${keyCols.map(identifier).join(", ")} HAVING count(*)>1`;
        })()
      : `SELECT CAST(src AS VARCHAR), CAST(count(*) AS VARCHAR) || ' copies → 1' FROM ${source} src GROUP BY 1 HAVING count(*)>1`;
    const examples = customExamples ?? (step.op === "Rename column"
      ? `SELECT ${literal(step.column)}, ${literal(step.value.trim())}`
      : dedup
        ? dedupExamples
        : `SELECT CAST(${col} AS VARCHAR), ${removal ? "'Removed'" : `CAST(${expression} AS VARCHAR)`} FROM ${source} WHERE ${condition}`);
    const rows = await conn.query(examples + " LIMIT 8");
    const expected = Number((await conn.query(`SELECT count(*) FROM (${sql})`)).getChildAt(0)!.get(0));
    return { affected, expected, rows: Array.from({ length: rows.numRows }, (_, i) => [0, 1].map(j => String(rows.getChildAt(j)!.get(i) ?? "NULL"))), sql };
  } finally { await conn.close(); }
}

export async function snapshot(data: Dataset, step: Step) {
  await ensureTable(data);
  const db = await database();
  const conn = await db.connect();
  const path = crypto.randomUUID() + ".parquet";
  try {
    await conn.query(`COPY (${cleaningPlan(data, step).sql}) TO ${literal(path)} (FORMAT PARQUET)`);
    const bytes = await db.copyFileToBuffer(path);
    return new File([new Uint8Array(bytes)], path);
  } finally { try { await db.dropFile(path); } finally { await conn.close(); } }
}
