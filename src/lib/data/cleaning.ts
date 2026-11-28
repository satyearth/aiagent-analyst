import type { Dataset } from "./catalog";
import { database, ensureTable, identifier, literal, table } from "./engine";

import { castTypes, type Step } from "./cleaning-options";
export type { Operation, Step } from "./cleaning-options";
const numeric = /^(U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|FLOAT|DOUBLE|DECIMAL)/;
const trimmed = (col: string) => `regexp_replace(${col}, '^\\s+|\\s+$', '', 'g')`;
const missing = (col: string, type: string) => type === "VARCHAR" ? `(${col} IS NULL OR ${trimmed(col)} = '')` : `${col} IS NULL`;

export async function profile(data: Dataset) {
  await ensureTable(data);
  const conn = await (await database()).connect();
  const source = table(data.id);
  try {
    const distinct = await conn.query(`SELECT count(*) FROM (SELECT DISTINCT * FROM ${source})`);
    const duplicates = data.rowCount - Number(distinct.getChildAt(0)!.get(0));
    const columns = [];
    for (const {name,type} of data.columns) {
      const col = identifier(name);
      const text = type === "VARCHAR";
      const number = numeric.test(type);
      const present = `NOT (${missing(col,type)})`;
      const count = (condition: string) => `count(*) FILTER (WHERE ${condition})`;
      const formats = ["DOUBLE","DATE","BOOLEAN"];
      const matches = formats.map(t => text ? count(`${present} AND try_cast(${col} AS ${t}) IS NOT NULL`) : "0");
      const bounds = number ? ` CROSS JOIN (SELECT quantile_cont(${col}::DOUBLE,0.25) q1, quantile_cont(${col}::DOUBLE,0.75) q3 FROM ${source}) bounds` : "";
      // Qualify source fields so headers named q1/q3 cannot shadow the IQR bounds.
      const qualified = "src." + col;
      const result = await conn.query(`SELECT ${count(missing(qualified,type))}, count(DISTINCT ${qualified}),
        ${text ? count(`${qualified} <> ${trimmed(qualified)}`) : "0"}, ${matches.join(",")},
        ${number ? count(`${qualified}::DOUBLE < bounds.q1-1.5*(bounds.q3-bounds.q1) OR ${qualified}::DOUBLE > bounds.q3+1.5*(bounds.q3-bounds.q1)`) : "0"}
        FROM ${source} src${bounds}`);
      const [absent, unique, whitespace, nums, dates, bools, extremes] = Array.from({length:7},(_,i)=>Number(result.getChildAt(i)!.get(0)));
      const populated = data.rowCount - absent;
      const counts = [nums,dates,bools];
      const most = Math.max(...counts);
      const inconsistent = most > populated/2 ? populated-most : 0;
      columns.push({name,type,absent,unique,whitespace,outliers:extremes,inconsistent,expected: formats[counts.indexOf(most)]});
    }
    const checks = data.rowCount * (data.columns.length * 4 + 1);
    const issues = columns.reduce((sum,c) => sum+c.absent+c.whitespace+c.inconsistent+c.outliers,duplicates);
    return {duplicates, columns, score: checks ? Math.round(100*(1-issues/checks)) : null};
  } finally { await conn.close(); }
}

function plan(data: Dataset, step: Step) {
  const source = table(data.id);
  const column = data.columns.find(c => c.name === step.column);
  if (!column) throw new Error("Choose a column.");
  const col = identifier(column.name);
  const absent = missing(col,column.type);
  const value = literal(step.value);
  let expression = col;
  let condition = "true";
  let alias = col;
  let projection = "*";
  let where = "";
  switch (step.op) {
    case "Remove duplicates": projection = "DISTINCT *"; break;
    case "Drop missing rows": condition = absent; where = " WHERE NOT (" + absent + ")"; break;
    case "Fill missing values": condition = absent; expression = `CASE WHEN ${absent} THEN CAST(${value} AS ${column.type}) ELSE ${col} END`; break;
    case "Trim whitespace": expression = trimmed(col); break;
    case "Uppercase": expression = `upper(${col})`; break;
    case "Lowercase": expression = `lower(${col})`; break;
    case "Replace value": expression = `CASE WHEN CAST(${col} AS VARCHAR) = ${value} THEN CAST(${literal(step.replacement)} AS ${column.type}) ELSE ${col} END`; break;
    case "Convert type":
      if (!castTypes.includes(step.value)) throw new Error("Choose a supported data type.");
      expression = `CAST(${col} AS ${step.value})`; break;
    case "Rename column":
      if (!step.value.trim() || data.columns.some(c => c.name !== column.name && c.name.toLowerCase() === step.value.trim().toLowerCase())) throw new Error("Enter a unique column name.");
      alias = identifier(step.value.trim()); break;
    case "Remove column":
      if (data.columns.length === 1) throw new Error("Keep at least one column.");
      break;
  }
  if (["Trim whitespace","Uppercase","Lowercase"].includes(step.op) && column.type !== "VARCHAR") throw new Error("Choose a text column.");
  if (!["Drop missing rows","Remove duplicates"].includes(step.op)) {
    projection = data.columns.flatMap(c => c.name !== column.name ? [identifier(c.name)] :
      step.op === "Remove column" ? [] : [expression + " AS " + alias]).join(", ");
    if (expression !== col && step.op !== "Convert type") condition = `(${col}) IS DISTINCT FROM (${expression})`;
  }
  return { sql: `SELECT ${projection} FROM ${source}${where}`, condition, col, expression, source };
}
export async function review(data: Dataset, step: Step) {
  await ensureTable(data);
  const {sql,condition,col,expression,source} = plan(data,step);
  const conn = await (await database()).connect();
  try {
    if (step.op === "Convert type") {
      const invalid = await conn.query(`SELECT count(*) FROM ${source} WHERE ${col} IS NOT NULL AND try_cast(${col} AS ${step.value}) IS NULL`);
      const count = Number(invalid.getChildAt(0)!.get(0));
      if (count) throw new Error(`${count} values cannot convert to ${step.value}.`);
    }
    const dedup = step.op === "Remove duplicates";
    const affectedQuery = dedup ? `SELECT ${data.rowCount}-count(*) FROM (${sql})` : `SELECT count(*) FROM ${source} WHERE ${condition}`;
    const affected = Number((await conn.query(affectedQuery)).getChildAt(0)!.get(0));
    const removal = step.op === "Drop missing rows" || step.op === "Remove column";
    const examples = dedup ? `SELECT CAST(src AS VARCHAR), CAST(count(*) AS VARCHAR) || ' copies → 1' FROM ${source} src GROUP BY ALL HAVING count(*)>1` :
      `SELECT CAST(${col} AS VARCHAR), ${removal ? "'Removed'" : `CAST(${expression} AS VARCHAR)`} FROM ${source} WHERE ${condition}`;
    const rows = await conn.query(examples+" LIMIT 8");
    return {affected, rows: Array.from({length:rows.numRows},(_,i)=>[0,1].map(j=>String(rows.getChildAt(j)!.get(i) ?? "NULL"))),sql};
  } finally { await conn.close(); }
}
export async function snapshot(data: Dataset, step: Step) {
  await ensureTable(data);
  const db = await database();
  const conn = await db.connect();
  const path = crypto.randomUUID()+".parquet";
  try {
    await conn.query(`COPY (${plan(data,step).sql}) TO ${literal(path)} (FORMAT PARQUET)`);
    const bytes = await db.copyFileToBuffer(path);
    return new File([new Uint8Array(bytes)],path);
  } finally { try { await db.dropFile(path); } finally { await conn.close(); } }
}
