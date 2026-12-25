import { AsyncDuckDB, VoidLogger, type WorkerTaskReturnType, type WorkerTaskVariant } from "@duckdb/duckdb-wasm";
import { readWorkbook } from "@/lib/parsing/workbook-reader";
import { original, type Dataset } from "@/lib/storage/catalog";
import {
  computeFileFingerprint,
  decodeBytes,
  dedupeHeaders,
  detectDelimitedMeta,
  rowsToCsvBytes,
  splitDelimitedRecords,
  validateFileHeader,
  type EncodingOption,
  type WorkbookSheet,
} from "@/lib/parsing/import-parsers";

export interface ImportOptions {
  delimiter?: "auto" | "," | "\t" | ";" | "|";
  encoding?: EncodingOption;
  headerRow?: number;
  startRow?: number;
  maxRows?: number;
  colStart?: number;
  colEnd?: number;
  headerOverride?: string[];
  excludeRows?: number[];
  jsonArrayMode?: "stringify" | "expand";
}

export interface ColumnConfig {
  source: string;
  name: string;
  type: string;
  include: boolean;
}

export interface InspectResult {
  dataset: Dataset;
  detected: {
    encoding?: string;
    delimiter?: string;
    hasHeader?: boolean;
  };
}

const workerFailure = () => new Error("The local data worker stopped. Run the operation again to restart it.");

class LocalDuckDB extends AsyncDuckDB {
  private readonly invalidate: () => void;

  constructor(worker: Worker, invalidate: () => void) {
    super(new VoidLogger(), worker);
    this.invalidate = invalidate;
  }

  protected override onError(event: ErrorEvent) {
    event.preventDefault();
    this.fail();
  }

  protected override onClose() { this.fail(); }

  protected override async postTask<W extends WorkerTaskVariant>(task: W, transfer?: ArrayBuffer[]): Promise<WorkerTaskReturnType<W>> {
    if (this.isDetached()) throw workerFailure();
    return super.postTask(task, transfer);
  }

  private fail() {
    if (this.isDetached()) return;
    const worker = this._worker;
    this.detach();
    worker?.terminate();
    const error = workerFailure();
    // DuckDB-Wasm clears pending requests on a worker error. Reject them so callers can recover.
    for (const request of this._pendingRequests.values()) request.promiseRejecter(error);
    this._pendingRequests.clear();
    this.invalidate();
  }
}

async function start(invalidate: () => void) {
  const version = "?v=" + encodeURIComponent(process.env.NEXT_PUBLIC_DUCKDB_VERSION!);
  const worker = new Worker("/duckdb/duckdb-browser-mvp.worker.js" + version);
  const db = new LocalDuckDB(worker, invalidate);
  try {
    await db.instantiate("/duckdb/duckdb-mvp.wasm" + version);
    await db.open({});
    const conn = await db.connect();
    try {
      await conn.query("SET memory_limit = '1GiB'");
      await conn.query("SET custom_extension_repository = " + literal(location.origin + "/duckdb"));
      await conn.query("SET allow_community_extensions = false");
      await conn.query("SET autoinstall_known_extensions = false");
      // Note: enable_external_access = false breaks read_csv/COPY TO in pinned DuckDB-Wasm v1.5.4.
      await conn.query("SET lock_configuration = true");
    } finally { await conn.close(); }
    return db;
  } catch (error) { worker.terminate(); throw error; }
}
let runtime: ReturnType<typeof start> | undefined;
export function database() {
  if (runtime) return runtime;
  const invalidate = () => {
    if (runtime !== instance) return;
    runtime = undefined;
    loaded.clear();
    loadedVersion.clear();
  };
  const instance = start(invalidate).catch(error => { invalidate(); throw error; });
  runtime = instance;
  return instance;
}
export const identifier = (s: string) => '"' + s.replaceAll('"', '""') + '"';
export const literal = (s: string) => "'" + s.replaceAll("'", "''") + "'";
export const table = (id: string) => identifier("data_" + id);

const SCALAR_TYPE_RE = /^(?:BOOLEAN|BOOL|TINYINT|SMALLINT|INTEGER|INT|INT4|BIGINT|INT8|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT|REAL|FLOAT4|DOUBLE|FLOAT8|VARCHAR|TEXT|STRING|CHAR|DATE|TIME|TIMESTAMP|TIMESTAMPTZ|TIMESTAMP WITH TIME ZONE|TIMESTAMP_S|TIMESTAMP_MS|TIMESTAMP_NS|INTERVAL|BLOB|BYTEA|UUID|JSON)$/;
const DECIMAL_TYPE_RE = /^(DECIMAL|NUMERIC)\(\s*(\d{1,2})\s*(?:,\s*(\d{1,2})\s*)?\)$/;
export function safeType(type: string): string {
  const normalized = type.trim().toUpperCase().replace(/\s+/g, " ");
  if (SCALAR_TYPE_RE.test(normalized)) return normalized;
  const dec = DECIMAL_TYPE_RE.exec(normalized);
  if (dec) {
    const p = Number(dec[2]);
    const s = dec[3] !== undefined ? Number(dec[3]) : 0;
    if (p >= 1 && p <= 38 && s >= 0 && s <= p) {
      return dec[3] !== undefined ? `${dec[1]}(${p}, ${s})` : `${dec[1]}(${p})`;
    }
  }
  throw new Error(`Unsupported or unsafe data type: ${type}`);
}

// Sibling worksheets share one immutable stored blob. Keep only the most
// recent decode briefly so sequential sheet switches also benefit.
let recent: { key: string; sheets: Promise<WorkbookSheet[]> } | undefined;
export function resetRestoredSheetCache() {
  recent = undefined;
}
function restoredSheets(data: Dataset) {
  const key = data.storageKey ?? data.id;
  if (recent?.key === key) return recent.sheets;
  const sheets = original(data).then(file => readWorkbook(file)).then(result => result.sheets);
  recent = { key, sheets };
  const release = () => { if (recent?.sheets === sheets) recent = undefined; };
  void sheets.then(() => setTimeout(release, 30_000), release);
  return sheets;
}

function sliceSheetRows(rows: WorkbookSheet["data"], options?: ImportOptions) {
  const headerIdx = options?.headerRow === 0 ? -1 : Math.max(0, (options?.headerRow ?? 1) - 1);
  const startIdx = options?.startRow ? Math.max(0, options.startRow - 1) : headerIdx + 1;
  const colFrom = Math.max(0, (options?.colStart ?? 1) - 1);
  const colTo = options?.colEnd ? Math.max(colFrom + 1, options.colEnd) : undefined;
  const excluded = options?.excludeRows?.length ? new Set(options.excludeRows) : undefined;
  const clip = (row: WorkbookSheet["data"][number]) => row.slice(colFrom, colTo);

  const rawHeader = headerIdx >= 0 ? clip(rows[headerIdx] ?? []) : [];
  const endIdx = options?.maxRows !== undefined ? Math.min(rows.length, startIdx + Math.max(0, options.maxRows)) : rows.length;
  const dataRows: WorkbookSheet["data"] = [];
  for (let r = startIdx; r < endIdx; r++) {
    if (excluded?.has(r + 1)) continue;
    dataRows.push(clip(rows[r] ?? []));
  }
  const width = Math.max(
    options?.headerOverride?.length ?? 0,
    dataRows.reduce((max, row) => Math.max(max, row.length), rawHeader.length),
  );
  if (!width) throw new Error("The selected range is empty.");

  const header = dedupeHeaders(Array.from({ length: width }, (_, i) => {
    const custom = options?.headerOverride?.[i];
    if (custom && custom.trim()) return custom.trim();
    const val = rawHeader[i];
    return val == null ? "" : String(val);
  }));
  return [header, ...dataRows];
}

function normalizeDelimited(rawBytes: Uint8Array, ext: string, options?: ImportOptions) {
  const decoded = decodeBytes(rawBytes, options?.encoding ?? "auto");
  const text = decoded.text;
  if (!text.trim()) throw new Error("The file contains no readable text rows.");
  const meta = detectDelimitedMeta(text);
  const delim = options?.delimiter && options.delimiter !== "auto"
    ? options.delimiter
    : ext === "tsv"
      ? "\t"
      : meta.delimiter;

  // Fast-path clean UTF-8 CSV without custom overrides, duplicate/missing headers, or padded header spaces
  const firstParsed = splitDelimitedRecords(text.slice(0, 8192), delim, 1)[0] ?? [];
  const untrimmedHeader = firstParsed.some(c => c !== c.trim());
  const hasUtf8Bom = rawBytes.length >= 3 && rawBytes[0] === 0xef && rawBytes[1] === 0xbb && rawBytes[2] === 0xbf;
  const defaultCsv = ext === "csv" && decoded.encoding === "utf-8" && delim === "," && !hasUtf8Bom && !meta.duplicateHeaders && !untrimmedHeader &&
    (options?.headerRow === 1 || meta.hasHeader) &&
    (options?.headerRow === undefined || options.headerRow === 1) && !options?.startRow && options?.maxRows === undefined
    && !options?.colStart && !options?.colEnd && !options?.excludeRows?.length && !options?.headerOverride?.length;
  if (defaultCsv) {
    return { bytes: rawBytes, format: "csv" as const, detected: { encoding: decoded.encoding, delimiter: ",", hasHeader: true } };
  }

  const parsed = splitDelimitedRecords(text, delim);
  const hasHeader = options?.headerRow !== undefined ? options.headerRow > 0 : meta.hasHeader;
  const sliced = sliceSheetRows(parsed, {
    ...options,
    headerRow: options?.headerRow !== undefined ? options.headerRow : (hasHeader ? 1 : 0),
  });
  return {
    bytes: rowsToCsvBytes(sliced),
    format: "csv" as const,
    detected: { encoding: decoded.encoding, delimiter: delim, hasHeader },
  };
}

async function materialize(data: Pick<Dataset, "id" | "format" | "sheet">, file: Blob | undefined, sheet?: WorkbookSheet, options?: ImportOptions) {
  let bytes: Uint8Array;
  const textFields=new Set<string>();
  let format = data.format;
  let detected: InspectResult["detected"] = {};

  if (format === "xlsx") {
    const selected = sheet;
    if (!selected?.data.length) throw new Error("The selected table or worksheet is empty.");
    const rows = sliceSheetRows(selected.data, options);
    bytes = rowsToCsvBytes(rows);
    format = "csv";
  } else if (!file) {
    throw new Error("The original file is unavailable.");
  } else if (["json","jsonl","ndjson"].includes(format)) {
    const { jsonRows } = await import("@/lib/parsing/json");
    bytes = rowsToCsvBytes(await jsonRows(file,format,textFields));
    format = "csv";
  } else if (["csv", "tsv", "txt"].includes(format)) {
    const raw = new Uint8Array(await file.arrayBuffer());
    const normalized = normalizeDelimited(raw, format, options);
    bytes = normalized.bytes;
    format = normalized.format;
    detected = normalized.detected;
  } else {
    bytes = new Uint8Array(await file.arrayBuffer());
  }

  const db = await database();
  const conn = await db.connect();
  const path = data.id + "." + format;
  try {
    await db.registerFileBuffer(path, bytes);
    const input = literal(path);
    let reader: string;
    switch (format) {
      case "csv":
        const types=textFields.size?", types={"+Array.from(textFields,name=>literal(name)+":'VARCHAR'").join(",")+"}":"";
        reader = `read_csv(${input}, header=true, delim=',', quote='"', escape='"', skip=0, null_padding=true, sample_size=-1, strict_mode=true${types})`;
        break;
      case "parquet":
        reader = `read_parquet(${input})`;
        break;
      default:
        throw new Error("Unsupported file format.");
    }
    await conn.query(`CREATE TABLE ${table(data.id)} AS SELECT * FROM ${reader}`);
  } finally {
    try { await db.dropFile(path); } finally { await conn.close(); }
  }
  return detected;
}

const loadedVersion = new Map<string, string>();
const loaded = new Map<string, Promise<void>>();
const generations = new Map<string, number>();
export async function discard(id: string) {
  const gen = (generations.get(id) ?? 0) + 1;
  generations.set(id, gen);
  const pending = loaded.get(id);
  loaded.delete(id);
  loadedVersion.delete(id);
  if (pending) await pending.catch(() => {});
  if (generations.get(id) !== gen) return;
  const conn = await (await database()).connect();
  try { await conn.query("DROP TABLE IF EXISTS " + table(id)); } finally { await conn.close(); }
}

export async function inspectWithMeta(file: File, sheet?: WorkbookSheet, options?: ImportOptions, allowEmpty = false): Promise<InspectResult> {
  const id = crypto.randomUUID();
  const format = file.name.split(".").pop()?.toLowerCase() || "csv";
  await validateFileHeader(file, format);
  if (!sheet && format === "xlsx") sheet = (await readWorkbook(file)).sheets[0];
  const [detected, fingerprint] = await Promise.all([
    materialize({ id, format, sheet: sheet?.sheet }, file, sheet, options),
    computeFileFingerprint(file),
  ]);
  loaded.set(id, Promise.resolve());
  const conn = await (await database()).connect();
  try {
    const schema = await conn.query("DESCRIBE " + table(id));
    const count = await conn.query("SELECT count(*) FROM " + table(id));
    const rowCount = Number(count.getChildAt(0)!.get(0));
    const columns = schema.toArray().map(row => ({ name: String(row.column_name), type: String(row.column_type) }));
    if (!columns.length || (!allowEmpty && rowCount === 0)) {
      throw new Error("The dataset contains no data rows.");
    }
    return {
      dataset: { id, format, name: file.name, sheet: sheet?.sheet, fingerprint, workbookName: ["xlsx", "ods"].includes(format) ? file.name : undefined, columns, rowCount },
      detected,
    };
  } catch (error) { await discard(id).catch(() => {}); throw error; } finally { await conn.close(); }
}

export async function inspect(file: File, sheet?: WorkbookSheet, options?: ImportOptions): Promise<Dataset> {
  return (await inspectWithMeta(file, sheet, options)).dataset;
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
      const targetType = safeType(c.type);
      return `CAST(${src} AS ${targetType}) AS ${dst}`;
    }
    return src === dst ? src : `${src} AS ${dst}`;
  }).join(", ");
  try {
    for (const c of selected) {
      const orig = draft.columns.find(col => col.name === c.source)?.type;
      if (c.type && c.type !== orig) {
        const targetType = safeType(c.type);
        const bad = await conn.query(`SELECT count(*) FROM ${table(draft.id)} WHERE ${identifier(c.source)} IS NOT NULL AND try_cast(${identifier(c.source)} AS ${targetType}) IS NULL`);
        const count = Number(bad.getChildAt(0)!.get(0));
        if (count) throw new Error(`${count} values in "${c.source}" cannot convert to ${targetType}.`);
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

export interface AdvancedFilterRule {
  column: string;
  op: "contains" | "not_contains" | "equals" | "not_equals" | "starts_with" | "gt" | "gte" | "lt" | "lte" | "is_null" | "not_null";
  value: string;
}
export interface RangeFilter {
  column: string;
  min?: string;
  max?: string;
}
export interface PageOptions {
  search: string;
  filters: { id: string; value: unknown }[];
  sorting: { id: string; desc: boolean }[];
  offset: number;
  limit: number;
  advancedFilter?: { logic: "AND" | "OR"; rules: AdvancedFilterRule[] };
  rangeFilters?: RangeFilter[];
}
export async function ensureTable(data: Dataset) {
  const key=data.storageKey??data.id;
  const prior=loaded.get(data.id);
  if(prior && (!loadedVersion.has(data.id) || loadedVersion.get(data.id)===key)){
    // Inspecting the first six rows happens before storage assigns a key.
    // Bind that in-memory table only once saveUploadBatch has persisted it.
    if (data.storageKey) loadedVersion.set(data.id, key);
    await prior;
    return;
  }
  const gen = (generations.get(data.id) ?? 0) + 1;
  generations.set(data.id, gen);
  const job=(async()=>{
    if(prior){
      await prior.catch(()=>{});
      const conn=await (await database()).connect();
      try{await conn.query("DROP TABLE IF EXISTS "+table(data.id));}finally{await conn.close();}
    }
    const sheets = data.format === "xlsx" ? await restoredSheets(data) : undefined;
    await materialize(
      data,
      sheets ? undefined : await original(data),
      data.sheet === undefined ? sheets?.[0] : sheets?.find(s => s.sheet === data.sheet),
      data.workbookImportOptions
        ?? (data.workbookHeaderRow === undefined ? undefined : { headerRow: data.workbookHeaderRow }),
    );
  })();
  loaded.set(data.id,job);loadedVersion.set(data.id,key);
  try { await job; } catch (e) { if (loaded.get(data.id) === job) { loaded.delete(data.id); loadedVersion.delete(data.id); } throw e; }
  if ((generations.get(data.id) ?? 0) !== gen) {
    loaded.delete(data.id);
    loadedVersion.delete(data.id);
    return;
  }
}
function isNumericType(t?: string) {
  return Boolean(t && /INT|DOUBLE|FLOAT|DECIMAL|REAL/i.test(t));
}
function isDateType(t?: string) {
  return Boolean(t && /DATE|TIME/i.test(t));
}
function compareExpr(colExpr: string, colType: string | undefined, op: ">" | ">=" | "<" | "<=", rawVal: string): string {
  if (isNumericType(colType)) {
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return "1=0";
    return `try_cast(${colExpr} AS DOUBLE) ${op} ${num}`;
  }
  if (isDateType(colType)) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(rawVal.trim())) return "1=0";
    return `try_cast(${colExpr} AS TIMESTAMP) ${op} try_cast(${literal(rawVal.trim())} AS TIMESTAMP)`;
  }
  return `lower(CAST(${colExpr} AS VARCHAR)) ${op} lower(${literal(rawVal)})`;
}
function advancedRuleSql(data: Dataset, rule: AdvancedFilterRule): string | undefined {
  const col = data.columns.find(c => c.name === rule.column);
  if (!col) return undefined;
  const colExpr = "src." + identifier(col.name);
  const str = `CAST(${colExpr} AS VARCHAR)`;
  const val = rule.value ?? "";
  switch (rule.op) {
    case "is_null": return `(${colExpr} IS NULL OR trim(${str}) = '')`;
    case "not_null": return `(${colExpr} IS NOT NULL AND trim(${str}) <> '')`;
    case "contains": return `contains(lower(${str}), lower(${literal(val)}))`;
    case "not_contains": return `(${colExpr} IS NULL OR NOT contains(lower(${str}), lower(${literal(val)})))`;
    case "starts_with": return `starts_with(lower(${str}), lower(${literal(val)}))`;
    case "equals":
      if (isNumericType(col.type) && val.trim() !== "" && Number.isFinite(Number(val))) return `try_cast(${colExpr} AS DOUBLE) = ${Number(val)}`;
      if (isDateType(col.type) && val.trim() !== "") {
        if (!/^\d{4}-\d{2}-\d{2}/.test(val.trim())) return "1=0";
        return `try_cast(${colExpr} AS DATE) = try_cast(${literal(val.trim())} AS DATE)`;
      }
      return `lower(${str}) = lower(${literal(val)})`;
    case "not_equals":
      if (isNumericType(col.type) && val.trim() !== "" && Number.isFinite(Number(val))) return `(${colExpr} IS NULL OR try_cast(${colExpr} AS DOUBLE) <> ${Number(val)})`;
      if (isDateType(col.type) && val.trim() !== "") {
        if (!/^\d{4}-\d{2}-\d{2}/.test(val.trim())) return "1=0";
        return `CASE WHEN try_cast(${literal(val.trim())} AS DATE) IS NULL THEN false ELSE (${colExpr} IS NULL OR try_cast(${colExpr} AS DATE) <> try_cast(${literal(val.trim())} AS DATE)) END`;
      }
      return `(${colExpr} IS NULL OR lower(${str}) <> lower(${literal(val)}))`;
    case "gt": return compareExpr(colExpr, col.type, ">", val);
    case "gte": return compareExpr(colExpr, col.type, ">=", val);
    case "lt": return compareExpr(colExpr, col.type, "<", val);
    case "lte": return compareExpr(colExpr, col.type, "<=", val);
    default: return undefined;
  }
}
export function previewSource(data: Dataset, options: PageOptions) {
  const fields = data.columns.map(c => "src." + identifier(c.name));
  const field = (id: string) => {
    const idx = Number(id);
    if (!Number.isInteger(idx) || idx < 0 || idx >= fields.length) {
      throw new Error(`Invalid column index: ${id}`);
    }
    return fields[idx];
  };
  const contains = (column: string, term: string) =>
    `contains(lower(CAST(${column} AS VARCHAR)), lower(${literal(term)}))`;
  const predicates = options.filters.map(f => contains(field(f.id), String(f.value)));
  if (options.search) predicates.push("(" + fields.map(f => contains(f, options.search)).join(" OR ") + ")");
  if (options.advancedFilter?.rules.length) {
    const clauses = options.advancedFilter.rules.map(r => advancedRuleSql(data, r)).filter((s): s is string => Boolean(s));
    if (clauses.length) {
      const joiner = options.advancedFilter.logic === "OR" ? " OR " : " AND ";
      predicates.push("(" + clauses.join(joiner) + ")");
    }
  }
  if (options.rangeFilters?.length) {
    for (const rf of options.rangeFilters) {
      const col = data.columns.find(c => c.name === rf.column);
      if (!col) continue;
      const expr = "src." + identifier(col.name);
      if (rf.min !== undefined && rf.min !== "") predicates.push(compareExpr(expr, col.type, ">=", rf.min));
      if (rf.max !== undefined && rf.max !== "") predicates.push(compareExpr(expr, col.type, "<=", rf.max));
    }
  }
  const from = " FROM " + table(data.id) + " AS src" + (predicates.length ? " WHERE " + predicates.join(" AND ") : "");
  const sort = options.sorting.map(s => field(s.id) + (s.desc ? " DESC" : " ASC"));
  const order = sort.length ? " ORDER BY " + sort.join(", ") : "";
  return { fields, predicates, from, ordered: from + order };
}
export async function page(data: Dataset, options: PageOptions) {
  if (!Number.isSafeInteger(options.limit) || options.limit < 0 || !Number.isSafeInteger(options.offset) || options.offset < 0) {
    throw new Error("Pagination limit and offset must be non-negative integers.");
  }
  await ensureTable(data);
  const { fields, predicates, from, ordered } = previewSource(data, options);
  const hasRowIdCol = data.columns.some(c => c.name.toLowerCase() === "rowid");
  const conn = await (await database()).connect();
  try {
    const count = predicates.length ? Number((await conn.query("SELECT count(*)" + from)).getChildAt(0)!.get(0)) : data.rowCount;
    const colsProj = fields.map((f, i) => `CAST(${f} AS VARCHAR) AS c${i}`);
    const projection = (!hasRowIdCol ? ["src.rowid AS __rid", ...colsProj] : colsProj).join(", ");
    const result = await conn.query(`SELECT ${projection}${ordered} LIMIT ${options.limit} OFFSET ${options.offset}`);
    const offset = hasRowIdCol ? 0 : 1;
    const rowIds = !hasRowIdCol ? Array.from({ length: result.numRows }, (_, i) => Number(result.getChildAt(0)!.get(i))) : undefined;
    const vectors = fields.map((_, i) => result.getChildAt(i + offset)!);
    const rows = Array.from({ length: result.numRows }, (_, i) => vectors.map(v => v.get(i) as string | null));
    return { count, rows, rowIds };
  } finally { await conn.close(); }
}
