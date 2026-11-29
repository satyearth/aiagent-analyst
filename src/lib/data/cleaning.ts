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

function plan(data: Dataset, step: Step) {
  const source = table(data.id);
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
    case "Drop missing rows":
      condition = absent;
      where = " WHERE NOT (" + absent + ")";
      break;
    case "Fill missing values":
      condition = absent;
      expression = `CASE WHEN ${absent} THEN CAST(${value} AS ${column.type}) ELSE ${col} END`;
      break;
    case "Trim whitespace":
      expression = trimmed(col);
      break;
    case "Normalize spaces":
      expression = `regexp_replace(${trimmed(col)}, '\\s+', ' ', 'g')`;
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
      expression = `CASE WHEN CAST(${col} AS VARCHAR) = ${value} THEN CAST(${literal(step.replacement)} AS ${column.type}) ELSE ${col} END`;
      break;
    case "Split column": {
      if (!step.value) throw new Error("Enter a delimiter to split on.");
      const p1 = identifier(column.name + "_1");
      const p2 = identifier(column.name + "_2");
      projection = data.columns.flatMap(c => c.name !== column.name ? [identifier(c.name)] :
        [`split_part(CAST(${col} AS VARCHAR), ${value}, 1) AS ${p1}`, `split_part(CAST(${col} AS VARCHAR), ${value}, 2) AS ${p2}`]).join(", ");
      condition = `${col} IS NOT NULL`;
      return { sql: `SELECT ${projection} FROM ${source}`, condition, col, expression: `split_part(CAST(${col} AS VARCHAR), ${value}, 1)`, source, dedup: false };
    }
    case "Merge columns": {
      const second = data.columns.find(c => c.name === step.replacement);
      if (!second) throw new Error("Choose a second column to merge.");
      const mergedName = identifier(`${column.name}_${second.name}`);
      const expr = `concat_ws(${value}, CAST(${col} AS VARCHAR), CAST(${identifier(second.name)} AS VARCHAR))`;
      projection = data.columns.map(c => identifier(c.name)).join(", ") + `, ${expr} AS ${mergedName}`;
      return { sql: `SELECT ${projection} FROM ${source}`, condition: "true", col, expression: expr, source, dedup: false };
    }
    case "Cap outliers (IQR)": {
      if (!numeric.test(column.type)) throw new Error("Choose a numeric column.");
      const q1 = `(SELECT quantile_cont(${col}::DOUBLE, 0.25) FROM ${source})`;
      const q3 = `(SELECT quantile_cont(${col}::DOUBLE, 0.75) FROM ${source})`;
      const iqr = `(${q3} - ${q1})`;
      const lo = `(${q1} - 1.5 * ${iqr})`;
      const hi = `(${q3} + 1.5 * ${iqr})`;
      expression = `CASE WHEN ${col}::DOUBLE < ${lo} THEN CAST(${lo} AS ${column.type}) WHEN ${col}::DOUBLE > ${hi} THEN CAST(${hi} AS ${column.type}) ELSE ${col} END`;
      condition = `${col}::DOUBLE < ${lo} OR ${col}::DOUBLE > ${hi}`;
      break;
    }
    case "Remove outliers (IQR)": {
      if (!numeric.test(column.type)) throw new Error("Choose a numeric column.");
      const q1 = `(SELECT quantile_cont(${col}::DOUBLE, 0.25) FROM ${source})`;
      const q3 = `(SELECT quantile_cont(${col}::DOUBLE, 0.75) FROM ${source})`;
      const iqr = `(${q3} - ${q1})`;
      condition = `${col}::DOUBLE < (${q1} - 1.5 * ${iqr}) OR ${col}::DOUBLE > (${q3} + 1.5 * ${iqr})`;
      where = ` WHERE NOT (${condition})`;
      break;
    }
    case "Convert type":
      if (!castTypes.includes(step.value)) throw new Error("Choose a supported data type.");
      expression = `CAST(${col} AS ${step.value})`;
      break;
    case "Rename column":
      if (!step.value.trim() || data.columns.some(c => c.name !== column.name && c.name.toLowerCase() === step.value.trim().toLowerCase())) throw new Error("Enter a unique column name.");
      alias = identifier(step.value.trim());
      break;
    case "Remove column":
      if (data.columns.length === 1) throw new Error("Keep at least one column.");
      break;
  }

  if (["Trim whitespace", "Normalize spaces", "Uppercase", "Lowercase", "Title case"].includes(step.op) && column.type !== "VARCHAR") {
    throw new Error("Choose a text column.");
  }
  if (!["Drop missing rows", "Remove duplicates", "Deduplicate by columns", "Remove outliers (IQR)"].includes(step.op)) {
    projection = data.columns.flatMap(c => c.name !== column.name ? [identifier(c.name)] :
      step.op === "Remove column" ? [] : [expression + " AS " + alias]).join(", ");
    if (expression !== col && !["Convert type", "Cap outliers (IQR)"].includes(step.op)) {
      condition = `(${col}) IS DISTINCT FROM (${expression})`;
    }
  }
  const dedup = step.op === "Remove duplicates" || step.op === "Deduplicate by columns";
  return { sql: `SELECT ${projection} FROM ${source}${where}${suffix}`, condition, col, expression, source, dedup };
}

export async function review(data: Dataset, step: Step) {
  await ensureTable(data);
  const { sql, condition, col, expression, source, dedup } = plan(data, step);
  const conn = await (await database()).connect();
  try {
    if (step.op === "Convert type") {
      const invalid = await conn.query(`SELECT count(*) FROM ${source} WHERE ${col} IS NOT NULL AND try_cast(${col} AS ${step.value}) IS NULL`);
      const count = Number(invalid.getChildAt(0)!.get(0));
      if (count) throw new Error(`${count} values cannot convert to ${step.value}.`);
    }
    const affectedQuery = dedup ? `SELECT ${data.rowCount}-count(*) FROM (${sql})` : `SELECT count(*) FROM ${source} WHERE ${condition}`;
    const affected = Number((await conn.query(affectedQuery)).getChildAt(0)!.get(0));
    const removal = step.op === "Drop missing rows" || step.op === "Remove column" || step.op === "Remove outliers (IQR)";
    const examples = dedup
      ? `SELECT CAST(src AS VARCHAR), CAST(count(*) AS VARCHAR) || ' copies → 1' FROM ${source} src GROUP BY ALL HAVING count(*)>1`
      : `SELECT CAST(${col} AS VARCHAR), ${removal ? "'Removed'" : `CAST(${expression} AS VARCHAR)`} FROM ${source} WHERE ${condition}`;
    const rows = await conn.query(examples + " LIMIT 8");
    return { affected, rows: Array.from({ length: rows.numRows }, (_, i) => [0, 1].map(j => String(rows.getChildAt(j)!.get(i) ?? "NULL"))), sql };
  } finally { await conn.close(); }
}

export async function snapshot(data: Dataset, step: Step) {
  await ensureTable(data);
  const db = await database();
  const conn = await db.connect();
  const path = crypto.randomUUID() + ".parquet";
  try {
    await conn.query(`COPY (${plan(data, step).sql}) TO ${literal(path)} (FORMAT PARQUET)`);
    const bytes = await db.copyFileToBuffer(path);
    return new File([new Uint8Array(bytes)], path);
  } finally { try { await db.dropFile(path); } finally { await conn.close(); } }
}
