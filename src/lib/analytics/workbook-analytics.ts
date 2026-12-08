import { numeric, query, type Mapping, type Result } from "@/lib/analytics/analytics";
import { analyzeBeginner, checkQuality, inspectConnectionSafety, type BeginnerAnalysis, type BeginnerQualityItem } from "@/lib/analytics/data-analysis";
import { understandDataset, words, type FieldInterpretation } from "@/lib/analytics/semantic-analysis";
import type { Dataset } from "@/lib/storage/catalog";
import type { Step } from "@/lib/cleaning/cleaning-options";
import { ensureTable, identifier, literal, table } from "@/lib/database/engine";
import { inspectRelationship } from "@/lib/analytics/modeling";
import { freshReport, syncTopSections, type Report, type ReportPage, type Section } from "@/lib/exports/report-model";
import {
  classifyWorkbookTables,
  type TableClassification,
  type WorkbookTableCategory,
} from "./table-classification";
import type { ModelRelationship } from "@/types/data";

export { classifyWorkbookTables, type TableClassification, type WorkbookTableCategory };

const KEY_SYNONYMS: Record<string, string> = {
  emp: "employee",
  staff: "employee",
  worker: "employee",
  dept: "department",
  dep: "department",
  cust: "customer",
  client: "customer",
  prod: "product",
  item: "product",
  ord: "order",
  inv: "invoice",
};

function keyStem(name: string) {
  return words(name)
    .split(" ")
    .filter(w => w && !["id", "code", "no", "number", "num", "key"].includes(w))
    .map(w => KEY_SYNONYMS[w] ?? w)
    .join("");
}

function compatibleKeyType(a: string, b: string) {
  if (a === b) return true;
  const intLike = (t: string) => /INT|BIGINT|SMALLINT|TINYINT|HUGEINT/i.test(t);
  return (intLike(a) && intLike(b)) || (!intLike(a) && !intLike(b));
}

export function currencySymbol(code?: string): string {
  switch ((code ?? "").toUpperCase()) {
    case "INR": return "₹";
    case "USD": return "$";
    case "EUR": return "€";
    case "GBP": return "£";
    case "JPY": return "¥";
    default: return code ? `${code} ` : "";
  }
}

export function formatMoney(value: number, currency?: string, maximumFractionDigits = 0): string {
  const sym = currencySymbol(currency);
  const abs = new Intl.NumberFormat(undefined, { maximumFractionDigits }).format(Math.abs(value));
  return value < 0 ? `−${sym}${abs}` : `${sym}${abs}`;
}

export function formatNumber(value: number, maximumFractionDigits = 2): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits }).format(value);
}

export function activeProjectTables(active: Dataset, allDatasets: Dataset[]): Dataset[] {
  // Scope strictly to active's uploaded workbook (matching workbookName + fingerprint),
  // or solely active's root table for standalone single-sheet / CSV uploads.
  const activeRootId = active.rootOriginalId ?? active.id;
  const activeRoot = allDatasets.find(d => d.id === activeRootId) ?? active;
  const bookKey = activeRoot.workbookName && activeRoot.fingerprint
    ? `${activeRoot.workbookName}::${activeRoot.fingerprint}`
    : undefined;

  const roots = allDatasets
    .filter(d => !d.parentId && (!d.dependsOn || d.dependsOn.length <= 1))
    .filter(d => bookKey
      ? `${d.workbookName ?? ""}::${d.fingerprint ?? ""}` === bookKey
      : d.id === activeRoot.id)
    .sort((a, b) => (a.workbookSheetIndex ?? 999) - (b.workbookSheetIndex ?? 999) || a.name.localeCompare(b.name));

  const picked = roots.map(root => {
    if (active.id === root.id || active.rootOriginalId === root.id) return active;
    const versions = allDatasets.filter(d => d.rootOriginalId === root.id || d.parentId === root.id);
    return versions.sort((a, b) => (b.step?.at ?? 0) - (a.step?.at ?? 0))[0] ?? root;
  });
  return picked.length ? picked : [active];
}

export type ImprovementGroupKind = "duplicates" | "spacing_casing" | "dates_numbers" | "missing_values" | "outliers";

export interface DatasetCleanAction {
  id: string;
  dataset: Dataset;
  column: string;
  title: string;
  explanation: string;
  consequence: string;
  affectedCount: number;
  requiresDecision: boolean;
  steps: Step[];
  previewSqlHint?: string;
}

export interface ConnectionProposal {
  id: string;
  left: Dataset;
  right: Dataset;
  leftColumn: string;
  rightColumn: string;
  cardinality: "1:1" | "1:N" | "N:1" | "N:N";
  matchedLeft: number;
  leftRows: number;
  rightRows: number;
  unmatchedLeft: number;
  manyToManyRisk: boolean;
  alreadySaved: boolean;
  explanation: string;
  safe: boolean;
}

export interface WorkbookImprovements {
  cleanActions: DatasetCleanAction[];
  connections: ConnectionProposal[];
  independentNotes: string[];
  needsReview: boolean;
  hasSafeFixes: boolean;
}

export async function proposeWorkbookImprovements(
  tables: Dataset[],
  existingRelationships: ModelRelationship[],
): Promise<WorkbookImprovements> {
  const cleanActions: DatasetCleanAction[] = [];
  const qualities = await Promise.all(tables.map(async ds => ({ ds, quality: await checkQuality(ds) })));

  for (const { ds, quality } of qualities) {
    const shortName = ds.workbookTableName ?? ds.sheet ?? ds.name;

    // Exact duplicates (MUST require explicit confirmation — never preselected)
    for (const item of quality.items.filter(i => i.issue.kind === "duplicates")) {
      const ch = item.choices[0];
      if (!ch) continue;
      cleanActions.push({
        id: `${ds.id}:${item.issue.id}`,
        dataset: ds,
        column: item.issue.column,
        title: `${shortName}: ${item.issue.affectedCount.toLocaleString()} duplicate ${item.issue.affectedCount === 1 ? "row" : "rows"}`,
        explanation: "Found identical rows across every column.",
        consequence: ch.consequence,
        affectedCount: item.issue.affectedCount,
        requiresDecision: true,
        steps: [ch.step],
        previewSqlHint: item.issue.whereSql,
      });
    }

    // Lossless spacing / invisible character trim (safe to preselect)
    for (const item of quality.items.filter(i => i.issue.kind === "whitespace" && i.choices.length > 0)) {
      const ch = item.choices[0];
      cleanActions.push({
        id: `${ds.id}:ws:${item.issue.column}`,
        dataset: ds,
        column: item.issue.column,
        title: `${shortName} (${item.issue.column}): Extra spacing or hidden characters`,
        explanation: `Leading, trailing, or hidden whitespace in ${item.issue.column} can split identical labels.`,
        consequence: ch.consequence,
        affectedCount: item.issue.affectedCount,
        requiresDecision: false,
        steps: [ch.step],
        previewSqlHint: item.issue.whereSql,
      });
    }

    // Category casing/merging (MUST require explicit confirmation)
    for (const item of quality.items.filter(i => i.issue.kind === "inconsistent_categories" && i.choices.length > 0)) {
      const ch = item.choices[0];
      cleanActions.push({
        id: `${ds.id}:cat:${item.issue.column}`,
        dataset: ds,
        column: item.issue.column,
        title: `${shortName} (${item.issue.column}): Inconsistent capitalization or category variants`,
        explanation: item.issue.description || `Text values in ${item.issue.column} vary in capitalization.`,
        consequence: ch.consequence,
        affectedCount: item.issue.affectedCount,
        requiresDecision: true,
        steps: [ch.step],
        previewSqlHint: item.issue.whereSql,
      });
    }

    // Dates, formula errors, numbers, or currencies stored as text
    for (const item of quality.items.filter((i): i is BeginnerQualityItem => i.issue.kind === "inconsistent_type" && i.choices.length > 0)) {
      const ch = item.choices[0];
      cleanActions.push({
        id: `${ds.id}:${item.issue.id}`,
        dataset: ds,
        column: item.issue.column,
        title: `${shortName} (${item.issue.column}): ${item.title}`,
        explanation: item.explanation,
        consequence: ch.consequence,
        affectedCount: item.issue.affectedCount,
        requiresDecision: Boolean(ch.requiresDecision),
        steps: [ch.step],
        previewSqlHint: item.issue.whereSql,
      });
    }

    // Optional decision items (NEVER auto-checked): missing values & outliers
    for (const item of quality.items.filter(i => i.issue.kind === "missing" || i.issue.kind === "outliers")) {
      const ch = item.choices.find(c => /Unknown|Cap|typical/i.test(c.label)) ?? item.choices[0];
      if (!ch) continue;
      cleanActions.push({
        id: `${ds.id}:${item.issue.id}`,
        dataset: ds,
        column: item.issue.column,
        title: `${shortName} (${item.issue.column}): ${item.issue.kind === "missing" ? "Blank cells" : "Unusual extreme values"}`,
        explanation: item.explanation,
        consequence: item.issue.kind === "missing"
          ? "Recommended to leave blank unless you want blank entries labeled explicitly."
          : ch.consequence,
        affectedCount: item.issue.affectedCount,
        requiresDecision: true,
        steps: [ch.step],
        previewSqlHint: item.issue.whereSql,
      });
    }
  }

  // Pair & validate relationships across workbook tables automatically
  const connections: ConnectionProposal[] = [];
  const semanticsByTable = new Map(tables.map(t => [t.id, understandDataset(t)]));
  const seenPairs = new Set<string>();

  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      const t1 = tables[i];
      const t2 = tables[j];
      const f1 = semanticsByTable.get(t1.id)!.fields.filter(f => f.role === "Identifier");
      const f2 = semanticsByTable.get(t2.id)!.fields.filter(f => f.role === "Identifier");

      for (const k1 of f1) {
        const stem1 = keyStem(k1.name);
        const exact1 = words(k1.name).replaceAll(" ", "");
        const match = f2.find(k2 => {
          if (!compatibleKeyType(k1.type, k2.type)) return false;
          const exact2 = words(k2.name).replaceAll(" ", "");
          return exact1 === exact2 || (stem1 && stem1 === keyStem(k2.name));
        });
        if (!match) continue;

        // Orient many-side (fact) as left and lookup/smaller-side (dimension) as right when clear
        const [left, lCol, right, rCol] = t1.rowCount >= t2.rowCount
          ? [t1, k1.name, t2, match.name]
          : [t2, match.name, t1, k1.name];
        const pairKey = `${left.id}:${lCol}->${right.id}:${rCol}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);

        try {
          const [rel, safety] = await Promise.all([
            inspectRelationship(left, right, [lCol], [rCol]),
            inspectConnectionSafety(left, lCol, right, rCol),
          ]);
          const lName = left.workbookTableName ?? left.sheet ?? left.name;
          const rName = right.workbookTableName ?? right.sheet ?? right.name;
          const alreadySaved = existingRelationships.some(r => r.active &&
            ((r.fromDatasetId === left.id && r.toDatasetId === right.id && r.fromColumns[0] === lCol && r.toColumns[0] === rCol)
              || (r.fromDatasetId === right.id && r.toDatasetId === left.id && r.fromColumns[0] === rCol && r.toColumns[0] === lCol)));

          const overlapRatio = safety.matchedLeft / Math.max(1, safety.leftRows);
          const safe = rel.cardinality !== "N:N" && !safety.manyToManyRisk && overlapRatio >= 0.5 && safety.matchedLeft > 0;
          if (!safe && overlapRatio < 0.1) continue;

          const unmatchedNote = safety.unmatchedLeft > 0
            ? ` ${safety.unmatchedLeft.toLocaleString()} unmatched ${safety.unmatchedLeft === 1 ? "record" : "records"} will stay in totals.`
            : " All records match cleanly.";
          const explanation = safe
            ? `${safety.matchedLeft.toLocaleString()} of ${safety.leftRows.toLocaleString()} ${lName} rows match ${rName} using ${lCol === rCol ? lCol : `${lCol} ↔ ${rCol}`}.${unmatchedNote}`
            : `Caution: repeating values appear in both tables. Linking them could duplicate rows.`;

          connections.push({
            id: pairKey,
            left,
            right,
            leftColumn: lCol,
            rightColumn: rCol,
            cardinality: rel.cardinality,
            matchedLeft: safety.matchedLeft,
            leftRows: safety.leftRows,
            rightRows: safety.rightRows,
            unmatchedLeft: safety.unmatchedLeft,
            manyToManyRisk: safety.manyToManyRisk,
            alreadySaved,
            explanation,
            safe,
          });
        } catch {
          // Skip incompatible candidate pair cleanly
        }
      }
    }
  }

  // Prune redundant transitive triangles AND cycle edges using a clean spanning forest anchored on largest/existing relationships
  const uf = new Map<string, string>();
  const findRoot = (id: string): string => {
    const p = uf.get(id);
    if (!p || p === id) return id;
    const r = findRoot(p);
    uf.set(id, r);
    return r;
  };
  for (const r of existingRelationships.filter(rel => rel.active)) {
    const a = findRoot(r.fromDatasetId);
    const b = findRoot(r.toDatasetId);
    if (a !== b) uf.set(a, b);
  }

  const orderedSafe = connections
    .filter(c => c.safe)
    .sort((a, b) => (b.leftRows + b.rightRows) - (a.leftRows + a.rightRows));
  const keptSafeIds = new Set<string>();

  for (const c of orderedSafe) {
    const isSnapLeft = /\binventory|stock|snapshot\b/i.test(c.left.workbookTableName ?? c.left.sheet ?? c.left.name);
    const isSnapRight = /\binventory|stock|snapshot\b/i.test(c.right.workbookTableName ?? c.right.sheet ?? c.right.name);
    const isSalesLeft = /\bsales|orders|transactions\b/i.test(c.left.workbookTableName ?? c.left.sheet ?? c.left.name);
    const isSalesRight = /\bsales|orders|transactions\b/i.test(c.right.workbookTableName ?? c.right.sheet ?? c.right.name);
    const sharesBridge = tables.some(m =>
      m.id !== c.left.id && m.id !== c.right.id
      && connections.some(x => x.safe && ((x.left.id === c.left.id && x.right.id === m.id) || (x.right.id === c.left.id && x.left.id === m.id)))
      && connections.some(x => x.safe && ((x.left.id === c.right.id && x.right.id === m.id) || (x.right.id === c.right.id && x.left.id === m.id))),
    );
    if (sharesBridge && ((isSnapLeft && isSalesRight) || (isSnapRight && isSalesLeft))) continue;

    const r1 = findRoot(c.left.id);
    const r2 = findRoot(c.right.id);
    if (r1 !== r2) {
      uf.set(r1, r2);
      keptSafeIds.add(c.id);
    }
  }

  const prunedConnections = connections.filter(c => !c.safe || c.alreadySaved || keptSafeIds.has(c.id));

  const independentNotes: string[] = [];
  for (const ds of tables) {
    const label = ds.workbookTableName ?? ds.sheet ?? ds.name;
    const looksExpense = /\bexpenses?\b|\bexpenditure\b/i.test(label)
      || understandDataset(ds).fields.some(f => f.role === "Cost" && /\bamount\b/i.test(f.name));
    if (looksExpense && tables.length > 1) {
      independentNotes.push(`${label} is an independent transaction table compared over the matching reporting months rather than joined row-by-row.`);
    }
  }

  const actionableClean = cleanActions.some(c => !c.requiresDecision);
  const newConnections = prunedConnections.some(c => c.safe && !c.alreadySaved);
  const needsReview = cleanActions.length > 0 || newConnections;
  const hasSafeFixes = actionableClean || newConnections;

  return { cleanActions, connections: prunedConnections, independentNotes, needsReview, hasSafeFixes };
}

export interface WorkbookKpi {
  title: string;
  value: string;
  rawValue: number;
  note: string;
  mapping?: Mapping;
  sourceTable?: string;
  sourceVersion?: string;
  calculation?: string;
}

export interface WorkbookChartCard {
  title: string;
  note: string;
  finding?: string;
  result: Result;
  mapping: Mapping;
  sourceTable?: string;
  sourceVersion?: string;
  calculation?: string;
}

export interface DashboardFilters {
  dateFrom?: string;
  dateTo?: string;
  categoryValue?: string;
}

export interface DashboardFilterOptions {
  dateColumn?: string;
  dateMin?: string;
  dateMax?: string;
  categoryColumn?: string;
  categoryValues: string[];
}

export interface WorkbookAnalysis {
  primary: Dataset;
  tables: Dataset[];
  singleTable?: BeginnerAnalysis;
  kpis: WorkbookKpi[];
  charts: WorkbookChartCard[];
  insights: string[];
  limitations: string[];
  definitions: { term: string; meaning: string }[];
  tableClassifications: TableClassification[];
  appendCandidates: string[];
  currency?: string;
  reportingPeriod?: string;
  isBusinessModel: boolean;
  filterOptions?: DashboardFilterOptions;
}

function findColumn(fields: FieldInterpretation[], pattern: RegExp, numericOnly = false) {
  return fields.find(f => pattern.test(words(f.name)) && (!numericOnly || numeric(f.type)));
}

function safeDateSql(colSql: string, colType: string): string {
  if (/DATE|TIME/i.test(colType)) return `CAST(${colSql} AS DATE)`;
  const s = `trim(CAST(${colSql} AS VARCHAR))`;
  return `coalesce(try_cast(${s} AS DATE), try_strptime(${s}, '%d %b %Y')::DATE, try_strptime(${s}, '%d %B %Y')::DATE, try_strptime(${s}, '%b %d, %Y')::DATE, try_strptime(${s}, '%d/%m/%Y')::DATE, try_strptime(${s}, '%m/%d/%Y')::DATE)`;
}

function activeLink(relationships: ModelRelationship[], fromId: string, toId: string) {
  return relationships.find(r => r.active && r.cardinality !== "N:N" && (
    (r.fromDatasetId === fromId && r.toDatasetId === toId)
    || (r.toDatasetId === fromId && r.fromDatasetId === toId)
  ));
}

function pairColumns(rel: ModelRelationship, leftId: string): { leftCol: string; rightCol: string } {
  return rel.fromDatasetId === leftId
    ? { leftCol: rel.fromColumns[0], rightCol: rel.toColumns[0] }
    : { leftCol: rel.toColumns[0], rightCol: rel.fromColumns[0] };
}

export async function computeWorkbookAnalysis(
  active: Dataset,
  allDatasets: Dataset[],
  relationships: ModelRelationship[],
  domainOverride?: string,
  filters?: DashboardFilters,
): Promise<WorkbookAnalysis> {
  const allTables = activeProjectTables(active, allDatasets);
  const { classifications, usableTables, appendCandidates } = classifyWorkbookTables(allTables, relationships);
  const tables = usableTables;
  await Promise.all(tables.map(t => ensureTable(t)));

  const insights: string[] = [];
  const limitations: string[] = [];
  const definitions: { term: string; meaning: string }[] = [];

  for (const dup of classifications.filter(c => c.role === "duplicate")) {
    limitations.push(`Excluded "${dup.label}" (${dup.reason})`);
  }
  if (appendCandidates.length) {
    insights.push(`Matching-schema sheets detected (${appendCandidates.join("; ")}) — analyzed separately unless combined cleanly.`);
  }

  const tableSemantics = tables.map(t => ({ dataset: t, semantic: understandDataset(t) }));

  // Detect transaction sales table (never promote a duplicate or helper region!)
  const salesEntry = tableSemantics.find(({ semantic }) => {
    const hasQty = Boolean(findColumn(semantic.fields, /\b(qty|quantity|units)\b/, true));
    const hasPrice = Boolean(findColumn(semantic.fields, /\b(unit price|price|rate)\b/, true));
    return hasQty && hasPrice;
  });

  if (!salesEntry) {
    // Choose an analytical/primary table if active points to a helper or duplicate sheet
    const primaryTarget = tables.find(t => t.id === active.id)
      ?? tables.find(t => t.workbookTableRole === "primary")
      ?? tables[0]
      ?? active;
    const targetLabel = primaryTarget.workbookTableName ?? primaryTarget.sheet ?? primaryTarget.name;
    const targetVersion = primaryTarget.step?.label ?? "Original";
    const singleTable = await analyzeBeginner(primaryTarget, domainOverride);

    // Single-table analytics with live DuckDB Date/Category filtering
    const activeSem = understandDataset(primaryTarget, { domain: domainOverride });
    const dField = activeSem.fields.find(f => f.role === "Date and time");
    const cField = activeSem.fields.find(f => f.role === "Category")
      ?? activeSem.fields.find(f => f.role === "Text" && !/\b(id|name|email|phone)\b/i.test(f.name));

    let dateMin = "";
    let dateMax = "";
    if (dField) {
      const dSql = safeDateSql(identifier(dField.name), dField.type);
      const r = await query(primaryTarget, `SELECT min(${dSql})::VARCHAR, max(${dSql})::VARCHAR FROM ${table(primaryTarget.id)} WHERE ${dSql} IS NOT NULL`).catch(() => undefined);
      dateMin = r?.rows[0]?.[0] ?? "";
      dateMax = r?.rows[0]?.[1] ?? "";
    }

    let categoryValues: string[] = [];
    if (cField) {
      const cSql = `trim(CAST(${identifier(cField.name)} AS VARCHAR))`;
      const cr = await query(primaryTarget, `SELECT ${cSql} FROM ${table(primaryTarget.id)} WHERE ${identifier(cField.name)} IS NOT NULL AND ${cSql} <> '' GROUP BY 1 ORDER BY count(*) DESC LIMIT 25`).catch(() => undefined);
      categoryValues = (cr?.rows ?? []).map(r => String(r[0] ?? "")).filter(Boolean);
    }

    const filterOptions: DashboardFilterOptions = {
      dateColumn: dField?.name,
      dateMin: dateMin || undefined,
      dateMax: dateMax || undefined,
      categoryColumn: categoryValues.length >= 2 ? cField?.name : undefined,
      categoryValues,
    };

    const clauses: string[] = [];
    if (dField && filters?.dateFrom) {
      clauses.push(`${safeDateSql(identifier(dField.name), dField.type)} >= DATE ${literal(filters.dateFrom)}`);
    }
    if (dField && filters?.dateTo) {
      clauses.push(`${safeDateSql(identifier(dField.name), dField.type)} <= DATE ${literal(filters.dateTo)}`);
    }
    if (filterOptions.categoryColumn && filters?.categoryValue) {
      clauses.push(`trim(CAST(${identifier(filterOptions.categoryColumn)} AS VARCHAR)) = ${literal(filters.categoryValue)}`);
    }

    if (!clauses.length) {
      const kpis: WorkbookKpi[] = singleTable.metrics.slice(0, 6).map(m => ({
        title: m.title,
        value: Number.isFinite(Number(m.value)) ? formatNumber(Number(m.value)) : m.value,
        rawValue: Number(m.value) || 0,
        note: m.note,
        mapping: m.mapping,
        sourceTable: targetLabel,
        sourceVersion: targetVersion,
        calculation: m.note,
      }));
      return {
        primary: primaryTarget,
        tables,
        singleTable,
        kpis,
        charts: singleTable.plots.map(c => ({
          ...c,
          sourceTable: targetLabel,
          sourceVersion: targetVersion,
          calculation: c.note,
        })),
        insights: [...insights, ...singleTable.notes],
        limitations,
        definitions: singleTable.definitions,
        tableClassifications: classifications,
        appendCandidates,
        reportingPeriod: dateMin && dateMax ? `${dateMin} to ${dateMax}` : undefined,
        isBusinessModel: false,
        filterOptions,
      };
    }

    const where = ` WHERE ${clauses.join(" AND ")}`;
    const cntRes = await query(primaryTarget, `SELECT count(*) FROM ${table(primaryTarget.id)}${where}`);
    const filteredCount = Number(cntRes.rows[0]?.[0] ?? 0);
    const kpis: WorkbookKpi[] = [
      {
        title: "Records",
        value: filteredCount.toLocaleString(),
        rawValue: filteredCount,
        note: "Filtered rows",
        sourceTable: targetLabel,
        sourceVersion: targetVersion,
        calculation: "Count of matching records",
      },
    ];

    for (const field of activeSem.additiveFields.slice(0, 4)) {
      const col = identifier(field.name);
      const sumRes = await query(primaryTarget, `SELECT sum(CAST(${col} AS DOUBLE)) FROM ${table(primaryTarget.id)}${where}`);
      const val = Number(sumRes.rows[0]?.[0]);
      if (!Number.isFinite(val)) continue;
      kpis.push({
        title: `Total ${field.name}`,
        value: field.currency ? formatMoney(val, field.currency) : formatNumber(val),
        rawValue: val,
        note: "Recalculated from active filters",
        sourceTable: targetLabel,
        sourceVersion: targetVersion,
        calculation: `Sum of ${field.name}`,
      });
    }

    const filteredCharts: WorkbookChartCard[] = [];
    for (const c of singleTable.plots) {
      const dim = c.mapping.dimension;
      const mea = c.mapping.measure;
      const dMeta = primaryTarget.columns.find(col => col.name === dim);
      if (!dMeta) continue;
      if (c.mapping.kind === "line" && dField) {
        const dSql = safeDateSql(identifier(dField.name), dField.type);
        const aggExpr = c.mapping.aggregation === "sum" ? `ROUND(sum(COALESCE(CAST(${identifier(mea)} AS DOUBLE), 0)), 2)` : `count(*)`;
        const res = await query(primaryTarget, `SELECT strftime(${dSql}, '%Y-%m') AS month, ${aggExpr} AS val FROM ${table(primaryTarget.id)}${where} AND ${dSql} IS NOT NULL GROUP BY 1 ORDER BY 1 ASC`);
        filteredCharts.push({ ...c, sourceTable: targetLabel, sourceVersion: targetVersion, result: { columns: c.result.columns, rows: res.rows.map(r => [r[0], r[1]]) } });
      } else if (c.mapping.kind === "bar") {
        const aggExpr = c.mapping.aggregation === "sum"
          ? `ROUND(sum(COALESCE(CAST(${identifier(mea)} AS DOUBLE), 0)), 2)`
          : c.mapping.aggregation === "avg"
            ? `ROUND(avg(CAST(${identifier(mea)} AS DOUBLE)), 2)`
            : `count(*)`;
        const res = await query(primaryTarget, `SELECT trim(CAST(${identifier(dim)} AS VARCHAR)) AS grp, ${aggExpr} AS val FROM ${table(primaryTarget.id)}${where} AND ${identifier(dim)} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 12`);
        filteredCharts.push({ ...c, sourceTable: targetLabel, sourceVersion: targetVersion, result: { columns: c.result.columns, rows: res.rows.map(r => [r[0], r[1]]) } });
      } else {
        filteredCharts.push({ ...c, sourceTable: targetLabel, sourceVersion: targetVersion });
      }
    }

    return {
      primary: primaryTarget,
      tables,
      singleTable,
      kpis: kpis.slice(0, 6),
      charts: filteredCharts,
      insights: [...insights, ...singleTable.notes],
      limitations,
      definitions: singleTable.definitions,
      tableClassifications: classifications,
      appendCandidates,
      reportingPeriod: filters?.dateFrom || filters?.dateTo
        ? `${filters?.dateFrom || dateMin || "Start"} to ${filters?.dateTo || dateMax || "End"}`
        : (dateMin && dateMax ? `${dateMin} to ${dateMax}` : undefined),
      isBusinessModel: false,
      filterOptions,
    };
  }

  const sales = salesEntry.dataset;
  const salesLabel = sales.workbookTableName ?? sales.sheet ?? sales.name;
  const salesVersion = sales.step?.label ?? "Original";
  const salesFields = salesEntry.semantic.fields;
  const qtyCol = findColumn(salesFields, /\b(qty|quantity|units)\b/, true)!;
  const priceCol = findColumn(salesFields, /\b(unit price|price|rate)\b/, true)!;
  const discountCol = findColumn(salesFields, /\b(discount|rebate)\b/, true);
  const dateCol = salesFields.find(f => f.role === "Date and time");
  const channelCol = findColumn(salesFields, /\b(channel|source|medium)\b/);
  const payStatusCol = findColumn(salesFields, /\b(payment status|status)\b/);
  const custKeyCol = findColumn(salesFields, /\b(customer id|cust id|customer)\b/);

  const currency = priceCol.currency ?? discountCol?.currency;
  const qExpr = `COALESCE(CAST(${identifier(qtyCol.name)} AS DOUBLE), 0)`;
  const pExpr = `COALESCE(CAST(${identifier(priceCol.name)} AS DOUBLE), 0)`;
  const dExpr = discountCol ? `COALESCE(CAST(${identifier(discountCol.name)} AS DOUBLE), 0)` : "0";
  const lineNetExpr = `(${qExpr} * ${pExpr} - ${dExpr})`;

  // Unfiltered bounds for filter controls
  let fullSalesStart = "";
  let fullSalesEnd = "";
  if (dateCol) {
    const dSql = safeDateSql(identifier(dateCol.name), dateCol.type);
    const pRes = await query(sales, `SELECT min(${dSql})::VARCHAR, max(${dSql})::VARCHAR FROM ${table(sales.id)} WHERE ${dSql} IS NOT NULL`);
    fullSalesStart = pRes.rows[0]?.[0] ?? "";
    fullSalesEnd = pRes.rows[0]?.[1] ?? "";
  }
  let categoryValues: string[] = [];
  if (channelCol) {
    const chRes = await query(sales, `SELECT trim(CAST(${identifier(channelCol.name)} AS VARCHAR)) FROM ${table(sales.id)} WHERE ${identifier(channelCol.name)} IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT 25`);
    categoryValues = chRes.rows.map(r => String(r[0] ?? "")).filter(Boolean);
  }
  const filterOptions: DashboardFilterOptions = {
    dateColumn: dateCol?.name,
    dateMin: fullSalesStart || undefined,
    dateMax: fullSalesEnd || undefined,
    categoryColumn: categoryValues.length >= 2 ? channelCol?.name : undefined,
    categoryValues,
  };

  const makeSalesPredicates = (alias = "") => {
    const pref = alias ? `${alias}.` : "";
    const parts: string[] = [];
    if (dateCol && filters?.dateFrom) {
      parts.push(`${safeDateSql(`${pref}${identifier(dateCol.name)}`, dateCol.type)} >= DATE ${literal(filters.dateFrom)}`);
    }
    if (dateCol && filters?.dateTo) {
      parts.push(`${safeDateSql(`${pref}${identifier(dateCol.name)}`, dateCol.type)} <= DATE ${literal(filters.dateTo)}`);
    }
    if (channelCol && filters?.categoryValue) {
      parts.push(`trim(CAST(${pref}${identifier(channelCol.name)} AS VARCHAR)) = ${literal(filters.categoryValue)}`);
    }
    return parts;
  };
  const salesPreds = makeSalesPredicates("");
  const salesWhere = salesPreds.length ? ` WHERE ${salesPreds.join(" AND ")}` : "";
  const salesJoinPreds = makeSalesPredicates("s");
  const salesJoinWhere = salesJoinPreds.length ? ` WHERE ${salesJoinPreds.join(" AND ")}` : "";

  // 1. Core Sales metrics directly from DuckDB
  const salesStats = await query(sales, `
    SELECT
      count(*) AS orders,
      sum(${qExpr}) AS units_sold,
      sum(${lineNetExpr}) AS net_sales
    FROM ${table(sales.id)}${salesWhere}
  `);
  const orders = Number(salesStats.rows[0]?.[0] ?? 0);
  const unitsSold = Number(salesStats.rows[0]?.[1] ?? 0);
  const netSales = Number(salesStats.rows[0]?.[2] ?? 0);

  const kpis: WorkbookKpi[] = [
    {
      title: "Net sales",
      value: formatMoney(netSales, currency),
      rawValue: netSales,
      note: `${orders.toLocaleString()} orders · ${unitsSold.toLocaleString()} units`,
      sourceTable: salesLabel,
      sourceVersion: salesVersion,
      calculation: discountCol ? `SUM(${qtyCol.name} × ${priceCol.name} − ${discountCol.name})` : `SUM(${qtyCol.name} × ${priceCol.name})`,
    },
    {
      title: "Orders",
      value: orders.toLocaleString(),
      rawValue: orders,
      note: `${unitsSold.toLocaleString()} units sold`,
      sourceTable: salesLabel,
      sourceVersion: salesVersion,
      calculation: "Count of transactional order rows",
    },
  ];
  definitions.push({
    term: "Net sales",
    meaning: discountCol
      ? `Sum of (${qtyCol.name} × ${priceCol.name}) minus per-order ${discountCol.name} across all ${orders.toLocaleString()} orders.`
      : `Sum of ${qtyCol.name} × ${priceCol.name} across all ${orders.toLocaleString()} orders.`,
  });

  // Reporting period of filtered Sales
  let salesStart = fullSalesStart;
  let salesEnd = fullSalesEnd;
  if (dateCol && salesPreds.length) {
    const dSql = safeDateSql(identifier(dateCol.name), dateCol.type);
    const pRes = await query(sales, `SELECT min(${dSql})::VARCHAR, max(${dSql})::VARCHAR FROM ${table(sales.id)}${salesWhere}`);
    salesStart = pRes.rows[0]?.[0] || filters?.dateFrom || fullSalesStart;
    salesEnd = pRes.rows[0]?.[1] || filters?.dateTo || fullSalesEnd;
  }

  // Payment status breakdown (never equate Net sales to collected cash!)
  let paidCount = 0;
  let pendingCount = 0;
  if (payStatusCol) {
    const psWhere = salesPreds.length
      ? `${salesWhere} AND ${identifier(payStatusCol.name)} IS NOT NULL`
      : ` WHERE ${identifier(payStatusCol.name)} IS NOT NULL`;
    const psRes = await query(sales, `
      SELECT trim(CAST(${identifier(payStatusCol.name)} AS VARCHAR)) AS st, count(*) AS cnt
      FROM ${table(sales.id)}${psWhere}
      GROUP BY 1 ORDER BY 2 DESC
    `);
    const parts = psRes.rows.map(r => {
      const label = String(r[0] ?? "");
      const cnt = Number(r[1] ?? 0);
      if (/^paid$/i.test(label)) paidCount = cnt;
      if (/^pending$/i.test(label)) pendingCount = cnt;
      return `${label}: ${cnt.toLocaleString()}`;
    });
    if (parts.length) {
      insights.push(`Order payment breakdown: ${parts.join(", ")}. Net sales includes both paid and pending orders, not cash already collected.`);
    }
  }

  // 2. Check approved Products catalog relationship for COGS & Gross Profit & Categories
  const charts: WorkbookChartCard[] = [];
  const productEntry = tableSemantics.find(({ dataset, semantic }) =>
    dataset.id !== sales.id
    && Boolean(findColumn(semantic.fields, /\b(unit cost|cost)\b/, true)),
  );
  const productRel = productEntry ? activeLink(relationships, sales.id, productEntry.dataset.id) : undefined;
  let grossProfit: number | undefined;
  let cogs: number | undefined;

  if (productEntry && productRel) {
    const prod = productEntry.dataset;
    const prodFields = productEntry.semantic.fields;
    const { leftCol: sProdCol, rightCol: pProdCol } = pairColumns(productRel, sales.id);
    const unitCostCol = findColumn(prodFields, /\b(unit cost|cost)\b/, true)!;
    const prodCatCol = findColumn(prodFields, /\b(category|group|department)\b/);
    const prodNameCol = findColumn(prodFields, /\b(product name|item name|name)\b/);

    const costCurrency = unitCostCol.currency;
    if (!currency || !costCurrency || currency === costCurrency) {
      const cogsRes = await query(sales, `
        SELECT
          sum(COALESCE(CAST(s.${identifier(qtyCol.name)} AS DOUBLE), 0) * COALESCE(CAST(p.${identifier(unitCostCol.name)} AS DOUBLE), 0)) AS cogs,
          count(*) FILTER (WHERE p.${identifier(pProdCol)} IS NULL) AS unmatched
        FROM ${table(sales.id)} s
        LEFT JOIN ${table(prod.id)} p
          ON trim(CAST(s.${identifier(sProdCol)} AS VARCHAR)) = trim(CAST(p.${identifier(pProdCol)} AS VARCHAR))${salesJoinWhere}
      `);
      cogs = Number(cogsRes.rows[0]?.[0] ?? 0);
      const unmatchedProd = Number(cogsRes.rows[0]?.[1] ?? 0);
      grossProfit = netSales - cogs;

      kpis.splice(1, 0, {
        title: "Gross profit",
        value: formatMoney(grossProfit, currency),
        rawValue: grossProfit,
        note: `Net sales minus ${formatMoney(cogs, currency)} product cost`,
        sourceTable: `${salesLabel} + ${prod.workbookTableName ?? prod.sheet ?? prod.name}`,
        sourceVersion: salesVersion,
        calculation: "Net sales − SUM(Quantity × Product Unit Cost)",
      });
      definitions.push({
        term: "Gross profit",
        meaning: "Net sales minus cost of goods sold (quantity × product unit cost), before operating expenses.",
      });
      if (unmatchedProd > 0) {
        limitations.push(`${unmatchedProd.toLocaleString()} orders had no matching product cost and contributed 0 to cost of goods sold.`);
      }

      if (prodCatCol) {
        const catRes = await query(sales, `
          SELECT COALESCE(trim(CAST(p.${identifier(prodCatCol.name)} AS VARCHAR)), 'Unmatched') AS cat,
                 ROUND(sum(${qExpr.replaceAll(identifier(qtyCol.name), `s.${identifier(qtyCol.name)}`)} * ${pExpr.replaceAll(identifier(priceCol.name), `s.${identifier(priceCol.name)}`)} - ${discountCol ? `COALESCE(CAST(s.${identifier(discountCol.name)} AS DOUBLE), 0)` : "0"}), 2) AS net_sales
          FROM ${table(sales.id)} s
          LEFT JOIN ${table(prod.id)} p
            ON trim(CAST(s.${identifier(sProdCol)} AS VARCHAR)) = trim(CAST(p.${identifier(pProdCol)} AS VARCHAR))${salesJoinWhere}
          GROUP BY 1 ORDER BY 2 DESC
        `);
        const rows = catRes.rows.map(r => [r[0], r[1]]);
        charts.push({
          title: "Net sales by category",
          note: currency ? `Amounts in ${currency}` : "Grouped by product category",
          finding: rows[0] ? `${rows[0][0]} leads at ${formatMoney(Number(rows[0][1]), currency)}.` : undefined,
          result: { columns: [prodCatCol.name, "Net sales"], rows },
          mapping: { kind: "bar", dimension: prodCatCol.name, measure: priceCol.name, second: priceCol.name, aggregation: "sum", sort: "descending" },
        });
      }

      if (prodNameCol) {
        const topRes = await query(sales, `
          SELECT COALESCE(trim(CAST(p.${identifier(prodNameCol.name)} AS VARCHAR)), 'Unmatched') AS product_name,
                 ROUND(sum(COALESCE(CAST(s.${identifier(qtyCol.name)} AS DOUBLE), 0) * COALESCE(CAST(s.${identifier(priceCol.name)} AS DOUBLE), 0) - ${discountCol ? `COALESCE(CAST(s.${identifier(discountCol.name)} AS DOUBLE), 0)` : "0"}), 2) AS net_sales
          FROM ${table(sales.id)} s
          LEFT JOIN ${table(prod.id)} p
            ON trim(CAST(s.${identifier(sProdCol)} AS VARCHAR)) = trim(CAST(p.${identifier(pProdCol)} AS VARCHAR))${salesJoinWhere}
          GROUP BY 1 ORDER BY 2 DESC LIMIT 10
        `);
        const rows = topRes.rows.map(r => [r[0], r[1]]);
        if (rows[0]) {
          insights.push(`Top product by net sales: ${rows[0][0]} (${formatMoney(Number(rows[0][1]), currency)}).`);
        }
        charts.push({
          title: "Top products by net sales",
          note: "Ranked by net sales",
          result: { columns: [prodNameCol.name, "Net sales"], rows },
          mapping: { kind: "bar", dimension: prodNameCol.name, measure: priceCol.name, second: priceCol.name, aggregation: "sum", sort: "descending" },
        });
      }
    } else {
      limitations.push(`Product unit cost currency (${costCurrency}) does not match sales currency (${currency}), so gross profit was skipped.`);
    }
  } else if (productEntry && !productRel) {
    limitations.push(`Connect ${sales.workbookTableName ?? sales.sheet} to ${productEntry.dataset.workbookTableName ?? productEntry.dataset.sheet} in Clean to calculate product cost and gross profit.`);
  }

  // 3. Monthly net sales trend
  if (dateCol) {
    const dSql = safeDateSql(identifier(dateCol.name), dateCol.type);
    const mWhere = salesPreds.length ? `${salesWhere} AND ${dSql} IS NOT NULL` : ` WHERE ${dSql} IS NOT NULL`;
    const mRes = await query(sales, `
      SELECT strftime(${dSql}, '%Y-%m') AS month, ROUND(sum(${lineNetExpr}), 2) AS net_sales
      FROM ${table(sales.id)}${mWhere}
      GROUP BY 1 ORDER BY 1 ASC
    `);
    if (mRes.rows.length >= 2) {
      charts.unshift({
        title: "Monthly net sales",
        note: salesStart && salesEnd ? `${salesStart} to ${salesEnd}` : "Monthly trend",
        finding: `Peak month: ${mRes.rows.reduce((a, b) => Number(b[1]) > Number(a[1]) ? b : a)[0]}.`,
        result: { columns: ["Month", "Net sales"], rows: mRes.rows.map(r => [r[0], r[1]]) },
        mapping: { kind: "line", dimension: dateCol.name, measure: priceCol.name, second: priceCol.name, aggregation: "sum", sort: "dimension" },
      });
    }
  }

  // 4. Net sales by channel
  if (channelCol) {
    const chWhere = salesPreds.length
      ? `${salesWhere} AND ${identifier(channelCol.name)} IS NOT NULL`
      : ` WHERE ${identifier(channelCol.name)} IS NOT NULL`;
    const chRes = await query(sales, `
      SELECT trim(CAST(${identifier(channelCol.name)} AS VARCHAR)) AS channel, ROUND(sum(${lineNetExpr}), 2) AS net_sales
      FROM ${table(sales.id)}${chWhere}
      GROUP BY 1 ORDER BY 2 DESC
    `);
    if (chRes.rows.length >= 2) {
      charts.push({
        title: `Net sales by ${channelCol.name.toLowerCase()}`,
        note: "Channels grouped cleanly",
        finding: `${chRes.rows[0][0]} leads at ${formatMoney(Number(chRes.rows[0][1]), currency)}.`,
        result: { columns: [channelCol.name, "Net sales"], rows: chRes.rows.map(r => [r[0], r[1]]) },
        mapping: { kind: "bar", dimension: channelCol.name, measure: priceCol.name, second: priceCol.name, aggregation: "sum", sort: "descending" },
      });
    }
  }

  // 5. Payment status chart when distinct statuses >= 2
  if (payStatusCol && (paidCount > 0 || pendingCount > 0)) {
    const psWhere = salesPreds.length
      ? `${salesWhere} AND ${identifier(payStatusCol.name)} IS NOT NULL`
      : ` WHERE ${identifier(payStatusCol.name)} IS NOT NULL`;
    const psChartRes = await query(sales, `
      SELECT trim(CAST(${identifier(payStatusCol.name)} AS VARCHAR)) AS status, count(*) AS orders
      FROM ${table(sales.id)}${psWhere} GROUP BY 1 ORDER BY 2 DESC
    `);
    if (psChartRes.rows.length >= 2) {
      charts.push({
        title: "Orders by payment status",
        note: "Order counts — unpaid orders still appear in billed net sales",
        result: { columns: [payStatusCol.name, "Orders"], rows: psChartRes.rows.map(r => [r[0], r[1]]) },
        mapping: { kind: "bar", dimension: payStatusCol.name, measure: payStatusCol.name, second: payStatusCol.name, aggregation: "count", sort: "descending" },
      });
    }
  }

  // 6. Customer coverage & validated LEFT JOIN check
  const customerEntry = tableSemantics.find(({ dataset, semantic }) =>
    dataset.id !== sales.id
    && (/\bcustomer\b/i.test(dataset.workbookTableName ?? dataset.sheet ?? dataset.name) || Boolean(findColumn(semantic.fields, /\b(customer name|preferred contact)\b/))),
  );
  const customerRel = customerEntry ? activeLink(relationships, sales.id, customerEntry.dataset.id) : undefined;
  if (customerEntry && custKeyCol) {
    const cust = customerEntry.dataset;
    const distinctCustRes = await query(sales, `SELECT count(DISTINCT trim(CAST(${identifier(custKeyCol.name)} AS VARCHAR))) FROM ${table(sales.id)}${salesWhere}`);
    const distinctCustInSales = Number(distinctCustRes.rows[0]?.[0] ?? 0);
    if (customerRel) {
      const { leftCol: scCol, rightCol: ccCol } = pairColumns(customerRel, sales.id);
      const unmRes = await query(sales, `
        SELECT count(*) FILTER (WHERE c.${identifier(ccCol)} IS NULL)
        FROM ${table(sales.id)} s
        LEFT JOIN ${table(cust.id)} c ON trim(CAST(s.${identifier(scCol)} AS VARCHAR)) = trim(CAST(c.${identifier(ccCol)} AS VARCHAR))${salesJoinWhere}
      `);
      const unmatched = Number(unmRes.rows[0]?.[0] ?? 0);
      if (unmatched > 0) {
        limitations.push(`${unmatched.toLocaleString()} order (${cust.rowCount.toLocaleString()} master customers vs ${distinctCustInSales.toLocaleString()} customer IDs in sales) has an unmatched customer ID and is preserved in sales totals.`);
      }
      const segCol = findColumn(customerEntry.semantic.fields, /\b(region|customer type|segment|city)\b/);
      if (segCol) {
        const custRegionRes = await query(sales, `
          SELECT COALESCE(trim(CAST(c.${identifier(segCol.name)} AS VARCHAR)), 'Unmatched') AS grp,
                 ROUND(sum(COALESCE(CAST(s.${identifier(qtyCol.name)} AS DOUBLE), 0) * COALESCE(CAST(s.${identifier(priceCol.name)} AS DOUBLE), 0) - ${discountCol ? `COALESCE(CAST(s.${identifier(discountCol.name)} AS DOUBLE), 0)` : "0"}), 2) AS net_sales
          FROM ${table(sales.id)} s
          LEFT JOIN ${table(cust.id)} c ON trim(CAST(s.${identifier(scCol)} AS VARCHAR)) = trim(CAST(c.${identifier(ccCol)} AS VARCHAR))${salesJoinWhere}
          GROUP BY 1 ORDER BY 2 DESC
        `);
        charts.push({
          title: `Net sales by customer ${segCol.name.toLowerCase()}`,
          note: "Unmatched customers are kept separately",
          result: { columns: [segCol.name, "Net sales"], rows: custRegionRes.rows.map(r => [r[0], r[1]]) },
          mapping: { kind: "bar", dimension: segCol.name, measure: priceCol.name, second: priceCol.name, aggregation: "sum", sort: "descending" },
        });
      }
    }
  }

  // 7. Independent Expenses & Operating Result (validated currency + period!)
  const expenseEntry = tableSemantics.find(({ dataset, semantic }) =>
    dataset.id !== sales.id
    && (/\bexpense\b/i.test(dataset.workbookTableName ?? dataset.sheet ?? dataset.name)
      || Boolean(findColumn(semantic.fields, /\b(expense id|payment method)\b/)))
    && Boolean(findColumn(semantic.fields, /\b(amount|cost|spend)\b/, true)),
  );
  if (expenseEntry) {
    const exp = expenseEntry.dataset;
    const expFields = expenseEntry.semantic.fields;
    const expAmtCol = findColumn(expFields, /\b(amount|cost|spend)\b/, true)!;
    const expCatCol = findColumn(expFields, /\b(category|department)\b/);
    const expDateCol = expFields.find(f => f.role === "Date and time");
    const expCurr = expAmtCol.currency;

    const expPreds: string[] = [];
    if (expDateCol && filters?.dateFrom) {
      expPreds.push(`${safeDateSql(identifier(expDateCol.name), expDateCol.type)} >= DATE ${literal(filters.dateFrom)}`);
    }
    if (expDateCol && filters?.dateTo) {
      expPreds.push(`${safeDateSql(identifier(expDateCol.name), expDateCol.type)} <= DATE ${literal(filters.dateTo)}`);
    }
    const expWhere = expPreds.length ? ` WHERE ${expPreds.join(" AND ")}` : "";

    const expSumRes = await query(exp, `SELECT sum(COALESCE(CAST(${identifier(expAmtCol.name)} AS DOUBLE), 0)) FROM ${table(exp.id)}${expWhere}`);
    const opex = Number(expSumRes.rows[0]?.[0] ?? 0);

    let expPeriodOk = true;
    let expRange = "";
    if (expDateCol) {
      const edSql = safeDateSql(identifier(expDateCol.name), expDateCol.type);
      const epRes = await query(exp, `SELECT min(${edSql})::VARCHAR, max(${edSql})::VARCHAR FROM ${table(exp.id)}${expWhere}`);
      const eStart = epRes.rows[0]?.[0] ?? "";
      const eEnd = epRes.rows[0]?.[1] ?? "";
      expRange = eStart && eEnd ? `${eStart} to ${eEnd}` : "";
      if (salesStart && salesEnd && eStart && eEnd && (eEnd < salesStart || eStart > salesEnd)) expPeriodOk = false;
    }

    const currencyOk = !currency || !expCurr || currency === expCurr;
    kpis.push({
      title: "Operating expenses",
      value: formatMoney(opex, expCurr ?? currency),
      rawValue: opex,
      note: expRange || `${exp.rowCount.toLocaleString()} expense entries`,
    });

    if (grossProfit !== undefined && currencyOk && expPeriodOk && !filters?.categoryValue) {
      const opResult = grossProfit - opex;
      kpis.push({
        title: "Operating result",
        value: formatMoney(opResult, currency ?? expCurr),
        rawValue: opResult,
        note: "Gross profit minus operating expenses (before other income/taxes)",
      });
      definitions.push({
        term: "Operating result",
        meaning: "Gross profit minus operating expenses over the matching period (before non-operating items and taxes).",
      });
    } else if (filters?.categoryValue) {
      limitations.push("Operating result is omitted while filtering sales by channel because operating expenses apply company-wide.");
    } else if (grossProfit !== undefined && (!currencyOk || !expPeriodOk)) {
      limitations.push("Operating result was omitted because Sales and Expenses cover non-overlapping currencies or date ranges.");
    }

    if (expCatCol) {
      const eCatWhere = expPreds.length
        ? `${expWhere} AND ${identifier(expCatCol.name)} IS NOT NULL`
        : ` WHERE ${identifier(expCatCol.name)} IS NOT NULL`;
      const eCatRes = await query(exp, `
        SELECT trim(CAST(${identifier(expCatCol.name)} AS VARCHAR)) AS cat,
               ROUND(sum(COALESCE(CAST(${identifier(expAmtCol.name)} AS DOUBLE), 0)), 2) AS amount
        FROM ${table(exp.id)}${eCatWhere} GROUP BY 1 ORDER BY 2 DESC
      `);
      charts.push({
        title: "Operating expenses by category",
        note: expRange || "Independent expense breakdown",
        finding: eCatRes.rows[0] ? `${eCatRes.rows[0][0]} accounts for ${formatMoney(Number(eCatRes.rows[0][1]), expCurr ?? currency)}.` : undefined,
        result: { columns: [expCatCol.name, "Expenses"], rows: eCatRes.rows.map(r => [r[0], r[1]]) },
        mapping: { kind: "bar", dimension: expCatCol.name, measure: expAmtCol.name, second: expAmtCol.name, aggregation: "sum", sort: "descending" },
      });
    }
  }

  // 8. Independent Inventory Snapshot summary (never summed over order rows)
  const invEntry = tableSemantics.find(({ dataset, semantic }) =>
    dataset.id !== sales.id
    && Boolean(findColumn(semantic.fields, /\b(stock quantity|stock|on hand)\b/, true)),
  );
  if (invEntry) {
    const inv = invEntry.dataset;
    const invFields = invEntry.semantic.fields;
    const stockCol = findColumn(invFields, /\b(stock quantity|stock|on hand)\b/, true)!;
    const reorderCol = findColumn(invFields, /\b(reorder level|reorder|min stock)\b/, true);
    const sId = identifier(stockCol.name);
    const invRes = await query(inv, `
      SELECT
        sum(COALESCE(CAST(${sId} AS DOUBLE), 0)) AS total_stock,
        count(*) FILTER (WHERE COALESCE(CAST(${sId} AS DOUBLE), 0) = 0) AS out_of_stock,
        ${reorderCol ? `count(*) FILTER (WHERE CAST(${sId} AS DOUBLE) < CAST(${identifier(reorderCol.name)} AS DOUBLE))` : "0"} AS below_reorder
      FROM ${table(inv.id)}
    `);
    const totalStock = Number(invRes.rows[0]?.[0] ?? 0);
    const outOfStock = Number(invRes.rows[0]?.[1] ?? 0);
    const belowReorder = Number(invRes.rows[0]?.[2] ?? 0);
    insights.push(
      `Inventory snapshot (${inv.rowCount} products): ${totalStock.toLocaleString()} total units on hand · ${outOfStock} out of stock${reorderCol ? ` · ${belowReorder} strictly below reorder level` : ""}.`,
    );
  }

  return {
    primary: sales,
    tables,
    kpis: kpis.slice(0, 6),
    charts: charts.map(c => ({
      ...c,
      sourceTable: c.sourceTable ?? salesLabel,
      sourceVersion: c.sourceVersion ?? salesVersion,
    })),
    insights,
    limitations,
    definitions,
    tableClassifications: classifications,
    appendCandidates,
    currency,
    reportingPeriod: salesStart && salesEnd ? `${salesStart} to ${salesEnd}` : undefined,
    isBusinessModel: true,
    filterOptions,
  };
}

export function buildWorkbookReport(
  data: Dataset,
  analysis: WorkbookAnalysis,
  opts?: { aiSummary?: string; cleanedSheetsCount?: number; unresolvedIssuesCount?: number },
): Report {
  const section = (part: Pick<Section, "kind" | "title" | "text"> & { result?: Result }): Section => ({
    ...part,
    id: crypto.randomUUID(),
    title: part.title.slice(0, 240),
  });
  const bookTitle = data.workbookName?.replace(/\.[^.]+$/, "") ?? data.workbookTableName ?? data.name;
  const totalAnalyzedRows = analysis.tables.reduce((s, d) => s + d.rowCount, 0);
  const cleaningNote = opts?.cleanedSheetsCount !== undefined
    ? `${opts.cleanedSheetsCount} of ${analysis.tables.length} active sheets cleaned${opts.unresolvedIssuesCount ? ` · ${opts.unresolvedIssuesCount} items still require manual review` : " · 0 unresolved issues"}`
    : `${analysis.tables.filter(d => Boolean(d.parentId)).length} of ${analysis.tables.length} active sheets cleaned`;

  const execSummaryText = [
    analysis.insights[0] ?? "Summary computed locally from the active project data.",
    opts?.aiSummary ? `Local AI summary: ${opts.aiSummary}` : "",
  ].filter(Boolean).join("\n\n");

  const overviewRows = (analysis.tableClassifications ?? analysis.tables.map(d => ({
    dataset: d,
    label: d.workbookTableName ?? d.name,
    version: d.step?.label ?? "Original",
    role: "primary" as const,
    reason: "Included in active workbook analysis.",
  }))).map(entry => [
    entry.label,
    entry.role.replace("_", " "),
    `${entry.dataset.rowCount.toLocaleString()} × ${entry.dataset.columns.length}`,
    entry.version,
    entry.reason,
  ]);

  const page1Sections: Section[] = [
    section({
      kind: "narrative",
      title: "Executive summary",
      text: execSummaryText,
    }),
    section({
      kind: "table",
      title: "Data overview & scope",
      text: `Workbook: ${data.workbookName ?? data.name} · ${analysis.reportingPeriod ? `Period: ${analysis.reportingPeriod} · ` : ""}${totalAnalyzedRows.toLocaleString()} analyzed rows · ${cleaningNote}.`,
      result: {
        columns: ["Worksheet", "Classification", "Rows × Cols", "State", "Scope note"],
        rows: overviewRows,
      },
    }),
    section({
      kind: "table",
      title: "Key business figures",
      text: analysis.reportingPeriod ? `Reporting period: ${analysis.reportingPeriod}` : "Computed locally from verified workbook tables.",
      result: {
        columns: ["Metric", "Value", "Basis", "Source"],
        rows: analysis.kpis.map(k => [k.title, k.value, k.note, k.sourceTable ? `${k.sourceTable} (${k.sourceVersion ?? "Original"})` : "Workbook"]),
      },
    }),
  ];

  const chartPages: ReportPage[] = [];
  for (let i = 0; i < analysis.charts.length; i += 2) {
    const chunk = analysis.charts.slice(i, i + 2);
    chartPages.push({
      id: crypto.randomUUID(),
      name: `Analysis & Visuals${analysis.charts.length > 2 ? ` (${Math.floor(i / 2) + 1})` : ""}`,
      sections: chunk.map(c => section({
        kind: c.mapping.kind,
        title: c.title,
        text: [
          c.sourceTable ? `${c.sourceTable} (${c.sourceVersion ?? "Original"}) · ${c.note}` : c.note,
          c.finding,
        ].filter(Boolean).join(" — "),
        result: c.result,
      })),
    });
  }

  const closingSections: Section[] = [
    section({
      kind: "narrative",
      title: "Trend analysis & key findings",
      text: analysis.insights.length
        ? analysis.insights.map(item => `• ${item}`).join("\n")
        : "No secondary findings generated for the active selection.",
    }),
    ...(analysis.definitions.length
      ? [section({
        kind: "table",
        title: "Calculation methodology & definitions",
        text: "All metrics below were calculated deterministically from local workbook records without fabricated estimates.",
        result: {
          columns: ["Metric", "Definition / Formula"],
          rows: analysis.definitions.map(d => [d.term, d.meaning]),
        },
      })]
      : []),
    section({
      kind: "narrative",
      title: "Data quality & limitations",
      text: analysis.limitations.length
        ? analysis.limitations.map(item => `• ${item}`).join("\n")
        : "No conflicting currencies, missing calculation prerequisites, or unverified joins detected across the analyzed worksheets.",
    }),
  ];

  const pages: ReportPage[] = [
    { id: crypto.randomUUID(), name: "Executive Summary", sections: page1Sections },
    ...chartPages,
    { id: crypto.randomUUID(), name: "Findings & Methodology", sections: closingSections },
  ];

  const base = freshReport(analysis.primary);
  const report: Report = {
    ...base,
    title: `${bookTitle} Executive Report`.slice(0, 240),
    reportingPeriod: analysis.reportingPeriod,
    description: `${data.workbookName ?? data.name} · ${analysis.reportingPeriod ?? `${totalAnalyzedRows.toLocaleString()} analyzed rows`}`,
    headerText: "CLEANLYTICS · EXECUTIVE ANALYSIS",
    footerText: "Cleanlytics · Processed 100% locally in your browser",
    theme: {
      name: "Cleanlytics Editorial",
      palette: ["#C85A2E", "#2C5E8A", "#4A7C59", "#B45309", "#6D4C7D"],
      font: "sans-serif",
    },
    assumptions: [
      ...analysis.limitations,
      ...analysis.definitions.map(d => `${d.term}: ${d.meaning}`),
    ].join("\n").slice(0, 3000),
  };

  return syncTopSections(report, pages, pages[0].id);
}
