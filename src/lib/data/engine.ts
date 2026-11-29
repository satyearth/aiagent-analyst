import { AsyncDuckDB, VoidLogger } from "@duckdb/duckdb-wasm";
import { original, type Dataset } from "./catalog";

export interface ImportOptions {
  delimiter?: "auto" | "," | "\t" | ";" | "|";
  headerRow?: number;
  startRow?: number;
  maxRows?: number;
  colStart?: number;
  colEnd?: number;
}

export interface ColumnConfig {
  source: string;
  name: string;
  type: string;
  include: boolean;
}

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

function sliceSheetRows(rows: Sheet["data"], options?: ImportOptions) {
  const headerIdx = options?.headerRow === 0 ? -1 : Math.max(0, (options?.headerRow ?? 1) - 1);
  const startIdx = options?.startRow ? Math.max(0, options.startRow - 1) : headerIdx + 1;
  const colFrom = Math.max(0, (options?.colStart ?? 1) - 1);
  const colTo = options?.colEnd ? Math.max(colFrom + 1, options.colEnd) : undefined;
  const clip = (row: Sheet["data"][number]) => row.slice(colFrom, colTo);

  const rawHeader = headerIdx >= 0 ? clip(rows[headerIdx] ?? []) : [];
  const dataRows = rows.slice(startIdx, options?.maxRows ? startIdx + options.maxRows : undefined).map(clip);
  const width = Math.max(rawHeader.length, ...dataRows.map(r => r.length), 0);
  if (!width) throw new Error("The selected worksheet range is empty.");

  const header = Array.from({ length: width }, (_, i) => {
    const val = rawHeader[i];
    const text = val == null ? "" : String(val).trim();
    return text || `column_${i + 1}`;
  });
  return [header, ...dataRows];
}

async function materialize(data: Pick<Dataset, "id" | "format" | "sheet">, file: Blob, sheet?: Sheet, options?: ImportOptions) {
  let bytes: Uint8Array;
  let format = data.format;
  if (format === "xlsx") {
    const selected = sheet ?? (await workbook(file)).find(s => s.sheet === data.sheet);
    if (!selected?.data.length) throw new Error("The worksheet is empty or missing.");
    const rows = options ? sliceSheetRows(selected.data, options) : selected.data;
    const csv = rows.map(row => row.map(value => {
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
    const customCsv = data.format === "csv" && options && (
      (options.delimiter && options.delimiter !== "auto") ||
      (options.headerRow !== undefined && options.headerRow !== 1) ||
      options.startRow || options.maxRows
    );
    switch (format) {
      case "csv": {
        if (!customCsv) {
          reader = `read_csv(${input}, header=true, delim=',', quote='"', escape='"', skip=0, null_padding=false, sample_size=-1, strict_mode=true)`;
        } else {
          const delim = options?.delimiter && options.delimiter !== "auto" ? literal(options.delimiter) : "','";
          const hasHeader = options?.headerRow !== 0;
          const skip = hasHeader ? Math.max(0, (options?.headerRow ?? 1) - 1) : Math.max(0, (options?.startRow ?? 1) - 1);
          reader = `read_csv(${input}, header=${hasHeader}, delim=${delim}, quote='"', escape='"', skip=${skip}, null_padding=false, sample_size=-1, strict_mode=true)`;
        }
        break;
      }
      case "json": reader = `read_json_auto(${input}, sample_size=-1)`; break;
      case "parquet": reader = `read_parquet(${input})`; break;
      default: throw new Error("Unsupported file format.");
    }
    const extraOffset = customCsv && options?.headerRow !== 0 && options?.startRow && options.startRow > (options.headerRow ?? 1) + 1
      ? ` OFFSET ${options.startRow - (options.headerRow ?? 1) - 1}` : "";
    const extraLimit = options?.maxRows && data.format === "csv" ? ` LIMIT ${Math.max(1, options.maxRows)}` : "";
    await conn.query(`CREATE TABLE ${table(data.id)} AS SELECT * FROM ${reader}${extraLimit}${extraOffset}`);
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
export async function inspect(file: File, sheet?: Sheet, options?: ImportOptions): Promise<Dataset> {
  const id = crypto.randomUUID();
  const format = file.name.split(".").pop()!.toLowerCase();
  await materialize({ id, format, sheet: sheet?.sheet }, file, sheet, options);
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
export async function materializeConfigured(draft: Dataset, configs: ColumnConfig[]) {
  const selected = configs.filter(c => c.include);
  if (!selected.length) throw new Error("Include at least one column.");
  const seen = new Set<string>();
  for (const col of selected) {
    const clean = col.name.trim();
    if (!clean) throw new Error("Column names cannot be empty.");
    if (seen.has(clean.toLowerCase())) throw new Error(`Duplicate column name: ${clean}`);
    seen.add(clean.toLowerCase());
  }
  await ensureTable(draft);
  const db = await database();
  const conn = await db.connect();
  const path = crypto.randomUUID() + ".parquet";
  const projection = selected.map(c => {
    const src = identifier(c.source);
    const dst = identifier(c.name.trim());
    const orig = draft.columns.find(col => col.name === c.source)?.type;
    if (c.type && c.type !== orig) {
      return `CAST(${src} AS ${c.type}) AS ${dst}`;
    }
    return src === dst ? src : `${src} AS ${dst}`;
  }).join(", ");
  try {
    for (const c of selected) {
      const orig = draft.columns.find(col => col.name === c.source)?.type;
      if (c.type && c.type !== orig) {
        const bad = await conn.query(`SELECT count(*) FROM ${table(draft.id)} WHERE ${identifier(c.source)} IS NOT NULL AND try_cast(${identifier(c.source)} AS ${c.type}) IS NULL`);
        const count = Number(bad.getChildAt(0)!.get(0));
        if (count) throw new Error(`${count} values in "${c.source}" cannot convert to ${c.type}.`);
      }
    }
    await conn.query(`COPY (SELECT ${projection} FROM ${table(draft.id)}) TO ${literal(path)} (FORMAT PARQUET)`);
    const bytes = await db.copyFileToBuffer(path);
    const outName = draft.name.replace(/\.[^.]+$/, "") + ".parquet";
    return new File([new Uint8Array(bytes)], outName, { type: "application/octet-stream" });
  } finally {
    try { await db.dropFile(path); } finally { await conn.close(); }
  }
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
