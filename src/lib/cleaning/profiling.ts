import type { Dataset } from "@/lib/storage/catalog";
import { database, ensureTable, identifier, literal, table } from "@/lib/database/engine";
import type { ColumnProfileSummary, ProfileSnapshot, QualityRule } from "@/types/data";

const NUMERIC_RE = /^(U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|FLOAT|DOUBLE|DECIMAL)/i;
const DATE_RE = /^(DATE|TIMESTAMP)/i;
const trimmed = (col: string) => `regexp_replace(${col}, '^\\s+|\\s+$', '', 'g')`;
const missingCond = (col: string, type: string) =>
  /VARCHAR|TEXT|STRING/i.test(type) ? `(${col} IS NULL OR ${trimmed(col)} = '')` : `${col} IS NULL`;

const piiChecks: [string, string][] = [
  ["Email", "^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$"],
  ["Phone", "^(\\+?\\d{1,3}[\\s-]?)?(\\(?\\d{3}\\)?[\\s.-]?)\\d{3}[\\s.-]?\\d{4}$"],
  ["PAN ID", "^[A-Z]{5}[0-9]{4}[A-Z]$"],
  ["Aadhaar-like 12-digit", "^[2-9]\\d{3}[\\s-]?\\d{4}[\\s-]?\\d{4}$"],
  ["Card-like 16-digit", "^(?:\\d[ -]*?){13,16}$"],
];

export interface ProfilingIssue {
  id: string;
  column: string;
  kind: "missing" | "whitespace" | "duplicates" | "fuzzy_duplicates" | "inconsistent_type" | "inconsistent_categories" | "outliers" | "empty_column" | "pii";
  severity: "high" | "medium" | "low";
  title: string;
  description: string;
  affectedCount: number;
  suggestedOp: string;
  suggestedValue?: string;
  whereSql: string;
}

export interface QualityRuleResult {
  ruleId: string;
  passed: boolean;
  failedCount: number;
  failedPct: number;
  whereSql: string;
  error?: string;
}

function fmtNum(v: unknown, decimals = 2): string | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(decimals);
}

function fuzzyParts(data: Dataset) {
  const isTextCol = (c: { name: string; type: string }) => /VARCHAR|TEXT|STRING/i.test(c.type);
  const nonKeyDescriptive = data.columns.filter(c => {
    if (!isTextCol(c)) return false;
    const words = c.name.toLowerCase().replace(/[_-]+/g, " ");
    return !/\b(id|uuid|code|sku|date|time|timestamp|status|method|channel|type|region|warehouse|country|currency)\b/.test(words);
  });
  // Compare spelling only within identical record context. A repeated name
  // in two different transactions is never evidence of a duplicate.
  const fields = nonKeyDescriptive.slice(0, 2);
  if (!fields.length) {
    return {
      sample: `SELECT '' AS k FROM ${table(data.id)} WHERE false`,
      keys: `SELECT '' AS k FROM ${table(data.id)} WHERE false`,
      where: "false",
    };
  }
  const context = data.columns.filter(c => !fields.includes(c));
  if (!context.length) return { sample: "SELECT '' AS k WHERE false", keys: "SELECT '' AS k WHERE false", where: "false" };
  const ctxCols = context.map((c, idx) => `${identifier(c.name)} AS ctx_${idx}`).join(", ");
  const present = context.map(c => identifier(c.name) + " IS NOT NULL").join(" OR ");
  const key = fields.map(c => `lower(trim(coalesce(${identifier(c.name)}, '')))`).join(" || '|' || ");
  const srcKey = fields.map(c => `lower(trim(coalesce(src.${identifier(c.name)}, '')))`).join(" || '|' || ");
  const orderCols = data.columns.map(c => identifier(c.name)).join(", ");
  const sample = `SELECT ${key} AS k, ${ctxCols} FROM ${table(data.id)} WHERE (${present}) AND length(${key}) > 3 ORDER BY ${orderCols} LIMIT 400`;
  const ctxMatch = context.map((_, idx) => `a.ctx_${idx} IS NOT DISTINCT FROM b.ctx_${idx}`).join(" AND ");
  const matches = `${ctxMatch} AND a.k <> b.k AND abs(length(a.k)-length(b.k)) <= 3 AND regexp_replace(a.k, '[0-9]+', '', 'g') <> regexp_replace(b.k, '[0-9]+', '', 'g') AND jaro_winkler_similarity(a.k,b.k) >= 0.92`;
  const keys = `WITH s AS (${sample}) SELECT a.k, ${context.map((_, idx) => `a.ctx_${idx}`).join(", ")} FROM s a WHERE EXISTS (SELECT 1 FROM s b WHERE ${matches})`;
  const srcMatch = context.map((c, idx) => `src.${identifier(c.name)} IS NOT DISTINCT FROM fz.ctx_${idx}`).join(" AND ");
  return { sample, keys, where: `EXISTS (SELECT 1 FROM (${keys}) fz WHERE fz.k IS NOT DISTINCT FROM (${srcKey}) AND ${srcMatch})` };
}

export async function computeDeepProfile(data: Dataset): Promise<ProfileSnapshot> {
  await ensureTable(data);
  const conn = await (await database()).connect();
  const source = table(data.id);

  try {
    const distinctRes = await conn.query(`SELECT count(*) FROM (SELECT DISTINCT * FROM ${source})`);
    const duplicates = Math.max(0, data.rowCount - Number(distinctRes.getChildAt(0)!.get(0) ?? 0));

    let emptyRows = 0;
    if (data.columns.length > 0 && data.rowCount > 0) {
      const allEmptyPred = data.columns.map(c => missingCond(identifier(c.name), c.type)).join(" AND ");
      const erRes = await conn.query(`SELECT count(*) FROM ${source} WHERE ${allEmptyPred}`);
      emptyRows = Number(erRes.getChildAt(0)!.get(0) ?? 0);
    }

    const fuzzy = fuzzyParts(data);
    const counts = await conn.query(`SELECT (SELECT count(*) FROM (${fuzzy.sample})), (SELECT count(*) FROM (${fuzzy.keys}))`);
    const fuzzySampleSize = Number(counts.getChildAt(0)!.get(0));
    const fuzzyDuplicatesSampled = Number(counts.getChildAt(1)!.get(0));

    const columns: ColumnProfileSummary[] = [];
    const primaryKeyCandidates: string[] = [];

    for (const { name, type } of data.columns) {
      const col = identifier(name);
      const isText = /VARCHAR|TEXT|STRING/i.test(type);
      const isNum = NUMERIC_RE.test(type);
      const isDate = DATE_RE.test(type);
      const present = `NOT (${missingCond(col, type)})`;
      const count = (cond: string) => `count(*) FILTER (WHERE ${cond})`;
      const formats = ["DOUBLE", "DATE", "BOOLEAN"];
      const matches = formats.map(t => (isText ? count(`${present} AND try_cast(${col} AS ${t}) IS NOT NULL`) : "0"));
      const qualified = "src." + col;
      const finiteCol = `CASE WHEN isfinite(${col}::DOUBLE) THEN ${col}::DOUBLE END`;
      const bounds = isNum
        ? ` CROSS JOIN (SELECT quantile_cont(${finiteCol}, 0.25) q1, quantile_cont(${finiteCol}, 0.75) q3 FROM ${source}) bounds`
        : "";

      const baseRes = await conn.query(
        `SELECT ${count(missingCond(qualified, type))}, count(DISTINCT ${qualified}),
          ${isText ? count(`${qualified} <> ${trimmed(qualified)}`) : "0"},
          ${matches.join(", ")},
          ${isNum ? count(`isfinite(${qualified}::DOUBLE) AND (${qualified}::DOUBLE < bounds.q1 - 1.5 * (bounds.q3 - bounds.q1) OR ${qualified}::DOUBLE > bounds.q3 + 1.5 * (bounds.q3 - bounds.q1))`) : "0"}
         FROM ${source} src${bounds}`,
      );
      const [absent, unique, whitespace, nums, dates, bools, outliers] = Array.from({ length: 7 }, (_, i) =>
        Number(baseRes.getChildAt(i)!.get(0) ?? 0),
      );
      const populated = Math.max(0, data.rowCount - absent);
      const counts = [nums, dates, bools];
      const most = Math.max(...counts);
      const inconsistent = most > populated / 2 ? populated - most : 0;
      const emptyPct = data.rowCount > 0 ? Math.round((absent / data.rowCount) * 1000) / 10 : 0;
      const validPct = data.rowCount > 0 ? Math.max(0, Math.round(((populated - inconsistent) / data.rowCount) * 1000) / 10) : 0;

      if (data.rowCount > 0 && absent === 0 && unique === data.rowCount) {
        primaryKeyCandidates.push(name);
      }

      // Top values + mode
      const topRes = await conn.query(
        `SELECT CAST(${col} AS VARCHAR) AS val, count(*) AS cnt FROM ${source} WHERE ${present} GROUP BY 1 ORDER BY 2 DESC, 1 ASC LIMIT 6`,
      );
      const topValues = Array.from({ length: topRes.numRows }, (_, r) => ({
        value: String(topRes.getChildAt(0)!.get(r) ?? ""),
        count: Number(topRes.getChildAt(1)!.get(r) ?? 0),
      }));
      const mode = topValues[0]?.value ?? null;

      let min: string | null = null;
      let max: string | null = null;
      let mean: string | null = null;
      let median: string | null = null;
      let stddev: string | null = null;
      let variance: string | null = null;
      let q1: string | null = null;
      let q3: string | null = null;
      let minLen: number | null = null;
      let avgLen: number | null = null;
      let maxLen: number | null = null;
      let dateFormat: string | null = null;
      let histogram: { bin: string; count: number }[] | undefined;
      let variantEdits = 0;
      let categoryVariants: string[][] | undefined;
      let piiCount: number | undefined;
      let piiHints: string[] | undefined;

      if (isNum && populated > 0) {
        const sRes = await conn.query(
          `SELECT min(${finiteCol}), max(${finiteCol}), avg(${finiteCol}), median(${finiteCol}),
                  stddev_samp(${finiteCol}), var_samp(${finiteCol}),
                  quantile_cont(${finiteCol}, 0.25), quantile_cont(${finiteCol}, 0.75)
           FROM ${source} WHERE ${present}`,
        );
        min = fmtNum(sRes.getChildAt(0)!.get(0));
        max = fmtNum(sRes.getChildAt(1)!.get(0));
        mean = fmtNum(sRes.getChildAt(2)!.get(0));
        median = fmtNum(sRes.getChildAt(3)!.get(0));
        stddev = fmtNum(sRes.getChildAt(4)!.get(0));
        variance = fmtNum(sRes.getChildAt(5)!.get(0));
        const rawQ1 = sRes.getChildAt(6)!.get(0);
        const rawQ3 = sRes.getChildAt(7)!.get(0);
        q1 = rawQ1 == null ? null : String(rawQ1);
        q3 = rawQ3 == null ? null : String(rawQ3);

        const minVal = Number(sRes.getChildAt(0)!.get(0));
        const maxVal = Number(sRes.getChildAt(1)!.get(0));
        if (Number.isFinite(minVal) && Number.isFinite(maxVal) && maxVal > minVal) {
          const buckets = 8;
          const step = (maxVal - minVal) / buckets;
          const hRes = await conn.query(
            `SELECT LEAST(${buckets - 1}, GREATEST(0, floor((${col}::DOUBLE - ${minVal}) / ${step})))::INTEGER AS b, count(*) AS cnt
             FROM ${source} WHERE ${present} AND isfinite(${col}::DOUBLE) GROUP BY 1 ORDER BY 1`,
          );
          const countMap = new Map<number, number>();
          for (let r = 0; r < hRes.numRows; r++) {
            countMap.set(Number(hRes.getChildAt(0)!.get(r)), Number(hRes.getChildAt(1)!.get(r)));
          }
          histogram = Array.from({ length: buckets }, (_, b) => {
            const lo = minVal + b * step;
            const hi = lo + step;
            return { bin: `${fmtNum(lo, 1)}–${fmtNum(hi, 1)}`, count: countMap.get(b) ?? 0 };
          });
        }
      } else if (isDate && populated > 0) {
        const dRes = await conn.query(`SELECT min(CAST(${col} AS VARCHAR)), max(CAST(${col} AS VARCHAR)) FROM ${source} WHERE ${present}`);
        min = (dRes.getChildAt(0)!.get(0) as string | null) ?? null;
        max = (dRes.getChildAt(1)!.get(0) as string | null) ?? null;
        dateFormat = "ISO 8601 / Parsed Date";
      } else if (isText && populated > 0) {
        const lRes = await conn.query(
          `SELECT min(length(${col})), round(avg(length(${col})), 1), max(length(${col})) FROM ${source} WHERE ${present}`,
        );
        minLen = Number(lRes.getChildAt(0)!.get(0) ?? 0);
        avgLen = Number(lRes.getChildAt(1)!.get(0) ?? 0);
        maxLen = Number(lRes.getChildAt(2)!.get(0) ?? 0);

        // Date format sniffing on text values
        const dfRes = await conn.query(
          `SELECT
             count(*) FILTER (WHERE regexp_matches(${col}, '^\\d{4}-\\d{2}-\\d{2}$')),
             count(*) FILTER (WHERE regexp_matches(${col}, '^\\d{1,2}/\\d{1,2}/\\d{2,4}$')),
             count(*) FILTER (WHERE regexp_matches(${col}, '^\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}'))
           FROM ${source} WHERE ${present}`,
        );
        const iso = Number(dfRes.getChildAt(0)!.get(0) ?? 0);
        const slash = Number(dfRes.getChildAt(1)!.get(0) ?? 0);
        const ts = Number(dfRes.getChildAt(2)!.get(0) ?? 0);
        if ([iso,slash,ts].filter(n=>n>0).length>1) dateFormat = "Mixed date formats · ISO dates "+iso+", slash dates "+slash+", timestamps "+ts;
        else if (iso >= populated * 0.6) dateFormat = "YYYY-MM-DD";
        else if (slash >= populated * 0.6) dateFormat = "MM/DD/YYYY or DD/MM/YYYY";
        else if (ts >= populated * 0.6) dateFormat = "Timestamp";

        // Category casing/whitespace variant clusters (if cardinality is reasonable)
        if (unique > 1 && unique <= 500) {
          // Prefer the most frequent observed spelling. Break ties by
          // first appearance, and count cells that would actually change.
          const values = await conn.query(
            `WITH labels AS (
               SELECT ${col} AS label, row_number() OVER () AS pos FROM ${source} WHERE ${present}
             )
             SELECT lower(${trimmed("label")}) AS norm, label, count(*) AS n
             FROM labels GROUP BY 1, 2 ORDER BY 1, 3 DESC, min(pos)`,
          );
          const groups = new Map<string, { label: string; n: number }[]>();
          for (const row of values.toArray()) {
            const group = groups.get(row.norm) ?? [];
            group.push({ label: row.label, n: Number(row.n) });
            groups.set(row.norm, group);
          }
          categoryVariants = [];
          for (const group of groups.values()) {
            if (group.length < 2) continue;
            const target = group[0].label.trim();
            categoryVariants.push([target, ...group.filter(v => v.label !== target).map(v => v.label)]);
            for (const v of group) if (v.label !== target) variantEdits += v.n;
          }
        }
      }
      if ((isNum || isText) && populated > 0) {
        // Local PII heuristic regex checks (advisory only)
        const hints: string[] = [];
        for (const [label, pat] of piiChecks) {
          const pr = await conn.query(
            `SELECT count(*) FROM ${source} WHERE ${present} AND regexp_matches(${trimmed(`CAST(${col} AS VARCHAR)`)}, ${literal(pat)})`,
          );
          const matched = Number(pr.getChildAt(0)!.get(0) ?? 0);
          if (matched > 0) {
            hints.push(`${label} (${matched})`);
          }
        }
        if (hints.length) {
          piiHints = hints;
          const predicates=piiChecks.map(([,pat])=>`regexp_matches(trim(CAST(${col} AS VARCHAR)),${literal(pat)})`);
          piiCount=Number((await conn.query(`SELECT count(*) FROM ${source} WHERE ${predicates.join(" OR ")}`)).getChildAt(0)!.get(0));
        }
      }

      columns.push({
        name,
        type,
        absent,
        emptyPct,
        validPct,
        unique,
        whitespace,
        outliers,
        inconsistent,
        expected: formats[counts.indexOf(most)],
        min,
        max,
        mean,
        median,
        mode,
        stddev,
        variance,
        q1,
        q3,
        minLen,
        avgLen,
        maxLen,
        dateFormat,
        piiHints, piiCount,
        topValues,
        histogram,
        categoryVariants, variantEdits,
      });
    }

    const emptyColumns = columns.filter(c => c.absent === data.rowCount && data.rowCount > 0).length;
    const checks = data.rowCount * (data.columns.length * 4 + 1);
    const issues = columns.reduce((sum, c) => sum + c.absent + c.whitespace + c.inconsistent + c.outliers, duplicates);
    const score = checks ? Math.max(0, Math.min(100, Math.round(100 * (1 - issues / checks)))) : null;

    return {
      computedAt: Date.now(),
      rowCount: data.rowCount,
      colCount: data.columns.length,
      emptyRows,
      emptyColumns,
      duplicates,
      fuzzyDuplicatesSampled,
      fuzzySampleSize,
      primaryKeyCandidates,
      score,
      columns,
    };
  } finally {
    await conn.close();
  }
}

export function buildRecommendations(snap: ProfileSnapshot, data: Dataset): ProfilingIssue[] {
  const columnsMeta = data.columns;
  const list: ProfilingIssue[] = [];

  if (snap.duplicates > 0) {
    list.push({
      id: "dup-exact",
      column: columnsMeta[0]?.name ?? "",
      kind: "duplicates",
      severity: "high",
      title: `${snap.duplicates} exact duplicate row(s)`,
      description: "Rows with identical values across every column.",
      affectedCount: snap.duplicates,
      suggestedOp: "Remove duplicates",
      whereSql: `(SELECT count(*) FROM ${table(data.id)} other WHERE ${columnsMeta.map(c => `other.${identifier(c.name)} IS NOT DISTINCT FROM src.${identifier(c.name)}`).join(" AND ")}) > 1`,
    });
  }

  if (snap.fuzzyDuplicatesSampled > 0) {
    list.push({
      id: "dup-fuzzy",
      column: columnsMeta.find(c=>/VARCHAR|TEXT|STRING/i.test(c.type))?.name ?? "",
      kind: "fuzzy_duplicates",
      severity: "medium",
      title: `${snap.fuzzyDuplicatesSampled} fuzzy near-duplicate candidate(s) (in ${snap.fuzzySampleSize}-row sample)`,
      description: "Similar text records that differ slightly by spelling, punctuation, or spacing.",
      affectedCount: snap.fuzzyDuplicatesSampled,
      suggestedOp: "Fuzzy duplicate merge",
      whereSql: fuzzyParts(data).where,
    });
  }

  for (const col of snap.columns) {
    const metaType = columnsMeta.find(m => m.name === col.name)?.type ?? col.type;
    const cid = identifier(col.name);
    if (snap.rowCount > 0 && col.absent === snap.rowCount) {
      list.push({
        id: `empty-${col.name}`,
        column: col.name,
        kind: "empty_column",
        severity: "medium",
        title: `Completely empty column: ${col.name}`,
        description: "100% of rows in this column are NULL or blank.",
        affectedCount: col.absent,
        suggestedOp: "Remove column",
        whereSql: "true",
      });
    } else if (col.absent > 0) {
      const isNum = NUMERIC_RE.test(metaType);
      list.push({
        id: `missing-${col.name}`,
        column: col.name,
        kind: "missing",
        severity: col.emptyPct > 20 ? "high" : "medium",
        title: `${col.absent} missing value(s) in ${col.name} (${col.emptyPct}%)`,
        description: isNum
          ? "Fill missing values with mean/median/custom or drop incomplete rows."
          : "Fill missing text values with mode/custom text or drop incomplete rows.",
        affectedCount: col.absent,
        suggestedOp: isNum ? "Fill missing (median)" : "Fill missing values",
        suggestedValue: isNum ? "" : col.mode ?? "Unknown",
        whereSql: missingCond(cid, metaType),
      });
    }

    if (col.whitespace > 0) {
      list.push({
        id: `ws-${col.name}`,
        column: col.name,
        kind: "whitespace",
        severity: "medium",
        title: `${col.whitespace} leading/trailing spaces in ${col.name}`,
        description: "Whitespace prevents accurate grouping, joins, and filtering.",
        affectedCount: col.whitespace,
        suggestedOp: "Trim whitespace",
        whereSql: `${cid} <> ${trimmed(cid)}`,
      });
    }

    if (col.categoryVariants?.length) {
      list.push({
        id: `var-${col.name}`,
        column: col.name,
        kind: "inconsistent_categories",
        severity: "medium",
        title: `${col.categoryVariants.length} inconsistent category casing/spacing group(s) in ${col.name}`,
        description: `Examples: ${col.categoryVariants[0].slice(0, 3).join(" / ")}`,
        affectedCount: col.variantEdits ?? 0,
        suggestedValue: JSON.stringify(col.categoryVariants.map(([target]) => target)),
        suggestedOp: "Standardize categories",
        whereSql: `${cid} IN (${col.categoryVariants.flatMap(group => group.slice(1)).map(literal).join(", ")})`,
      });
    }

    if (col.inconsistent > 0 && ["DOUBLE","DATE","BOOLEAN"].includes(col.expected)) {
      list.push({
        id: `type-${col.name}`,
        column: col.name,
        kind: "inconsistent_type",
        severity: "high",
        title: `${col.inconsistent} non-${col.expected} value(s) in ${col.name}`,
        description: `Text column looks predominantly ${col.expected} but contains non-conforming entries.`,
        affectedCount: col.inconsistent,
        suggestedOp: "Convert type",
        suggestedValue: col.expected,
        whereSql: `NOT (${missingCond(cid, metaType)}) AND try_cast(${cid} AS ${col.expected}) IS NULL`,
      });
    }

    if (col.outliers > 0 && col.q1 != null && col.q3 != null) {
      const q1n = Number(col.q1);
      const q3n = Number(col.q3);
      const iqr = q3n - q1n;
      const lo = q1n - 1.5 * iqr;
      const hi = q3n + 1.5 * iqr;
      list.push({
        id: `out-${col.name}`,
        column: col.name,
        kind: "outliers",
        severity: "low",
        title: `${col.outliers} statistical outlier(s) in ${col.name}`,
        description: `Values outside 1.5×IQR [${fmtNum(lo)} .. ${fmtNum(hi)}].`,
        affectedCount: col.outliers,
        suggestedOp: "Inspect outliers",
        whereSql: `(${cid}::DOUBLE < ${lo} OR ${cid}::DOUBLE > ${hi})`,
      });
    }

    if (col.piiHints?.length) {
      list.push({
        id: `pii-${col.name}`,
        column: col.name,
        kind: "pii",
        severity: "low",
        title: `Possible sensitive data in ${col.name}: ${col.piiHints.join(", ")}`,
        description: "Detected by local regex pattern heuristics (may include false positives). Mask or drop before sharing.",
        affectedCount: col.piiCount ?? snap.rowCount,
        suggestedOp: "Mask column",
        whereSql: piiChecks.map(([,pat])=>`regexp_matches(trim(CAST(${cid} AS VARCHAR)),${literal(pat)})`).join(" OR "),
      });
    }
  }

  return list;
}

export async function inspectIssueRows(
  data: Dataset,
  whereSql: string,
  limit = 20,
): Promise<{ columns: string[]; rows: (string | null)[][] }> {
  await ensureTable(data);
  const conn = await (await database()).connect();
  try {
    const proj = data.columns.map((c, i) => `CAST(${identifier(c.name)} AS VARCHAR) AS c${i}`).join(", ");
    const res = await conn.query(`SELECT ${proj} FROM ${table(data.id)} src WHERE ${whereSql} LIMIT ${Math.max(1, Math.min(limit, 50))}`);
    const vecs = data.columns.map((_, i) => res.getChildAt(i)!);
    const rows = Array.from({ length: res.numRows }, (_, r) => vecs.map(v => v.get(r) as string | null));
    return { columns: data.columns.map(c => c.name), rows };
  } finally {
    await conn.close();
  }
}

export async function inspectIssueCellIndices(
  data: Dataset,
  whereSql: string,
  limit = 25,
): Promise<number[]> {
  await ensureTable(data);
  const conn = await (await database()).connect();
  try {
    const res = await conn.query(`SELECT rowid::INTEGER AS r FROM ${table(data.id)} src WHERE ${whereSql} ORDER BY r LIMIT ${Math.max(1, Math.min(limit, 100))}`);
    const col = res.getChildAt(0);
    if (!col) return [];
    return Array.from({ length: res.numRows }, (_, i) => Number(col.get(i))).filter(n => Number.isFinite(n) && n >= 0);
  } catch {
    return [];
  } finally {
    await conn.close();
  }
}

export async function evaluateQualityRule(data: Dataset, rule: QualityRule): Promise<QualityRuleResult> {
  await ensureTable(data);
  const colMeta = data.columns.find(c => c.name === rule.column);
  if (!colMeta) {
    return { ruleId: rule.id, passed: false, failedCount: 0, failedPct: 0, whereSql: "false", error: `Unknown column: ${rule.column}` };
  }
  const cid = identifier(colMeta.name);
  let failPred = "false";

  switch (rule.kind) {
    case "required":
      failPred = missingCond(cid, colMeta.type);
      break;
    case "unique":
      failPred = `(${missingCond(cid,colMeta.type)} OR ${cid} IN (SELECT ${cid} FROM ${table(data.id)} GROUP BY 1 HAVING count(*)>1))`;
      break;
    case "range": {
      const checks: string[] = [];
      if(rule.min && rule.max && Number(rule.min)>Number(rule.max)) return {ruleId:rule.id,passed:false,failedCount:0,failedPct:0,whereSql:"false",error:"Minimum exceeds maximum."};
      if (rule.min !== undefined && rule.min !== "") {
        const m = Number(rule.min);
        if (!Number.isFinite(m)) return { ruleId: rule.id, passed: false, failedCount: 0, failedPct: 0, whereSql: "false", error: "Minimum must be a finite number." };
        checks.push(`try_cast(${cid} AS DOUBLE) < ${m}`);
      }
      if (rule.max !== undefined && rule.max !== "") {
        const mx = Number(rule.max);
        if (!Number.isFinite(mx)) return { ruleId: rule.id, passed: false, failedCount: 0, failedPct: 0, whereSql: "false", error: "Maximum must be a finite number." };
        checks.push(`try_cast(${cid} AS DOUBLE) > ${mx}`);
      }
      if (!checks.length) return { ruleId: rule.id, passed: false, failedCount: 0, failedPct: 0, whereSql: "false", error: "Specify min and/or max." };
      failPred = `NOT (${missingCond(cid, colMeta.type)}) AND (try_cast(${cid} AS DOUBLE) IS NULL OR NOT isfinite(try_cast(${cid} AS DOUBLE)) OR ${checks.join(" OR ")})`;
      break;
    }
    case "categories": {
      const allowed = (rule.allowed ?? []).map(v => v.trim()).filter(Boolean);
      if (!allowed.length) return { ruleId: rule.id, passed: false, failedCount: 0, failedPct: 0, whereSql: "false", error: "Provide allowed values." };
      const inList = allowed.map(v => literal(v)).join(", ");
      failPred = `NOT (${missingCond(cid, colMeta.type)}) AND CAST(${cid} AS VARCHAR) NOT IN (${inList})`;
      break;
    }
    case "regex": {
      const pat = rule.pattern ?? "";
      if (!pat || pat.length > 200) {
        return { ruleId: rule.id, passed: false, failedCount: 0, failedPct: 0, whereSql: "false", error: "Enter a regex pattern (1–200 chars)." };
      }
      failPred = `NOT (${missingCond(cid, colMeta.type)}) AND NOT regexp_matches(CAST(${cid} AS VARCHAR), ${literal(pat)})`;
      break;
    }
    case "cross_column":
    case "date_order": {
      const second = data.columns.find(c => c.name === rule.secondColumn);
      if (!second) return { ruleId: rule.id, passed: false, failedCount: 0, failedPct: 0, whereSql: "false", error: "Choose second column." };
      const s2 = identifier(second.name);
      const op = rule.operator ?? "<=";
      if (!["<=", "<", ">=", ">", "=", "!="].includes(op)) {
        return { ruleId: rule.id, passed: false, failedCount: 0, failedPct: 0, whereSql: "false", error: "Invalid comparison operator." };
      }
      if (rule.kind === "cross_column") {
        failPred = `${cid} IS NOT NULL AND ${s2} IS NOT NULL AND (try_cast(${cid} AS DOUBLE) ${op} try_cast(${s2} AS DOUBLE)) IS NOT TRUE`;
      } else {
        failPred = `${cid} IS NOT NULL AND ${s2} IS NOT NULL AND (try_cast(${cid} AS TIMESTAMP) ${op} try_cast(${s2} AS TIMESTAMP)) IS NOT TRUE`;
      }
      break;
    }
  }

  const conn = await (await database()).connect();
  try {
    const res = await conn.query(`SELECT count(*) FROM ${table(data.id)} WHERE ${failPred}`);
    const failedCount = Number(res.getChildAt(0)!.get(0) ?? 0);
    return {
      ruleId: rule.id,
      passed: failedCount === 0,
      failedCount,
      failedPct: data.rowCount ? Math.round((failedCount / data.rowCount) * 1000) / 10 : 0,
      whereSql: failPred,
    };
  } catch (e) {
    return {
      ruleId: rule.id,
      passed: false,
      failedCount: 0,
      failedPct: 0,
      whereSql: "false",
      error: e instanceof Error ? e.message : String(e),
    };
  } finally {
    await conn.close();
  }
}
