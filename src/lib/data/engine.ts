import { AsyncDuckDB, VoidLogger } from "@duckdb/duckdb-wasm";
import { original, type Dataset } from "./catalog";

async function start() {
  const worker = new Worker("/duckdb/duckdb-browser-mvp.worker.js");
  const db = new AsyncDuckDB(new VoidLogger(), worker);
  try {
    await db.instantiate("/duckdb/duckdb-mvp.wasm");
    await db.open({});
    const conn = await db.connect();
    try {
      await conn.query("SET custom_extension_repository = " + literal(location.origin + "/duckdb"));
      await conn.query("SET allow_community_extensions = false");
    } finally { await conn.close(); }
    return db;
  } catch (error) { worker.terminate(); throw error; }
}
let runtime: ReturnType<typeof start> | undefined;
export function database() {
  return runtime ??= start().catch(error => { runtime = undefined; throw error; });
}
export const identifier = (s: string) => '"' + s.replaceAll('"', '""') + '"';
export const literal = (s: string) => "'" + s.replaceAll("'", "''") + "'";
export const table = (id: string) => identifier("data_" + id);
export async function workbook(file: Blob) {
  const { default: read } = await import("read-excel-file/browser");
  return read(await file.arrayBuffer());
}
type Sheet = Awaited<ReturnType<typeof workbook>>[number];
async function materialize(data: Pick<Dataset, "id" | "format" | "sheet">, file: Blob, sheet?: Sheet) {
  let bytes: Uint8Array;
  let format = data.format;
  if (format === "xlsx") {
    const selected = sheet ?? (await workbook(file)).find(s => s.sheet === data.sheet);
    if (!selected?.data.length) throw new Error("The worksheet is empty or missing.");
    const csv = selected.data.map(row => row.map(value => {
      if (value == null) return "";
      const text = value instanceof Date ? value.toISOString() : String(value);
      return '"' + text.replaceAll('"', '""') + '"';
    }).join(",")).join("\n");
    bytes = new TextEncoder().encode(csv);
    format = "csv";
  } else bytes = new Uint8Array(await file.arrayBuffer());

  const db = await database();
  const conn = await db.connect();
  const path = data.id + "." + format;
  try {
    await db.registerFileBuffer(path, bytes);
    const input = literal(path);
    let reader: string;
    switch (format) {
      case "csv": reader = `read_csv(${input}, header=true, delim=',', quote='"', escape='"', skip=0, null_padding=false, sample_size=-1, strict_mode=true)`; break;
      case "json": reader = `read_json_auto(${input}, sample_size=-1)`; break;
      case "parquet": reader = `read_parquet(${input})`; break;
      default: throw new Error("Unsupported file format.");
    }
    await conn.query(`CREATE TABLE ${table(data.id)} AS SELECT * FROM ${reader}`);
  } finally {
    try { await db.dropFile(path); } finally { await conn.close(); }
  }
}
const loaded = new Map<string, Promise<void>>();
export async function discard(id: string) {
  loaded.delete(id);
  const conn = await (await database()).connect();
  try { await conn.query("DROP TABLE IF EXISTS " + table(id)); } finally { await conn.close(); }
}
export async function inspect(file: File, sheet?: Sheet): Promise<Dataset> {
  const id = crypto.randomUUID();
  const format = file.name.split(".").pop()!.toLowerCase();
  await materialize({ id, format, sheet: sheet?.sheet }, file, sheet);
  loaded.set(id, Promise.resolve());
  const conn = await (await database()).connect();
  try {
    const schema = await conn.query("DESCRIBE " + table(id));
    const count = await conn.query("SELECT count(*) FROM " + table(id));
    return { id, format, name: file.name, sheet: sheet?.sheet,
      columns: schema.toArray().map(row => ({ name: String(row.column_name), type: String(row.column_type) })),
      rowCount: Number(count.getChildAt(0)!.get(0)) };
  } catch (error) { await discard(id); throw error; } finally { await conn.close(); }
}
export interface PageOptions {
  search: string;
  filters: { id: string; value: unknown }[];
  sorting: { id: string; desc: boolean }[];
  offset: number;
  limit: number;
}
export async function ensureTable(data: Dataset) {
  if (!loaded.has(data.id)) loaded.set(data.id, original(data).then(file => materialize(data, file))
    .catch(error => { loaded.delete(data.id); throw error; }));
  await loaded.get(data.id);
}
export function previewSource(data:Dataset, options:PageOptions) {
  const fields = data.columns.map(c => "src." + identifier(c.name));
  const field = (id: string) => fields[Number(id)];
  const contains = (column: string, term: string) =>
    `contains(lower(CAST(${column} AS VARCHAR)), lower(${literal(term)}))`;
  const predicates = options.filters.map(f => contains(field(f.id), String(f.value)));
  if (options.search) predicates.push("(" + fields.map(f => contains(f, options.search)).join(" OR ") + ")");
  const from = " FROM " + table(data.id) + " AS src" + (predicates.length ? " WHERE " + predicates.join(" AND ") : "");
  const sort = options.sorting.map(s => field(s.id) + (s.desc ? " DESC" : " ASC"));
  const order = sort.length ? " ORDER BY " + sort.join(", ") : "";
  return {fields,predicates,from,ordered:from+order};
}
export async function page(data: Dataset, options: PageOptions) {
  await ensureTable(data);
  const {fields,predicates,from,ordered}=previewSource(data,options);
  const conn = await (await database()).connect();
  try {
    const count = predicates.length ? Number((await conn.query("SELECT count(*)" + from)).getChildAt(0)!.get(0)) : data.rowCount;
    const projection = fields.map((f,i) => `CAST(${f} AS VARCHAR) AS c${i}`).join(", ");
    const result = await conn.query(`SELECT ${projection}${ordered} LIMIT ${options.limit} OFFSET ${options.offset}`);
    const vectors = fields.map((_, i) => result.getChildAt(i)!);
    const rows = Array.from({ length: result.numRows }, (_, i) => vectors.map(v => v.get(i) as string | null));
    return { count, rows };
  } finally { await conn.close(); }
}
