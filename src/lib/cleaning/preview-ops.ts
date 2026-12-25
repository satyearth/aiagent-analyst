import { query } from "@/lib/analytics/analytics";
import { type Dataset } from "@/lib/storage/catalog";
import { database, ensureTable, identifier, inspect, literal, safeType, table } from "@/lib/database/engine";

export interface ColumnMiniProfile {
  name: string;
  missingCount: number;
  totalCount: number;
  missingPct: number;
  topBins: { label: string; count: number; pct: number }[];
}

export interface ConditionalRule {
  id: string;
  column: string;
  condition: "is_missing" | "gt" | "lt" | "equals" | "contains";
  value: string;
  tone: "warn" | "danger" | "ok";
}

export interface PendingCellEdit {
  rowId: number;
  column: string;
  oldValue: string | null;
  newValue: string | null;
}

export interface FindReplaceSpec {
  column: string | "__all__";
  find: string;
  replace: string;
  matchCase: boolean;
  exactCell: boolean;
  onlyNulls?: boolean;
}

export interface EditPreviewSummary {
  affectedCells: number;
  affectedRows: number;
  samples: { rowId: number; column: string; before: string | null; after: string | null }[];
  description: string;
}

export async function loadColumnMiniProfiles(data: Dataset): Promise<Record<string, ColumnMiniProfile>> {
  await ensureTable(data);
  const conn = await (await database()).connect();
  const result: Record<string, ColumnMiniProfile> = {};
  const cols = data.columns.slice(0, 36);
  try {
    if (!cols.length || !data.rowCount) return result;
    const missingSelect = cols
      .map((c, i) => `count(*) - count(CASE WHEN ${identifier(c.name)} IS NOT NULL AND trim(CAST(${identifier(c.name)} AS VARCHAR)) <> '' THEN 1 END) AS m${i}`)
      .join(", ");
    const missRes = await conn.query(`SELECT count(*) AS total, ${missingSelect} FROM ${table(data.id)}`);
    const total = Number(missRes.getChildAt(0)!.get(0) ?? 0);

    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      const missingCount = Number(missRes.getChildAt(i + 1)!.get(0) ?? 0);
      const id = identifier(col.name);
      const topRes = await conn.query(
        `SELECT CAST(${id} AS VARCHAR) AS v, count(*) AS cnt FROM ${table(data.id)} WHERE ${id} IS NOT NULL AND trim(CAST(${id} AS VARCHAR)) <> '' GROUP BY 1 ORDER BY 2 DESC, 1 ASC LIMIT 4`,
      );
      const vVec = topRes.getChildAt(0)!;
      const cVec = topRes.getChildAt(1)!;
      const topBins = Array.from({ length: topRes.numRows }, (_, r) => {
        const count = Number(cVec.get(r) ?? 0);
        return {
          label: String(vVec.get(r) ?? ""),
          count,
          pct: total > 0 ? Math.round((count / total) * 100) : 0,
        };
      });
      result[col.name] = {
        name: col.name,
        missingCount,
        totalCount: total,
        missingPct: total > 0 ? Math.round((missingCount / total) * 1000) / 10 : 0,
        topBins,
      };
    }
    return result;
  } finally {
    await conn.close();
  }
}

export function evaluateCellTone(
  value: string | null,
  colName: string,
  rules: ConditionalRule[],
  highlightMissing: boolean,
): "warn" | "danger" | "ok" | undefined {
  for (const r of rules) {
    if (r.column !== "__all__" && r.column !== colName) continue;
    if (r.condition === "is_missing" && (value === null || value.trim() === "")) return r.tone;
    if (value === null) continue;
    if (r.condition === "equals" && value.toLowerCase() === r.value.toLowerCase()) return r.tone;
    if (r.condition === "contains" && r.value && value.toLowerCase().includes(r.value.toLowerCase())) return r.tone;
    if (r.condition === "gt" || r.condition === "lt") {
      const a = Number(value);
      const b = Number(r.value);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        if (r.condition === "gt" && a > b) return r.tone;
        if (r.condition === "lt" && a < b) return r.tone;
      }
    }
  }
  if (highlightMissing) {
    if (value === null || value.trim() === "") return "warn";
    if (value !== value.trim()) return "warn";
  }
  return undefined;
}

function findMatchPredicate(colExpr: string, spec: FindReplaceSpec): string {
  const asStr = `CAST(${colExpr} AS VARCHAR)`;
  if (spec.onlyNulls) return `(${colExpr} IS NULL OR trim(${asStr}) = '')`;
  const needle = literal(spec.find);
  if (spec.exactCell) {
    return spec.matchCase
      ? `${colExpr} IS NOT NULL AND ${asStr} = ${needle}`
      : `${colExpr} IS NOT NULL AND lower(${asStr}) = lower(${needle})`;
  }
  return spec.matchCase
    ? `${colExpr} IS NOT NULL AND contains(${asStr}, ${needle})`
    : `${colExpr} IS NOT NULL AND contains(lower(${asStr}), lower(${needle}))`;
}

function replaceExpr(colExpr: string, colType: string, spec: FindReplaceSpec): string {
  const pred = findMatchPredicate(colExpr, spec);
  const asStr = `CAST(${colExpr} AS VARCHAR)`;
  let replacedStr: string;
  if (spec.onlyNulls || spec.exactCell) {
    replacedStr = literal(spec.replace);
  } else if (spec.matchCase) {
    replacedStr = `replace(${asStr}, ${literal(spec.find)}, ${literal(spec.replace)})`;
  } else {
    // Case-insensitive literal replacement using DuckDB regexp_replace with escaped regex pattern.
    const escaped = spec.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const escapedReplace = spec.replace.replaceAll("\\", "\\\\");
    replacedStr = `regexp_replace(${asStr}, ${literal("(?i)" + escaped)}, ${literal(escapedReplace)}, 'g')`;
  }
  const target = safeType(colType);
  const castTarget = /VARCHAR|TEXT|STRING|CHAR/i.test(target)
    ? replacedStr
    : `try_cast(${replacedStr} AS ${target})`;
  return `CASE WHEN ${pred} THEN ${castTarget} ELSE ${colExpr} END`;
}

export async function previewFindReplace(data: Dataset, spec: FindReplaceSpec): Promise<EditPreviewSummary> {
  if (!spec.onlyNulls && spec.find === "") {
    throw new Error("Enter text to find, or enable 'Fill empty/NULL cells only'.");
  }
  await ensureTable(data);
  const targetCols = spec.column === "__all__"
    ? data.columns
    : data.columns.filter(c => c.name === spec.column);
  if (!targetCols.length) throw new Error("Choose a valid column for Find & Replace.");

  const conn = await (await database()).connect();
  try {
    const rowPreds = targetCols.map(c => findMatchPredicate(identifier(c.name), spec));
    const whereAny = rowPreds.join(" OR ");
    const countRes = await conn.query(`SELECT count(*) FROM ${table(data.id)} WHERE ${whereAny}`);
    const affectedRows = Number(countRes.getChildAt(0)!.get(0) ?? 0);

    let affectedCells = 0;
    const samples: EditPreviewSummary["samples"] = [];
    const hasRowIdCol = data.columns.some(c => c.name.toLowerCase() === "rowid");

    for (const c of targetCols) {
      const cid = identifier(c.name);
      const pred = findMatchPredicate(cid, spec);
      const cnt = Number((await conn.query(`SELECT count(*) FROM ${table(data.id)} WHERE ${pred}`)).getChildAt(0)!.get(0) ?? 0);
      affectedCells += cnt;
      if (samples.length < 10 && cnt > 0) {
        const ridSel = hasRowIdCol ? "NULL::INTEGER AS __rid" : "rowid AS __rid";
        const sampRes = await conn.query(
          `SELECT ${ridSel}, CAST(${cid} AS VARCHAR) AS b, CAST(${replaceExpr(cid, c.type, spec)} AS VARCHAR) AS a FROM ${table(data.id)} WHERE ${pred} LIMIT ${10 - samples.length}`,
        );
        const rVec = sampRes.getChildAt(0)!;
        const bVec = sampRes.getChildAt(1)!;
        const aVec = sampRes.getChildAt(2)!;
        for (let i = 0; i < sampRes.numRows; i++) {
          const ridVal = rVec.get(i);
          samples.push({
            rowId: ridVal == null ? -1 : Number(ridVal),
            column: c.name,
            before: bVec.get(i) as string | null,
            after: aVec.get(i) as string | null,
          });
        }
      }
    }

    return {
      affectedCells,
      affectedRows,
      samples,
      description: spec.onlyNulls
        ? `Fill ${affectedCells} empty cell(s) across ${affectedRows} row(s) with "${spec.replace}"`
        : `Replace "${spec.find}" with "${spec.replace}" in ${affectedCells} cell(s) (${affectedRows} row(s))`,
    };
  } finally {
    await conn.close();
  }
}

export async function commitDataEdits(
  data: Dataset,
  opts: { edits?: PendingCellEdit[]; findReplace?: FindReplaceSpec; operationLabel: string; affectedCount?: number },
): Promise<{ dataset: Dataset; file: File }> {
  await ensureTable(data);
  const db = await database();
  const conn = await db.connect();
  const parquetPath = crypto.randomUUID() + ".parquet";

  try {
    const edits = opts.edits ?? [];
    if (edits.length > 0 && data.columns.some(c => c.name.toLowerCase() === "rowid")) {
      throw new Error("Cell editing is unavailable when a column is literally named 'rowid'. Use Find & Replace or Cleaning Studio.");
    }

    // Validate typed cell edits upfront so we fail cleanly before exporting.
    for (const edit of edits) {
      if (!Number.isSafeInteger(edit.rowId) || edit.rowId < 0) {
        throw new Error(`Invalid row index: ${edit.rowId}`);
      }
      const col = data.columns.find(c => c.name === edit.column);
      if (!col) throw new Error(`Unknown column: ${edit.column}`);
      const target = safeType(col.type);
      if (edit.newValue !== null && edit.newValue !== "" && !/VARCHAR|TEXT|STRING|CHAR/i.test(target)) {
        const chk = await conn.query(`SELECT try_cast(${literal(edit.newValue)} AS ${target}) IS NOT NULL`);
        if (!chk.getChildAt(0)!.get(0)) {
          throw new Error(`Value "${edit.newValue}" cannot convert to ${target} in column "${col.name}".`);
        }
      }
    }

    const byCol = new Map<string, PendingCellEdit[]>();
    for (const e of edits) {
      const list = byCol.get(e.column) ?? [];
      list.push(e);
      byCol.set(e.column, list);
    }

    const projection = data.columns.map(col => {
      const cid = identifier(col.name);
      const target = safeType(col.type);
      let expr = cid;
      if (opts.findReplace && (opts.findReplace.column === "__all__" || opts.findReplace.column === col.name)) {
        expr = replaceExpr(expr, col.type, opts.findReplace);
      }
      const colEdits = byCol.get(col.name);
      if (colEdits?.length) {
        const branches = colEdits.map(ce => {
          const valSql = ce.newValue === null || (ce.newValue === "" && !/VARCHAR|TEXT|STRING|CHAR/i.test(target))
            ? `CAST(NULL AS ${target})`
            : /VARCHAR|TEXT|STRING|CHAR/i.test(target)
              ? literal(ce.newValue)
              : `CAST(${literal(ce.newValue)} AS ${target})`;
          return `WHEN rowid = ${ce.rowId} THEN ${valSql}`;
        }).join(" ");
        expr = `CASE ${branches} ELSE ${expr} END`;
      }
      return `${expr} AS ${cid}`;
    }).join(", ");

    await conn.query(`COPY (SELECT ${projection} FROM ${table(data.id)}) TO ${literal(parquetPath)} (FORMAT PARQUET)`);
    const bytes = await db.copyFileToBuffer(parquetPath);
    const outName = data.name.replace(/\.[^.]+$/, "") + ".parquet";
    const file = new File([new Uint8Array(bytes)], outName, { type: "application/octet-stream" });
    const inspected = await inspect(file);
    const dataset: Dataset = {
      ...inspected,
      name: data.name,
      projectId: data.projectId,
      retailDemo: data.retailDemo,
      description: data.description,
      sheet: data.sheet,
      workbookName: data.workbookName,
      workbookSheetIndex: data.workbookSheetIndex,
      workbookRange: data.workbookRange,
      workbookTableName: data.workbookTableName,
      workbookTableRole: data.workbookTableRole,
      beginnerGoal: data.beginnerGoal,
      beginnerDomain: data.beginnerDomain,
      fingerprint: data.fingerprint,
      parentId: data.id,
      rootOriginalId: data.rootOriginalId ?? data.id,
      step: { label: opts.operationLabel, affected: opts.affectedCount ?? edits.length, at: Date.now() },
      isDerived: data.isDerived,
      dependsOn: data.dependsOn,
    };
    return { dataset, file };
  } finally {
    try { await db.dropFile(parquetPath); } finally { await conn.close(); }
  }
}

/** After row removals, offset comparisons would highlight unrelated transactions.
 * Only compare keys that resolve to one distinct original record. */
export async function originalTransactions(raw: Dataset, current: Dataset, rows: (string|null)[][]) {
  const key = raw.columns.find(c=>/^(order|transaction|invoice)[ _](id|number|no)$/i.test(c.name));
  const index = current.columns.findIndex(c=>c.name===key?.name);
  if (!key || index<0) return [];
  const keys = [...new Set(rows.map(row=>row[index]).filter((v): v is string=>!!v))];
  if (!keys.length) return [];
  const match = await query(raw,`SELECT DISTINCT * FROM ${table(raw.id)}
    WHERE CAST(${identifier(key.name)} AS VARCHAR) IN (${keys.map(literal).join(",")})`);
  const position = raw.columns.indexOf(key);
  const unique = new Map<string,(string|null)[]>();
  for (const row of match.rows) {
    const value = row[position]!;
    unique.set(value,unique.has(value) ? [] : row);
  }
  return rows.map(row=>unique.get(row[index] ?? "") ?? []);
}

export interface ComparisonReport {
  rawName: string;
  currentName: string;
  rawRows: number;
  currentRows: number;
  addedColumns: string[];
  removedColumns: string[];
  columns: string[];
  rawSample: (string | null)[][];
  currentSample: (string | null)[][];
}

export async function compareDatasets(raw: Dataset, current: Dataset): Promise<ComparisonReport> {
  await Promise.all([ensureTable(raw), ensureTable(current)]);
  const rawNames = new Set(raw.columns.map(c => c.name));
  const curNames = new Set(current.columns.map(c => c.name));
  const addedColumns = current.columns.filter(c => !rawNames.has(c.name)).map(c => c.name);
  const removedColumns = raw.columns.filter(c => !curNames.has(c.name)).map(c => c.name);

  const conn = await (await database()).connect();
  try {
    const fetchSample = async (ds: Dataset) => {
      if (!ds.columns.length) return [];
      const proj = ds.columns.map((c, i) => `CAST(${identifier(c.name)} AS VARCHAR) AS c${i}`).join(", ");
      const res = await conn.query(`SELECT ${proj} FROM ${table(ds.id)} LIMIT 12`);
      const vecs = ds.columns.map((_, i) => res.getChildAt(i)!);
      return Array.from({ length: res.numRows }, (_, r) => vecs.map(v => v.get(r) as string | null));
    };
    const [rawSample, currentSample] = await Promise.all([fetchSample(raw), fetchSample(current)]);
    return {
      rawName: raw.name + (raw.step ? ` (${raw.step.label})` : " (Original)"),
      currentName: current.name + (current.step ? ` (${current.step.label})` : ""),
      rawRows: raw.rowCount,
      currentRows: current.rowCount,
      addedColumns,
      removedColumns,
      columns: current.columns.map(c => c.name),
      rawSample,
      currentSample,
    };
  } finally {
    await conn.close();
  }
}
