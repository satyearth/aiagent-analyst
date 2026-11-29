import type { Dataset } from "./catalog";
import { database, ensureTable, identifier, inspect, literal, table } from "./engine";

export type CombineMode = "append" | "inner" | "left" | "right" | "full";

function buildCombineSql(left: Dataset, right: Dataset, mode: CombineMode, leftKey?: string, rightKey?: string) {
  const lTbl = table(left.id);
  const rTbl = table(right.id);
  if (mode === "append") {
    return `SELECT * FROM ${lTbl} UNION ALL BY NAME SELECT * FROM ${rTbl}`;
  }
  if (!leftKey || !rightKey) throw new Error("Choose matching join columns from both datasets.");
  if (!left.columns.some(c => c.name === leftKey) || !right.columns.some(c => c.name === rightKey)) {
    throw new Error("Selected join columns were not found.");
  }
  const joinWord = mode === "inner" ? "INNER JOIN" : mode === "left" ? "LEFT JOIN" : mode === "right" ? "RIGHT JOIN" : "FULL OUTER JOIN";
  const leftCols = new Set(left.columns.map(c => c.name.toLowerCase()));
  const selectLeft = left.columns.map(c => `l.${identifier(c.name)}`);
  const selectRight = right.columns
    .filter(c => !(mode !== "full" && c.name === rightKey && c.name.toLowerCase() === leftKey.toLowerCase()))
    .map(c => {
      const col = `r.${identifier(c.name)}`;
      return leftCols.has(c.name.toLowerCase()) ? `${col} AS ${identifier(c.name + "_right")}` : col;
    });
  return `SELECT ${[...selectLeft, ...selectRight].join(", ")} FROM ${lTbl} l ${joinWord} ${rTbl} r ON CAST(l.${identifier(leftKey)} AS VARCHAR) = CAST(r.${identifier(rightKey)} AS VARCHAR)`;
}

export async function previewCombine(left: Dataset, right: Dataset, mode: CombineMode, leftKey?: string, rightKey?: string) {
  await Promise.all([ensureTable(left), ensureTable(right)]);
  const sql = buildCombineSql(left, right, mode, leftKey, rightKey);
  const conn = await (await database()).connect();
  try {
    const countRes = await conn.query(`SELECT count(*) FROM (${sql}) c`);
    const totalRows = Number(countRes.getChildAt(0)!.get(0));
    const res = await conn.query(`SELECT COLUMNS(*)::VARCHAR FROM (${sql} LIMIT 100) p`);
    const columns = res.schema.fields.map(f => f.name);
    const vectors = columns.map((_, i) => res.getChildAt(i)!);
    const rows = Array.from({ length: res.numRows }, (_, i) => vectors.map(v => v.get(i) as string | null));
    return { columns, rows, totalRows };
  } finally {
    await conn.close();
  }
}

export async function materializeCombine(left: Dataset, right: Dataset, mode: CombineMode, leftKey?: string, rightKey?: string, name?: string) {
  await Promise.all([ensureTable(left), ensureTable(right)]);
  const sql = buildCombineSql(left, right, mode, leftKey, rightKey);
  const db = await database();
  const conn = await db.connect();
  const path = crypto.randomUUID() + ".parquet";
  try {
    await conn.query(`COPY (${sql}) TO ${literal(path)} (FORMAT PARQUET)`);
    const bytes = await db.copyFileToBuffer(path);
    const label = (name?.trim() || `${left.name.replace(/\.[^.]+$/, "")} + ${right.name.replace(/\.[^.]+$/, "")}`) + ".parquet";
    const file = new File([new Uint8Array(bytes)], label, { type: "application/octet-stream" });
    const dataset = await inspect(file);
    return { file, dataset };
  } finally {
    try { await db.dropFile(path); } finally { await conn.close(); }
  }
}
