import type { Dataset } from "@/lib/storage/catalog";
import type { DataModel, ModelRelationship } from "@/types/data";
import { database, ensureTable, identifier as id, literal, table, inspectWithMeta } from "@/lib/database/engine";

export const emptyModel: DataModel = { positions: {}, roles: {}, relationships: [], measures: [] };

export function suggestRelationships(tables: Dataset[]) {
  const result: { left: Dataset; right: Dataset; key: string }[] = [];
  for (const [i, left] of tables.entries()) {
    for (const right of tables.slice(i + 1)) {
      for (const c of left.columns) {
        if (/id$|key$|code$/i.test(c.name) && right.columns.some(r => r.name === c.name && r.type === c.type)) {
          result.push({ left, right, key: c.name });
        }
      }
    }
  }
  return result;
}

function keyCondition(left: Dataset, right: Dataset, a: string[], b: string[], la: string, ra: string) {
  if (!a.length || a.length !== b.length || new Set(a).size !== a.length || new Set(b).size !== b.length) {
    throw new Error("Choose matching composite keys in order.");
  }
  return a.map((name, i) => {
    const l = left.columns.find(c => c.name === name);
    const r = right.columns.find(c => c.name === b[i]);
    if (!l || !r || l.type !== r.type) throw new Error("Key names or data types are incompatible.");
    return la + "." + id(name) + " = " + ra + "." + id(b[i]);
  }).join(" AND ");
}

export async function inspectRelationship(left: Dataset, right: Dataset, a: string[], b: string[]) {
  if (left.id === right.id) throw new Error("Choose two different tables.");
  const on = keyCondition(left, right, a, b, "l", "r");
  await Promise.all([ensureTable(left), ensureTable(right)]);
  const conn = await (await database()).connect();
  try {
    async function side(d: Dataset, other: Dataset, keys: string[], alias: string, otherAlias: string) {
      const grouped = await conn.query(`SELECT coalesce(sum(n-1),0) FROM (SELECT count(*) n FROM ${table(d.id)} WHERE ${keys.map(c => id(c) + " IS NOT NULL").join(" AND ")} GROUP BY ${keys.map(id).join(", ")})`);
      const present = keys.map(c => alias + "." + id(c) + " IS NOT NULL").join(" AND ");
      const res = await conn.query(`SELECT count(*) FILTER (WHERE NOT (${present})), count(*) FILTER (WHERE ${present} AND NOT EXISTS (SELECT 1 FROM ${table(other.id)} ${otherAlias} WHERE ${on})) FROM ${table(d.id)} ${alias}`);
      return {
        duplicates: Number(grouped.getChildAt(0)!.get(0)),
        nulls: Number(res.getChildAt(0)!.get(0)),
        orphans: Number(res.getChildAt(1)!.get(0)),
      };
    }
    const l = await side(left, right, a, "l", "r");
    const r = await side(right, left, b, "r", "l");
    const cardinality: ModelRelationship["cardinality"] = l.duplicates ? (r.duplicates ? "N:N" : "N:1") : (r.duplicates ? "1:N" : "1:1");
    return { left: l, right: r, cardinality };
  } finally {
    await conn.close();
  }
}

export function validateModel(model: DataModel, datasets: Dataset[]) {
  const issues: string[] = [];
  const parent = new Map<string, string>();
  function root(k: string): string {
    const p = parent.get(k);
    return p ? root(p) : k;
  }
  for (const r of model.relationships.filter(rel => rel.active)) {
    const l = datasets.find(d => d.id === r.fromDatasetId);
    const t = datasets.find(d => d.id === r.toDatasetId);
    if (!l || !t) {
      issues.push("Missing related table.");
      continue;
    }
    try {
      keyCondition(l, t, r.fromColumns, r.toColumns, "l", "r");
    } catch (e) {
      issues.push(String(e));
    }
    if (r.cardinality === "N:N") issues.push("Many-to-many can double count: " + l.name + " / " + t.name);
    const a = root(l.id);
    const b = root(t.id);
    if (a === b) issues.push("Cycle or ambiguous active paths: " + l.name + " / " + t.name);
    else parent.set(a, b);
  }
  return issues;
}

export async function dateTable(start: string, end: string) {
  const span = (Date.parse(end) - Date.parse(start)) / 86400000;
  if (!Number.isFinite(span) || span < 0 || span > 36600) throw new Error("Choose a valid range of up to 100 years.");
  const db = await database();
  const conn = await db.connect();
  const path = crypto.randomUUID() + ".parquet";
  try {
    await conn.query(`COPY (SELECT d::DATE AS date, year(d) AS year, quarter(d) AS quarter, month(d) AS month, day(d) AS day FROM generate_series(${literal(start)}::DATE,${literal(end)}::DATE, INTERVAL 1 DAY) dates(d)) TO ${literal(path)} (FORMAT PARQUET)`);
    const file = new File([new Uint8Array(await db.copyFileToBuffer(path))], "Calendar.parquet");
    const { dataset } = await inspectWithMeta(file);
    return { dataset, file };
  } finally {
    try { await db.dropFile(path).catch(() => {}); }
    finally { await conn.close(); }
  }
}
