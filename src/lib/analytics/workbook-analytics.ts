import { analyticalSource } from "./analytical-source";
import { parsedDate } from "@/lib/cleaning/cleaning";
import { domainMetrics, planDomain } from "./domain-plan";
import { monthChange, salesPivots } from "./sales-pivots";
import { numeric, query, type Mapping, type Result } from "@/lib/analytics/analytics";
import { analyzeBeginner, checkQuality, inspectConnectionSafety, type BeginnerAnalysis, type BeginnerQualityItem } from "@/lib/analytics/data-analysis";
import { salesMeasures, understandDataset, words, type FieldInterpretation } from "@/lib/analytics/semantic-analysis";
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
  leftColumns: string[];
  rightColumns: string[];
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
  connectionsOnly = false,
): Promise<WorkbookImprovements> {
  const cleanActions: DatasetCleanAction[] = [];
  const qualities = connectionsOnly ? [] : await Promise.all(tables.map(async ds => ({ ds, quality: await checkQuality(ds) })));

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

    // Keep destructive overrides out of proposed actions.
    for (const item of quality.items.filter(i => i.issue.kind === "missing")) {
      const ch = item.choices.find(c => c.step.op === "Fill missing values");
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
      if (t1.columns.length===t2.columns.length && t1.columns.every((c,k)=>c.name===t2.columns[k].name)) continue;
      // Two fact tables may share an entity key without sharing a record grain.
      const event = (t:Dataset)=>t.columns.some(c=>/\b(date|period|timestamp)\b/i.test(c.name)) &&
        t.columns.some(c=>/\b(hours|pay|bonus|quantity|amount|units)\b/i.test(c.name));
      if (event(t1) && event(t2)) continue;
      const f1 = semanticsByTable.get(t1.id)!.fields.filter(f => f.role === "Identifier");
      const f2 = semanticsByTable.get(t2.id)!.fields.filter(f => f.role === "Identifier");

      const pairStart = connections.length;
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
        const [left, lCol, right, rCol] = event(t1) || (!event(t2) && t1.rowCount >= t2.rowCount)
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
          const safe = safety.rightDuplicates === 0 && rel.right.duplicates === 0 && rel.right.nulls === 0 && rel.cardinality !== "N:N" && !safety.manyToManyRisk && overlapRatio >= 0.5 && safety.matchedLeft > 0;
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
            leftColumns: [lCol],
            rightColumns: [rCol],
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

      // When neither individual identifier identifies the lookup, test the
      // pair as a unit. A partial or ambiguous pair is never auto-linked.
      const attempts = connections.slice(pairStart);
      if (attempts.length === 2 && attempts.every(c=>!c.safe && !c.alreadySaved)) {
        const {left,right} = attempts[0];
        const leftColumns = attempts.flatMap(c=>c.leftColumns);
        const rightColumns = attempts.flatMap(c=>c.rightColumns);
        if (new Set(rightColumns).size !== 2) continue;
        const rel = await inspectRelationship(left,right,leftColumns,rightColumns).catch(()=>undefined);
        if (!rel || rel.right.duplicates || rel.right.nulls || rel.left.nulls || rel.left.orphans || !left.rowCount) continue;
        if (!await uniqueLookup(right,rightColumns)) continue;
        connections.push({
          id:JSON.stringify([left.id,right.id,leftColumns,rightColumns]),left,right,leftColumns,rightColumns,
          cardinality:rel.cardinality,matchedLeft:left.rowCount,leftRows:left.rowCount,rightRows:right.rowCount,
          unmatchedLeft:0,manyToManyRisk:false,alreadySaved:false,safe:true,
          explanation:`All ${left.rowCount.toLocaleString()} rows match using ${leftColumns.join(" and ")} together. Either field alone can repeat.`,
        });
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
  section?: string;
  details?: Result;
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
  tableId?: string;
  dateFrom?: string;
  dateTo?: string;
  categoryValue?: string;
  dimension?: string;
  values?: string[];
  combine?: boolean;
}

export interface DashboardFilterOptions {
  dateColumn?: string;
  dateMin?: string;
  dateMax?: string;
  categoryColumn?: string;
  categoryValues: string[];
  dimensions?: string[];
  combineLabel?: string;
  combined?: boolean;
}

export interface WorkbookAnalysis {
  scopeNote?: string;
  title?: string;
  supporting?: Result;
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

// The optional local model can select only existing findings, KPI facts and chart
// comparisons. Share the same bounded choices with the report and dashboard.
export function verifiedWorkbookFacts(analysis: WorkbookAnalysis) {
  return [
    ...analysis.insights.slice(0, 3),
    ...analysis.kpis.slice(0, 3).map(k => `${k.title} · ${k.value} (${k.note})`),
    ...analysis.charts.flatMap(c => c.finding ? [c.title+" · "+c.finding] : []),
  ].slice(0, 8);
}

const fmtPercent=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:2})+"%";
function findColumn(fields: FieldInterpretation[], pattern: RegExp, numericOnly = false) {
  return fields.find(f => pattern.test(words(f.name)) && (!numericOnly || numeric(f.type)));
}

function safeDateSql(colSql: string, colType: string): string {
  if (/DATE|TIME/i.test(colType)) return `CAST(${colSql} AS DATE)`;
  return parsedDate(colSql);
}

function activeLink(relationships: ModelRelationship[], fromId: string, toId: string) {
  const links = relationships.filter(r => r.active && r.cardinality !== "N:N" && (
    (r.fromDatasetId === fromId && r.toDatasetId === toId)
    || (r.toDatasetId === fromId && r.fromDatasetId === toId)
  ));
  return links.length === 1 ? links[0] : undefined;
}

async function uniqueLookup(target:Dataset, columns:string[]) {
  if (!columns.length || columns.some(name=>!target.columns.some(c=>c.name===name))) return false;
  const keys=columns.map(name=>`nullif(trim(cast(${identifier(name)} as varchar)), '')`);
  const result=await query(target,`SELECT count(*)=count(distinct row(${keys.join(",")})) AND
    ${keys.map(key=>`count(${key})=count(*)`).join(" AND ")} FROM ${table(target.id)}`);
  return result.rows[0]?.[0]==="true";
}

function lookupPredicate(rel:ModelRelationship, factId:string, alias:string) {
  const left = rel.fromDatasetId===factId ? rel.fromColumns : rel.toColumns;
  const right = rel.fromDatasetId===factId ? rel.toColumns : rel.fromColumns;
  return left.map((col,i)=>`trim(CAST(s.${identifier(col)} AS VARCHAR)) = trim(CAST(${alias}.${identifier(right[i])} AS VARCHAR))`).join(" AND ");
}

function pairColumns(rel: ModelRelationship, leftId: string): { leftCol: string; rightCol: string } {
  return rel.fromDatasetId === leftId
    ? { leftCol: rel.fromColumns[0], rightCol: rel.toColumns[0] }
    : { leftCol: rel.toColumns[0], rightCol: rel.fromColumns[0] };
}

// One immutable version/filter result, shared by the dashboard and report.
let cached: {key:string; result: Promise<WorkbookAnalysis>} | undefined;
export function computeWorkbookAnalysis(active:Dataset, all:Dataset[], relationships:ModelRelationship[], domain?:string, filters?:DashboardFilters) {
  const versions = activeProjectTables(active,all).map(d=>[d.id,d.storageKey,d.fingerprint,d.step?.at,d.rowCount,d.name,d.columns]);
  const key = JSON.stringify([active.id,versions,relationships,domain,filters]);
  if (cached?.key===key) return cached.result;
  const result = analyzeWorkbook(active,all,relationships,domain,filters).then(analysis => {
    const scope = analysis.tables.find(t=>t.id===filters?.tableId);
    if (scope) analysis.definitions.unshift({term:"Analysis scope", meaning:(scope.workbookTableName ?? scope.sheet ?? scope.name)+" · selected table"});
    if (analysis.singleTable && analysis.filterOptions?.categoryColumn && filters?.categoryValue) {
      analysis.definitions.push({term:"Active filter", meaning:analysis.filterOptions.categoryColumn+" \u00b7 "+filters.categoryValue});
    }
    return analysis;
  });
  cached = {key,result};
  void result.catch(()=>{if(cached?.result===result) cached=undefined;});
  return result;
}

async function analyzeWorkbook(
  active: Dataset,
  allDatasets: Dataset[],
  relationships: ModelRelationship[],
  domainOverride?: string,
  filters?: DashboardFilters,
): Promise<WorkbookAnalysis> {
  const allTables = activeProjectTables(active, allDatasets);
  const { classifications, usableTables, appendCandidates } = classifyWorkbookTables(allTables, relationships);
  const tables = [...usableTables];
  // A copy hint is a candidate only. EXCEPT ALL preserves duplicate multiplicity.
  for (const item of classifications.filter(c=>c.role==="duplicate")) {
    const source = tables.find(t=>(t.workbookTableName ?? t.sheet ?? t.name)===item.duplicateOf);
    const candidate = item.dataset;
    let verified = false;
    if (source && source.rowCount===candidate.rowCount && source.columns.every((c,i)=>c.name===candidate.columns[i]?.name && c.type===candidate.columns[i]?.type)) {
      await ensureTable(candidate);
      verified = !(await query(source,`SELECT * FROM (SELECT * FROM ${table(source.id)} EXCEPT ALL SELECT * FROM ${table(candidate.id)}) LIMIT 1`)).rows.length;
    }
    if (verified) item.reason = "All records match "+item.duplicateOf+". Counted once.";
    else {
      item.role = "independent";
      item.reason = "The records differ. Kept as a separate table.";
      tables.push(candidate);
    }
  }
  await Promise.all(tables.map(t => ensureTable(t)));

  const insights: string[] = [];
  const limitations: string[] = [];
  const definitions: { term: string; meaning: string }[] = [];

  for (const dup of classifications.filter(c => c.role === "duplicate")) {
    limitations.push(`Excluded "${dup.label}" (${dup.reason})`);
  }
  for (const candidate of classifications.filter(c=>c.role==="independent" && c.duplicateOf)) {
    limitations.push(`Duplicate check for "${candidate.label}" · ${candidate.reason}`);
  }
  if (appendCandidates.length && filters?.combine === false) {
    limitations.push(`Matching-schema sheets detected (${appendCandidates.join("; ")}) — analyzed separately unless combined cleanly.`);
  }

  for (const t of tables) {
    if (t.workbookMissingCacheCount) limitations.push((t.sheet ?? t.name) + " has formulas without cached values. Recalculate and save in Excel to include missing results.");
  }
  const projections = await Promise.all(tables.map(analyticalSource));
  const sources = new Map(projections.map(p => [p.dataset.id,p]));
  const relation = (id:string) => sources.get(id)?.sql ?? table(id);
  const tableSemantics = projections.map(({dataset,units,replacements,conflicts}) => {
    const semantic = understandDataset(dataset);
    for (const field of semantic.fields) field.currency ??= units.get(field.name);
    if (replacements.size) definitions.push({term:"Numbers stored as text",meaning:[...replacements.keys()].join(", ")+" read as numbers for this analysis only. Your workbook is unchanged."});
    if (conflicts.size) limitations.push("Check mixed currencies or invalid numbers in "+[...conflicts].join(", ")+".");
    return {dataset,semantic};
  });

  // Detect transaction sales table (never promote a duplicate or helper region!)
  const scoped = filters?.tableId ? tableSemantics.filter(e=>e.dataset.id===filters.tableId) : tableSemantics;
  const salesEntry = scoped.map(entry => ({
    ...entry,
    measures: salesMeasures(entry.semantic.fields),
  })).find(entry => entry.measures);

  if (!salesEntry?.measures) {
    const plan = await planDomain(scoped.map(t=>t.dataset), filters, async (fact,lookup,key)=>{
      const link = activeLink(relationships,fact.id,lookup.id);
      if(!link){
        // Infer only a single shared, typed entity key, with full coverage.
        if (relationships.some(r=>[r.fromDatasetId,r.toDatasetId].includes(fact.id) && [r.fromDatasetId,r.toDatasetId].includes(lookup.id))) return false;
        const matches=fact.columns.filter(c=>/ (id|code|number)$/.test(words(c.name)) &&
          lookup.columns.some(other=>words(c.name)===words(other.name) && c.type===other.type));
        if(matches.length!==1 || identifier(matches[0].name)!==key)return false;
        const target=lookup.columns.find(c=>words(c.name)===words(matches[0].name))!.name;
        if(!await uniqueLookup(lookup,[target]))return false;
        const sql=`SELECT count(*) FROM ${table(fact.id)} f LEFT JOIN ${table(lookup.id)} l
          ON trim(f.${key}::VARCHAR)=trim(l.${identifier(target)}::VARCHAR) WHERE l.${identifier(target)} IS NULL`;
        return (await query(fact,sql)).rows[0][0]==="0";
      }
      const from = link.fromDatasetId===fact.id ? link.fromColumns : link.toColumns;
      const to = link.fromDatasetId===fact.id ? link.toColumns : link.fromColumns;
      return from.length===1 && to.length===1 && identifier(from[0])===key
        && words(from[0])===words(to[0]) && await uniqueLookup(lookup,to);
    },relation,(id,col)=>sources.get(id)?.units.get(col.slice(1,-1)));
    if(plan)return {...plan,definitions:[...definitions,...plan.definitions],tables,tableClassifications:classifications,appendCandidates,isBusinessModel:true,limitations:[...limitations,...plan.limitations]};
    // Choose an analytical/primary table if active points to a helper or duplicate sheet
    const primaryTarget = tables.find(t=>t.id===filters?.tableId)
      ?? tables.find(t=>classifications.some(c=>c.dataset.id===t.id && c.role==="primary"))
      ?? tables.find(t => t.workbookTableRole === "primary")
      ?? tables[0]
      ?? active;
    const targetLabel = primaryTarget.workbookTableName ?? primaryTarget.sheet ?? primaryTarget.name;
    const targetVersion = primaryTarget.step?.label ?? "Original";
    const singleTable = await analyzeBeginner(primaryTarget, domainOverride);
    const businessOnly = (items:WorkbookKpi[]) => items.some(k=>!["Records","Fields"].includes(k.title))
      ? items.filter(k=>!["Records","Fields"].includes(k.title)) : items;

    // Single-table analytics with live DuckDB Date/Category filtering
    const activeSem = singleTable.semantic;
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

    const derivedMetrics = await domainMetrics(primaryTarget,singleTable.semantic,clauses.length ? " WHERE " + clauses.join(" AND ") : "");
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
        kpis: businessOnly([...derivedMetrics,...kpis]).slice(0,6),
        charts: singleTable.plots.map(c => ({
          ...c,
          sourceTable: targetLabel,
          sourceVersion: targetVersion,
          calculation: c.note,
        })),
        insights: [...derivedMetrics.map(m=>m.title+" — "+m.value+" ("+m.note+")."), ...singleTable.plots.flatMap(p=>p.finding?[p.finding]:[]), ...insights, ...singleTable.notes],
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

    for (const field of singleTable.semantic.additiveFields.slice(0, 4)) {
      if (singleTable.semantic.currencyFields.length && singleTable.semantic.currencySensitive(field.role)) continue;
      const col = identifier(field.name);
      const sumRes = await query(primaryTarget, `SELECT sum(CAST(${col} AS DOUBLE)) FROM ${table(primaryTarget.id)}${where}`);
      if (sumRes.rows[0]?.[0] == null) continue;
      const val = Number(sumRes.rows[0][0]);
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
        filteredCharts.push({ ...c, note: "Monthly values for matching records", sourceTable: targetLabel, sourceVersion: targetVersion, result: { columns: c.result.columns, rows: res.rows.map(r => [r[0], r[1]]) } });
      } else if (c.mapping.kind === "bar") {
        const aggExpr = c.mapping.aggregation === "sum"
          ? `ROUND(sum(COALESCE(CAST(${identifier(mea)} AS DOUBLE), 0)), 2)`
          : c.mapping.aggregation === "avg"
            ? `ROUND(avg(CAST(${identifier(mea)} AS DOUBLE)), 2)`
            : `count(*)`;
        const res = await query(primaryTarget, `SELECT trim(CAST(${identifier(dim)} AS VARCHAR)) AS grp, ${aggExpr} AS val FROM ${table(primaryTarget.id)}${where} AND ${identifier(dim)} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 12`);
        filteredCharts.push({ ...c, sourceTable: targetLabel, sourceVersion: targetVersion, result: { columns: c.result.columns, rows: res.rows.map(r => [r[0], r[1]]) } });
      } else {
        continue;
      }
    }

    return {
      primary: primaryTarget,
      tables,
      singleTable,
      kpis: businessOnly([...derivedMetrics,...kpis]).slice(0,6),
      charts: filteredCharts.map(c=>({...c,finding:undefined})),
      insights: businessOnly([...derivedMetrics,...kpis]).map(m=>m.title+" — "+m.value+" in the filtered selection."),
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
  let salesLabel = sales.workbookTableName ?? sales.sheet ?? sales.name;
  const salesVersion = sales.step?.label ?? "Original";
  const salesFields = salesEntry.semantic.fields;
  const { quantity: qtyCol, price: priceCol, recorded } = salesEntry.measures;
  const order = findColumn(salesFields, /^(order|invoice|transaction) (id|number|no|key)$/);
  const discount = findColumn(salesFields, /\b(discount|rebate)\b/);
  const discountCol = discount && numeric(discount.type) && (discount.currency || /\bamount\b/i.test(discount.name))
    && !/%|rate|pct|percent/i.test(discount.name) && (!discount.currency || discount.currency === priceCol.currency) ? discount : undefined;
  const dateCol = salesFields.find(f => f.role === "Date and time" && /\b(order|invoice|sale|sales|transaction)\b/.test(words(f.name)))
    ?? salesFields.find(f => f.role === "Date and time");
  const channelCol = findColumn(salesFields, /^(channel|sales channel|medium|source)$/);
  const dimensions = [/^(product |item )?category$/, /^(product|item)( name)?$/, /^region$/, /^state$/, /^city$/, /^(customer|client)( name)?$/, /^segment$/, /^country$/, /^store( name)?$/]
    .map(re => findColumn(salesFields,re)).filter((f): f is FieldInterpretation => !!f && f.role !== "Identifier" && !numeric(f.type));
  const unitFields = salesFields.filter(f => f.role === "Currency unit" || /^(currency|currency code)$/.test(words(f.name)));
  const unitField = unitFields[0];
  const filterFields = [...(channelCol ? [channelCol] : []), ...dimensions, ...unitFields];
  const category = filterFields.find(f => f.name === filters?.dimension) ?? filterFields[0];
  const payStatusCol = findColumn(salesFields, /\b(payment status|status)\b/);
  const custKeyCol = findColumn(salesFields, /^(customer|cust|client) (id|number|code)$/);
  const declaredCurrency = recorded ? recorded.currency : priceCol.currency;
  if (discount && !discountCol) limitations.push("Discount units are unclear. No discount was deducted from quantity × price.");
  if (dimensions.some(f => /customer|client/i.test(f.name))) limitations.push("Customer names group records by spelling. Different people may share a name.");
  let amountLabel = recorded ? "Recorded sales" : discountCol ? "Net sales" : "Gross sales";
  const num = (name:string, prefix="") => `CAST(${prefix}${identifier(name)} AS DOUBLE)`;
  const qExpr = num(qtyCol.name);
  const pExpr = num(priceCol.name);
  const derived = (prefix="") => `(${num(qtyCol.name,prefix)} * ${num(priceCol.name,prefix)}${discountCol ? " - " + num(discountCol.name,prefix) : ""})`;
  const lineNetExpr = recorded ? num(recorded.name) : derived();
  const joinedSales = recorded ? num(recorded.name,"s.") : derived("s.");
  const calculation = recorded ? `Sum of ${recorded.name}` : `Sum of ${qtyCol.name} × ${priceCol.name}${discountCol ? " less " + discountCol.name : ""}`;
  const code = unitField && `nullif(upper(trim(cast(${identifier(unitField.name)} as varchar))),'')`;
  const checkable = !recorded || (recorded.currency === priceCol.currency && (!discount || discountCol));
  // Offer an append only for like-typed, disjoint monthly order registers.
  let scopeNote: string | undefined;
  let salesSource = relation(sales.id);
  if (order && !sales.parentId && sales.rowCount <= 100000) {
    const key=identifier(order.name);
    const distinct=`(SELECT DISTINCT * FROM ${table(sales.id)})`;
    const [n,unique]= (await query(sales,`SELECT count(*), count(distinct nullif(trim(${key}::varchar),'')) FROM ${distinct}`)).rows[0];
    if(n===unique && Number(n)<sales.rowCount){
      salesSource=salesSource.replace(table(sales.id),()=>distinct);
      scopeNote=`${sales.rowCount-Number(n)} exact copies with repeated ${order.name} counted once for analysis. All original rows are preserved.`;
    }
  }
  let combineLabel: string | undefined;
  const candidates = tables.filter(t=> !sources.get(t.id)?.replacements.size && !sources.get(sales.id)?.replacements.size && t.columns.length===sales.columns.length &&
    t.columns.every((c,i)=>c.name===sales.columns[i].name && c.type===sales.columns[i].type));
  if (!filters?.tableId && order && dateCol && candidates.length>1 && candidates.length<=24) {
    const key = `nullif(trim(cast(${identifier(order.name)} as varchar)),'')`;
    const day = safeDateSql(identifier(dateCol.name),dateCol.type);
    const union = candidates.map(t=>`SELECT * FROM ${table(t.id)}`).join(" UNION ALL ");
    const periods = candidates.map(t=>`SELECT min(${day}) AS start_date,max(${day}) AS end_date FROM ${table(t.id)}`).join(" UNION ALL ");
    const safe = await query(sales,`WITH periods AS (${periods}), ranges AS (
      SELECT start_date, lag(end_date) OVER (ORDER BY start_date) AS previous FROM periods
    ) SELECT count(*)=count(distinct ${key}) AND count(${day})=count(*) AND
      NOT EXISTS(SELECT 1 FROM ranges WHERE previous >= start_date)
      FROM (${union})`);
    if (safe.rows[0][0]==="true") {
      combineLabel = candidates.map(t=>t.workbookTableName ?? t.sheet ?? t.name).join(" + ");
      if (filters?.combine !== false) {
        salesSource = `(${union})`;
        salesLabel = combineLabel;
        limitations.push("Combined disjoint order registers with unique IDs. Lookup costs and operating results are kept separate.");
      }
    } else limitations.push("Matching sheets have overlapping dates, repeated IDs or incomplete keys. They were kept separate.");
  }
  if (filters?.combine && !combineLabel) limitations.push("Combined scope is no longer valid. Only the selected sales table is included.");
  // Unfiltered bounds for filter controls
  let fullSalesStart = "";
  let fullSalesEnd = "";
  if (dateCol) {
    const dSql = safeDateSql(identifier(dateCol.name), dateCol.type);
    const pRes = await query(sales, `SELECT min(${dSql})::VARCHAR, max(${dSql})::VARCHAR FROM ${salesSource} WHERE ${dSql} IS NOT NULL`);
    fullSalesStart = pRes.rows[0]?.[0] ?? "";
    fullSalesEnd = pRes.rows[0]?.[1] ?? "";
  }
  let categoryValues: string[] = [];
  if (category) {
    const chRes = await query(sales, `SELECT trim(CAST(${identifier(category.name)} AS VARCHAR)) FROM ${salesSource} WHERE ${identifier(category.name)} IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC,1 LIMIT 500`);
    categoryValues = chRes.rows.map(r => String(r[0] ?? "")).filter(Boolean);
  }
  const filterOptions: DashboardFilterOptions = {
    dateColumn: dateCol?.name,
    dateMin: fullSalesStart || undefined,
    dateMax: fullSalesEnd || undefined,
    categoryColumn: category?.name,
    combineLabel,
    combined: Boolean(combineLabel && filters?.combine !== false),
    dimensions: filterFields.map(f=>f.name),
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
    const values = filters?.values?.length ? filters.values : filters?.categoryValue ? [filters.categoryValue] : [];
    if (category && values.length && (!filters?.dimension || filters.dimension === category.name)) {
      parts.push(`trim(CAST(${pref}${identifier(category.name)} AS VARCHAR)) IN (${values.map(literal).join(",")})`);
    }
    return parts;
  };
  const salesPreds = makeSalesPredicates("");
  const salesWhere = salesPreds.length ? ` WHERE ${salesPreds.join(" AND ")}` : "";
  const salesJoinPreds = makeSalesPredicates("s");
  const salesJoinWhere = salesJoinPreds.length ? ` WHERE ${salesJoinPreds.join(" AND ")}` : "";

  if (dateCol && (filters?.dateFrom || filters?.dateTo)) {
    definitions.push({term:"Date filter", meaning:[filters.dateFrom && "From "+filters.dateFrom, filters.dateTo && "Through "+filters.dateTo].filter(Boolean).join(" · ")});
  }
  if (category && (filters?.categoryValue || filters?.values?.length) && (!filters.dimension || filters.dimension === category.name)) {
    definitions.push({term:"Active sales filter",meaning:category.name+" · "+(filters.values?.join(", ") || filters.categoryValue)});
  }
  // 1. Core Sales metrics directly from DuckDB
  const orderKey = order ? `nullif(trim(CAST(${identifier(order.name)} AS VARCHAR)), '')` : "NULL";
  const statsRow = (await query(sales, `SELECT count(*), sum(${qExpr}), sum(${lineNetExpr}),
    count(DISTINCT ${orderKey}), count(${orderKey}), count(${lineNetExpr}), count(${qExpr}),
    count(*) FILTER (WHERE abs(${lineNetExpr} - ${derived()}) > 0.005),
    count(${derived()}), ${code ? `count(distinct ${code}), count(${code})` : "1,count(*)"},
    avg(${lineNetExpr}),median(${lineNetExpr}),min(${lineNetExpr}),max(${lineNetExpr}),
    quantile_cont(${lineNetExpr}, 0.25), quantile_cont(${lineNetExpr}, 0.75),
    stddev_samp(${lineNetExpr}), var_samp(${lineNetExpr}),
    ${dateCol ? `count(${safeDateSql(identifier(dateCol.name),dateCol.type)})` : "count(*)"},
    sum(${qExpr} * ${pExpr}), ${discountCol ? `sum(${num(discountCol.name)})` : "0"},
    ${code ? `min(${code})` : "NULL"}
    FROM ${salesSource}${salesWhere}`)).rows[0];
  const stats = statsRow.slice(0, -1).map(Number);
  const rowCurrency = statsRow.at(-1);
  const currency = declaredCurrency ?? rowCurrency ?? undefined;
  const money = (n:number) => formatMoney(n,currency,2);
  const [records,unitsSold,netSales,distinctOrders,keyCount,valid,qtyCount,mismatch,comparable,unitCount,knownUnits,average,median,min,max,q1,q3,sd,variance,dated,gross,discountTotal] = stats;
  const reconciled = checkable && valid === records && comparable === records && mismatch === 0;
  if (recorded && discountCol && reconciled) amountLabel = "Net sales";
  const orders = order && keyCount === records && records > 0 ? distinctOrders : undefined;
  const kpis: WorkbookKpi[] = [];
  const metric = (title:string,rawValue:number,value:string,note:string,formula:string) =>
    ({title,rawValue,value,note,sourceTable:salesLabel,sourceVersion:salesVersion,calculation:formula});
  if (orders !== undefined) kpis.push(metric(/invoice/i.test(order!.name) ? "Invoices" : "Orders",orders,formatNumber(orders),qtyCount === records ? `${formatNumber(unitsSold)} units sold` : "Distinct order IDs", `Distinct ${order!.name}`));
  else kpis.push(metric("Sales records",records,formatNumber(records),"Each row counts once","Count of matching rows"));
  if (qtyCount) kpis.push(metric("Units sold",unitsSold,formatNumber(unitsSold),`${formatNumber(qtyCount)} records with quantity`,`Sum of ${qtyCol.name}`));
  if (salesWhere || filterOptions.combined) definitions.push({term:"Sales scope",meaning:salesLabel+" · "+formatNumber(records)+" records"});
  const conflict = unitFields.length > 1 || (rowCurrency && (
    !/^[A-Z]{3}$/.test(rowCurrency) || [declaredCurrency, priceCol.currency, discountCol?.currency].some(c => c && c !== rowCurrency)
  ));
  if (conflict || !valid || unitCount !== 1 || knownUnits !== records) {
    limitations.push(!records ? "No records match the selected filters."
      : !valid ? "No valid sale amounts."
      : conflict ? "Check the currency column and amount headings. Sales totals are hidden because the units are unclear or disagree."
      : "Sales amounts have different or missing currency codes. Analyze one currency at a time.");
    return {primary:sales,tables,kpis,charts:[],insights,limitations,definitions,tableClassifications:classifications,appendCandidates,isBusinessModel:true,filterOptions};
  }
  kpis.unshift(metric(amountLabel,netSales,money(netSales),`${formatNumber(valid)} sales records`,calculation));
  definitions.push({term:amountLabel,meaning:calculation});
  if (discountCol && comparable === records && checkable) {
    kpis.push(metric("Gross sales",gross,money(gross),"Before discounts","Sum of quantity × unit price"),
      metric("Discounts",discountTotal,money(discountTotal),"Line discounts","Sum of "+discountCol.name));
    if (reconciled) definitions.push({term:"Reconciliation",meaning:"Every record matches quantity × unit price less discount within 0.005."});
  }
  if (valid >= 4) {
    definitions.push({
      term: "Sales distribution",
      meaning: `The middle 50% of recorded amounts lie between ${money(q1)} and ${money(q3)} (interquartile range ${money(q3-q1)}). Sample standard deviation ${money(sd)}, variance ${formatNumber(variance)} in squared units.`,
    });
  }
  if (dated < records) limitations.push(`${records-dated} records have no usable date. They stay in the total but cannot contribute to a monthly comparison.`);
  if (valid < records) limitations.push(`${records-valid} records lacked a usable amount and are excluded from monetary results.`);
  if (recorded) {
    if (checkable) limitations.push(`${recorded.name} compared with quantity × price${discountCol ? " less discount" : ""}: ${mismatch} ${mismatch===1?'discrepancy':'discrepancies'} above 0.005. ${records-comparable} rows lack inputs. Recorded values retained.`);
    else limitations.push("Recorded amounts retained. Unclear currency or discount units prevent reconciliation.");
  }
  insights.push(`${salesLabel} recorded ${money(netSales)} across ${formatNumber(valid)} sales records. Median ${money(median)}, range ${money(min)} to ${money(max)}.`);
  const averageKpi = metric("Average per record",average,money(average),"Records with a sale amount", "Sales divided by records with an amount");
  // Reporting period of filtered Sales
  let salesStart = fullSalesStart;
  let salesEnd = fullSalesEnd;
  if (dateCol && salesPreds.length) {
    const dSql = safeDateSql(identifier(dateCol.name), dateCol.type);
    const pRes = await query(sales, `SELECT min(${dSql})::VARCHAR, max(${dSql})::VARCHAR FROM ${salesSource}${salesWhere}`);
    salesStart = pRes.rows[0]?.[0] || "";
    salesEnd = pRes.rows[0]?.[1] || "";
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
      FROM ${salesSource}${psWhere}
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
      insights.push(`Payment status by record: ${parts.join(", ")}. Sales include recorded amounts regardless of collection.`);
    }
  }

  // 2. Check approved Products catalog relationship for COGS & Gross Profit & Categories
  const charts: WorkbookChartCard[] = [];
  const productOptions = scoped.filter(({ dataset, semantic }) =>
    dataset.id !== sales.id
    && Boolean(findColumn(semantic.fields, /\b(unit cost|cost per unit)\b/, true)),
  );
  const productEntry = productOptions.length===1 ? productOptions[0] : undefined;
  if(productOptions.length>1)limitations.push("Several tables contain unit costs. Choose one cost source before calculating profit.");
  async function validatedLookup(target: Dataset) {
    if (filterOptions.combined) return;
    let link = activeLink(relationships,sales.id,target.id);
    if (!link && !relationships.some(r=>[r.fromDatasetId,r.toDatasetId].includes(sales.id) && [r.fromDatasetId,r.toDatasetId].includes(target.id))) {
      const keys=sales.columns.filter(c=>/^(product|item|customer|client) (id|code)$/.test(words(c.name)) &&
        target.columns.some(t=>t.name===c.name && t.type===c.type));
      if(keys.length!==1 || target.columns.some(t=>/ (date|period)$/.test(words(t.name))))return;
      const key=keys[0].name;
      const safety=await inspectConnectionSafety(sales,key,target,key);
      if(safety.rightDuplicates || safety.matchedLeft<0.95*safety.leftRows || !safety.matchedLeft)return;
      link={id:"analysis-"+target.id,active:true,direction:"single",cardinality:"N:1",fromDatasetId:sales.id,fromColumns:[key],toDatasetId:target.id,toColumns:[key]};
    }
    if (!link) return;
    const names = link.fromDatasetId===sales.id ? link.toColumns : link.fromColumns;
    const factColumns = link.fromDatasetId===sales.id ? link.fromColumns : link.toColumns;
    if (factColumns.length !== names.length || factColumns.some(name=>!sales.columns.some(c=>c.name===name))) return;
    if (await uniqueLookup(target,names)) return link;
    limitations.push("Duplicate or empty lookup keys prevented a join to " + (target.workbookTableName ?? target.name) + ".");
  }
  const productRel = productEntry ? await validatedLookup(productEntry.dataset) : undefined;
  let grossProfit: number | undefined;
  let cogs: number | undefined;

  if (productEntry && productRel && valid === records && qtyCount === records && (!discount || discountCol) && (!recorded || (reconciled && (discountCol || /net sales/i.test(recorded.name))))) {
    const prod = productEntry.dataset;
    const prodFields = productEntry.semantic.fields;
    const { rightCol: pProdCol } = pairColumns(productRel, sales.id);
    const unitCostCol = findColumn(prodFields, /\b(unit cost|cost per unit)\b/, true)!;
    const prodCatCol = findColumn(prodFields, /\b(category|group|department)\b/);
    const prodNameCol = findColumn(prodFields, /\b(product name|item name|name)\b/);

    const costCurrency = unitCostCol.currency;
    if (currency && costCurrency && currency === costCurrency) {
      const cogsRes = await query(sales, `
        SELECT
          sum(COALESCE(CAST(s.${identifier(qtyCol.name)} AS DOUBLE), 0) * COALESCE(CAST(p.${identifier(unitCostCol.name)} AS DOUBLE), 0)) AS cogs,
          count(*) FILTER (WHERE p.${identifier(pProdCol)} IS NULL OR p.${identifier(unitCostCol.name)} IS NULL) AS unmatched
        FROM ${salesSource} s
        LEFT JOIN ${relation(prod.id)} p
          ON ${lookupPredicate(productRel,sales.id,'p')}${salesJoinWhere}
      `);
      cogs = Number(cogsRes.rows[0]?.[0] ?? 0);
      const unmatchedProd = Number(cogsRes.rows[0]?.[1] ?? 0);
      if (unmatchedProd > 0) {
        limitations.push("Missing product costs prevent a reliable gross profit calculation.");
      } else {
      grossProfit = netSales - cogs;
      kpis.push({ ...metric("COGS",cogs,money(cogs),"Quantity × product unit cost","Sum of quantity × matched unit cost"),sourceTable:salesLabel+" + "+(prod.workbookTableName ?? prod.sheet ?? prod.name) });

      kpis.splice(1, 0, {
        title: "Gross profit",
        value: money(grossProfit),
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
      }
      if (prodCatCol) {
        const catRes = await query(sales, `
          SELECT COALESCE(trim(CAST(p.${identifier(prodCatCol.name)} AS VARCHAR)), 'Unmatched') AS cat,
                 ROUND(sum(${joinedSales}), 2) AS net_sales
          FROM ${salesSource} s
          LEFT JOIN ${relation(prod.id)} p
            ON ${lookupPredicate(productRel,sales.id,'p')}${salesJoinWhere}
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
                 ROUND(sum(${joinedSales}), 2) AS net_sales
          FROM ${salesSource} s
          LEFT JOIN ${relation(prod.id)} p
            ON ${lookupPredicate(productRel,sales.id,'p')}${salesJoinWhere}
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
  } else if (productEntry && productRel) {
    limitations.push("Gross profit omitted because transaction amounts or discount units could not be reconciled.");
  } else if (productEntry) {
    limitations.push(`Connect ${sales.workbookTableName ?? sales.sheet} to ${productEntry.dataset.workbookTableName ?? productEntry.dataset.sheet} in Clean to calculate product cost and gross profit.`);
  }

  // 3. Monthly net sales trend
  if (dateCol) {
    const dSql = safeDateSql(identifier(dateCol.name), dateCol.type);
    const mWhere = salesPreds.length ? `${salesWhere} AND ${dSql} IS NOT NULL` : ` WHERE ${dSql} IS NOT NULL`;
    const mRes = await query(sales, `
      SELECT strftime(${dSql}, '%Y-%m') AS month, ROUND(sum(${lineNetExpr}), 2) AS net_sales, sum(${qExpr}) AS units
      FROM ${salesSource}${mWhere}
      GROUP BY 1 HAVING count(${lineNetExpr}) > 0 ORDER BY 1 ASC
    `);
    if (mRes.rows.length >= 2) {
      const ranked = [...mRes.rows].sort((a,b)=> Number(b[1])-Number(a[1]));
      const high = ranked[0], low = ranked.at(-1)!;
      const comparison = `Highest monthly sales: ${high[0]} (${money(Number(high[1]))}). Lowest: ${low[0]} (${money(Number(low[1]))}).`;
      insights.unshift(comparison);
      const growth = valid === records && dated === records ? monthChange(mRes.rows,salesStart,salesEnd) : undefined;
      if (growth) insights.splice(1,0,growth);
      limitations.push("Monthly totals cover observed dates only. Boundary months may be partial. Growth requires adjacent months inside the observed range.");
      if (qtyCount === records) charts.push({
        title:"Monthly quantity", note:"Units sold by month",
        result:{columns:["Month","Units"],rows:mRes.rows.map(r=>[r[0],r[2]])},
        mapping:{kind:"line",dimension:dateCol.name,measure:qtyCol.name,second:qtyCol.name,aggregation:"sum",sort:"dimension"}
      });
      let cumulative = 0;
      const months = mRes.rows.map(([period, value, units]) => {
        cumulative += Number(value);
        return [period, money(Number(value)), units, money(cumulative)];
      });
      charts.unshift({
        details: { columns: ["Month", amountLabel, "Units", "Running total"], rows: months },
        title: "Monthly " + amountLabel.toLowerCase(),
        note: salesStart && salesEnd ? `${salesStart} to ${salesEnd}` : "Monthly trend",
        finding: comparison,
        result: { columns: ["Month", "Net sales"], rows: mRes.rows.map(r => [r[0], r[1]]) },
        mapping: { kind: "line", dimension: dateCol.name, measure: priceCol.name, second: priceCol.name, aggregation: "sum", sort: "dimension" },
      });
    }
  }

  const pivots = await salesPivots(sales,dimensions.map(f=>f.name),salesWhere,lineNetExpr,qExpr,pExpr,recorded?.name ?? priceCol.name,amountLabel,netSales,money,salesSource);
  charts.push(...pivots.charts);
  insights.push(...pivots.insights);

  // 4. Net sales by channel
  if (channelCol) {
    const chWhere = salesPreds.length
      ? `${salesWhere} AND ${identifier(channelCol.name)} IS NOT NULL`
      : ` WHERE ${identifier(channelCol.name)} IS NOT NULL`;
    const chRes = await query(sales, `
      SELECT trim(CAST(${identifier(channelCol.name)} AS VARCHAR)) AS channel, ROUND(sum(${lineNetExpr}), 2) AS net_sales
      FROM ${salesSource}${chWhere}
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
      FROM ${salesSource}${psWhere} GROUP BY 1 ORDER BY 2 DESC
    `);
    if (psChartRes.rows.length >= 2) {
      charts.push({
        title: "Records by payment status",
        note: "Includes paid and unpaid records",
        result: { columns: [payStatusCol.name, "Records"], rows: psChartRes.rows.map(r => [r[0], r[1]]) },
        mapping: { kind: "bar", dimension: payStatusCol.name, measure: payStatusCol.name, second: payStatusCol.name, aggregation: "count", sort: "descending" },
      });
    }
  }

  // 6. Customer coverage & validated LEFT JOIN check
  const customerEntry = scoped.find(({ dataset, semantic }) =>
    dataset.id !== sales.id
    && (/\bcustomer\b/i.test(dataset.workbookTableName ?? dataset.sheet ?? dataset.name) || Boolean(findColumn(semantic.fields, /\b(customer name|preferred contact)\b/))),
  );
  const customerRel = customerEntry ? await validatedLookup(customerEntry.dataset) : undefined;
  if (customerEntry && custKeyCol) {
    const cust = customerEntry.dataset;
    const distinctCustRes = await query(sales, `SELECT count(DISTINCT trim(CAST(${identifier(custKeyCol.name)} AS VARCHAR))) FROM ${salesSource}${salesWhere}`);
    const distinctCustInSales = Number(distinctCustRes.rows[0]?.[0] ?? 0);
    if (customerRel) {
      const { rightCol: ccCol } = pairColumns(customerRel, sales.id);
      const unmRes = await query(sales, `
        SELECT count(*) FILTER (WHERE c.${identifier(ccCol)} IS NULL)
        FROM ${salesSource} s
        LEFT JOIN ${table(cust.id)} c ON ${lookupPredicate(customerRel,sales.id,'c')}${salesJoinWhere}
      `);
      const unmatched = Number(unmRes.rows[0]?.[0] ?? 0);
      if (unmatched > 0) {
        limitations.push(`${unmatched.toLocaleString()} order (${cust.rowCount.toLocaleString()} master customers vs ${distinctCustInSales.toLocaleString()} customer IDs in sales) has an unmatched customer ID and is preserved in sales totals.`);
      }
      const customerName = findColumn(customerEntry.semantic.fields,/^(customer|client) name$/);
      const customerId = `trim(CAST(s.${identifier(custKeyCol.name)} AS VARCHAR))`;
      const label = customerName ? `coalesce(trim(CAST(c.${identifier(customerName.name)} AS VARCHAR)),'Unmatched') || ' · ' || ${customerId}` : customerId;
      const ranking = await query(sales, `SELECT ${label},round(sum(${joinedSales}),2)
        FROM ${salesSource} s LEFT JOIN ${table(cust.id)} c ON ${lookupPredicate(customerRel,sales.id,'c')}${salesJoinWhere}
        GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 10`);
      charts.push({
        title:"Top customers by net sales", note:"Grouped by customer ID",
        result:{columns:["Customer","Net sales"],rows:ranking.rows},
        mapping:{kind:"bar",dimension:custKeyCol.name,measure:priceCol.name,second:priceCol.name,aggregation:"sum",sort:"descending"}
      });
      const segCol = findColumn(customerEntry.semantic.fields, /^region$/) ?? findColumn(customerEntry.semantic.fields, /\b(customer type|segment|city)\b/);
      if (segCol) {
        const custRegionRes = await query(sales, `
          SELECT COALESCE(trim(CAST(c.${identifier(segCol.name)} AS VARCHAR)), 'Unmatched') AS grp,
                 ROUND(sum(${joinedSales}), 2) AS net_sales
          FROM ${salesSource} s
          LEFT JOIN ${table(cust.id)} c ON ${lookupPredicate(customerRel,sales.id,'c')}${salesJoinWhere}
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
  const expenseOptions = scoped.filter(({ dataset, semantic }) =>
    dataset.id !== sales.id
    && (/\bexpenses?\b/i.test(dataset.workbookTableName ?? dataset.sheet ?? dataset.name)
      || Boolean(findColumn(semantic.fields, /\b(expense id|expense category|expense amount)\b/)))
    && Boolean(findColumn(semantic.fields, /\b(amount|cost|spend)\b/, true)),
  );
  const expenseEntry=expenseOptions.length===1?expenseOptions[0]:undefined;
  if(expenseOptions.length>1)limitations.push("Several expense tables could apply. Expenses are separate until the reporting scope is clear.");
  let expenseCurrency = expenseEntry && findColumn(expenseEntry.semantic.fields,/\b(amount|cost|spend)\b/,true)?.currency;
  let validExpenseUnits = true;
  if (expenseEntry?.semantic.currencyFields.length) {
    const unit = identifier(expenseEntry.semantic.currencyFields[0].name);
    const code = `nullif(upper(trim(cast(${unit} as varchar))),'')`;
    const [units] = (await query(expenseEntry.dataset, `SELECT count(distinct ${code}),count(${code})=count(*),min(${code}) FROM ${table(expenseEntry.dataset.id)}`)).rows;
    validExpenseUnits = expenseEntry.semantic.currencyFields.length === 1 && Number(units[0])===1 && units[1]==="true"
      && /^[A-Z]{3}$/.test(units[2] ?? "") && (!expenseCurrency || units[2]===expenseCurrency);
    if (validExpenseUnits) expenseCurrency = units[2]!;
    else limitations.push("Expense currency codes are missing, mixed or conflict with the amount header. Expense totals are withheld.");
  }
  if (expenseEntry && validExpenseUnits) {
    const exp = expenseEntry.dataset;
    const expFields = expenseEntry.semantic.fields;
    const expAmtCol = findColumn(expFields, /\b(amount|cost|spend)\b/, true)!;
    const expCatCol = findColumn(expFields, /\b(category|department)\b/);
    const expDateCol = expFields.find(f => f.role === "Date and time");
    const expCurr = expenseCurrency;
    if (filters?.categoryValue || filters?.values?.length) limitations.push("Expense totals are company-wide and do not use the sales group selection.");

    const expPreds: string[] = [];
    if (expDateCol && filters?.dateFrom) {
      expPreds.push(`${safeDateSql(identifier(expDateCol.name), expDateCol.type)} >= DATE ${literal(filters.dateFrom)}`);
    }
    if (expDateCol && filters?.dateTo) {
      expPreds.push(`${safeDateSql(identifier(expDateCol.name), expDateCol.type)} <= DATE ${literal(filters.dateTo)}`);
    }
    const expWhere = expPreds.length ? ` WHERE ${expPreds.join(" AND ")}` : "";

    const expSumRes = await query(exp, `SELECT sum(CAST(${identifier(expAmtCol.name)} AS DOUBLE)), count(*)=count(${identifier(expAmtCol.name)}) FROM ${relation(exp.id)}${expWhere}`);
    const opex = Number(expSumRes.rows[0]?.[0] ?? 0);

    let expPeriodOk = false;
    let expRange = "";
    if (expDateCol) {
      const edSql = safeDateSql(identifier(expDateCol.name), expDateCol.type);
      const epRes = await query(exp, `SELECT min(${edSql})::VARCHAR, max(${edSql})::VARCHAR FROM ${relation(exp.id)}${expWhere}`);
      const eStart = epRes.rows[0]?.[0] ?? "";
      const eEnd = epRes.rows[0]?.[1] ?? "";
      expRange = eStart && eEnd ? `${eStart} to ${eEnd}` : "";
      expPeriodOk = Boolean(salesStart && salesEnd && eStart && eEnd && eStart.slice(0,7) === salesStart.slice(0,7) && eEnd.slice(0,7) === salesEnd.slice(0,7));
    }

    const currencyOk = Boolean(currency && expCurr && currency === expCurr);
    if (expSumRes.rows[0]?.[0] != null) kpis.push({
      title: "Operating expenses",
      sourceTable: exp.workbookTableName ?? exp.name, sourceVersion: exp.step?.label ?? "Original",
      value: formatMoney(opex, expCurr, 2),
      rawValue: opex,
      note: expRange || `${exp.rowCount.toLocaleString()} expense entries`,
    });

    if (grossProfit !== undefined && expSumRes.rows[0]?.[1]==="true" && currencyOk && expPeriodOk && !filters?.categoryValue && !filters?.values?.length) {
      const opResult = grossProfit - opex;
      insights.unshift(`Gross profit of ${money(grossProfit)} less operating expenses of ${money(opex)} gives an operating result of ${money(opResult)}.`);
      kpis.push({
        title: "Operating result",
        value: formatMoney(opResult, currency ?? expCurr, 2),
        rawValue: opResult,
        note: "Gross profit minus operating expenses (before other income/taxes)",
      });
      definitions.push({
        term: "Operating result",
        meaning: "Gross profit minus operating expenses over the matching period (before non-operating items and taxes).",
      });
    } else if (filters?.categoryValue || filters?.values?.length) {
      limitations.push("Operating result is omitted while filtering sales by group because operating expenses apply company-wide.");
    } else if (grossProfit !== undefined && (!currencyOk || !expPeriodOk)) {
      limitations.push("Operating result was omitted because Sales and Expenses cover non-overlapping currencies or date ranges.");
    }

    if (expCatCol && expSumRes.rows[0]?.[0] != null) {
      const eCatWhere = expPreds.length
        ? `${expWhere} AND ${identifier(expCatCol.name)} IS NOT NULL`
        : ` WHERE ${identifier(expCatCol.name)} IS NOT NULL`;
      const eCatRes = await query(exp, `
        SELECT trim(CAST(${identifier(expCatCol.name)} AS VARCHAR)) AS cat,
               ROUND(sum(COALESCE(CAST(${identifier(expAmtCol.name)} AS DOUBLE), 0)), 2) AS amount
        FROM ${relation(exp.id)}${eCatWhere} GROUP BY 1 ORDER BY 2 DESC
      `);
      charts.push({
        title: "Operating expenses by category",
        sourceTable: exp.workbookTableName ?? exp.name, sourceVersion: exp.step?.label ?? "Original",
        note: expRange || "Independent expense breakdown",
        finding: eCatRes.rows[0] ? `${eCatRes.rows[0][0]} accounts for ${formatMoney(Number(eCatRes.rows[0][1]), expCurr ?? currency)}.` : undefined,
        result: { columns: [expCatCol.name, "Expenses"], rows: eCatRes.rows.map(r => [r[0], r[1]]) },
        mapping: { kind: "bar", dimension: expCatCol.name, measure: expAmtCol.name, second: expAmtCol.name, aggregation: "sum", sort: "descending" },
      });
    }
  }

  // 8. Independent Inventory Snapshot summary (never summed over order rows)
  const invEntry = scoped.find(({ dataset, semantic }) =>
    dataset.id !== sales.id
    && Boolean(findColumn(semantic.fields, /\b(stock quantity|stock|on hand)\b/, true)),
  );
  if (invEntry) {
    const inv = invEntry.dataset;
    const invFields = invEntry.semantic.fields;
    const stockCol = findColumn(invFields, /\b(stock quantity|stock|on hand)\b/, true)!;
    const reorderCol = findColumn(invFields, /\b(reorder level|reorder|min stock)\b/, true);
    const sId = identifier(stockCol.name);
    const snapshot = invFields.find(f=>f.role==="Date and time");
    const productId = findColumn(invFields,/^(product id|sku|item id)$/);
    const dateKey = snapshot ? identifier(snapshot.name) : undefined;
    const invRes = await query(inv, `
      SELECT
        sum(COALESCE(CAST(${sId} AS DOUBLE), 0)) AS total_stock,
        count(*) FILTER (WHERE CAST(${sId} AS DOUBLE) = 0) AS out_of_stock,
        ${reorderCol ? `CASE WHEN count(${identifier(reorderCol.name)})=count(*) THEN count(*) FILTER (WHERE CAST(${sId} AS DOUBLE) < CAST(${identifier(reorderCol.name)} AS DOUBLE)) END` : "NULL"} AS below_reorder,
        ${dateKey ? `count(distinct ${dateKey})=1 AND count(${dateKey})=count(*)` : "true"},
        ${productId ? `count(distinct nullif(trim(CAST(${identifier(productId.name)} AS VARCHAR)), ''))=count(*)` : "false"},
        count(${sId})=count(*)
      FROM ${relation(inv.id)}
    `);
    const totalStock = Number(invRes.rows[0]?.[0] ?? 0);
    const outOfStock = Number(invRes.rows[0]?.[1] ?? 0);
    const belowReorder = invRes.rows[0]?.[2] == null ? undefined : Number(invRes.rows[0][2]);
    if (!invRes.rows[0].slice(3).every(v=>v==="true")) {
      limitations.push("Inventory totals require one snapshot date, a unique product key and complete stock quantities.");
    } else {
      const sourceTable = inv.workbookTableName ?? inv.sheet ?? inv.name;
      const sourceVersion = inv.step?.label ?? "Original";
      const scope = "Workbook snapshot · independent of sales filters";
      kpis.push({title:"Stock quantity",rawValue:totalStock,value:formatNumber(totalStock),note:scope,sourceTable,sourceVersion},
        {title:"Out-of-stock products",rawValue:outOfStock,value:formatNumber(outOfStock),note:"Zero units · "+scope,sourceTable,sourceVersion});
      if (belowReorder !== undefined) {
        kpis.push({title:"Below reorder level", rawValue:belowReorder, value:formatNumber(belowReorder),
          note:"Stock below the product threshold · "+scope, sourceTable, sourceVersion});
      } else if (reorderCol) {
        limitations.push("Some products have no reorder level. Complete the missing thresholds to compare stock with reorder levels.");
      }
      if (productId) {
        const stock = await query(inv,`SELECT CAST(${identifier(productId.name)} AS VARCHAR),${sId}
          FROM ${relation(inv.id)} ORDER BY 2,1 LIMIT 10`);
        charts.push({title:"Lowest stock by product",note:scope,sourceTable,sourceVersion,
          result:{columns:[productId.name,stockCol.name],rows:stock.rows},
          mapping:{kind:"bar",dimension:productId.name,measure:stockCol.name,second:stockCol.name,aggregation:"sum",sort:"dimension"}});
      }
      insights.push(
      `Inventory snapshot (${inv.rowCount} products): ${totalStock.toLocaleString()} total units on hand · ${outOfStock} out of stock${belowReorder !== undefined ? ` · ${belowReorder} strictly below reorder level` : ""}.`,
      );
    }
  }

  if (orders && valid===records && /order/i.test(order!.name)) kpis.push(metric("Average order value",netSales/orders,money(netSales/orders),"Per distinct order",amountLabel+" divided by distinct orders"));
  if (grossProfit!==undefined && netSales>0) {
    const margin = 100*grossProfit/netSales;
    kpis.push(metric("Gross margin",margin,fmtPercent(margin),"After product costs","Gross profit / net sales"));
    definitions.push({term:"Gross margin",meaning:fmtPercent(margin)+" of net sales after product costs."});
    insights.push("Product costs absorb "+fmtPercent(100-margin)+" of sales. Gross margin is "+fmtPercent(margin)+" before overhead.");
    const operating=kpis.find(k=>k.title==="Operating result");
    if (operating && cogs!=null) charts.push({
      title:"From sales to operating result",section:"Finance",note:currency ?? "Amounts",
      result:{columns:["Stage","Amount"],rows:[["Sales",String(netSales)],["Products",String(-cogs)],["Expenses",String(operating.rawValue!-grossProfit)],["Result",String(operating.rawValue)]]},
      mapping:{kind:"waterfall",dimension:"Stage",measure:"Amount",second:"Amount",aggregation:"sum",sort:"dimension"}
    });
  }
  if (kpis.length < 6) kpis.push(averageKpi);
  else definitions.push({term:"Average per record",meaning:averageKpi.value + " per recorded sales amount"});
  const supporting = await query(sales,`SELECT * FROM ${salesSource}${salesWhere} LIMIT 50`);
  return {
    supporting,scopeNote,
    title: grossProfit!==undefined ? "Sales & profitability" : "Sales performance",
    primary: sales,
    tables,
    kpis,
    charts: charts.map(c => ({
      ...c,
      title:c.title.replace(/net sales/gi, m=>m[0]==='N'?amountLabel:amountLabel.toLowerCase()),
      result:{...c.result,columns:c.result.columns.map(col=>col==='Net sales'?amountLabel:col)},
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

export function orderDashboardCharts(charts: WorkbookChartCard[], order: string[] = []) {
  if (!order.length) return charts;
  const rank = new Map(order.map((title, i) => [title, i]));
  return [...charts].sort((a, b) => (rank.get(a.title) ?? order.length) - (rank.get(b.title) ?? order.length));
}

export const overviewChartLimit = 4;

export function buildWorkbookReport(
  data: Dataset,
  analysis: WorkbookAnalysis,
  opts?: { charts?: WorkbookChartCard[]; aiSummary?: string; cleanedSheetsCount?: number; unresolvedIssuesCount?: number },
): Report {
  const section = (part: Pick<Section, "kind" | "title" | "text"> & { result?: Result }): Section => ({
    ...part,
    id: crypto.randomUUID(),
    title: part.title.slice(0, 240),
  });
  const bookTitle = data.workbookName?.replace(/\.[^.]+$/, "") ?? data.workbookTableName ?? data.name;
  const changed = opts?.cleanedSheetsCount ?? analysis.tables.filter(d => Boolean(d.parentId)).length;
  const cleaningNote = changed + " of " + analysis.tables.length + " tables changed. Original workbook preserved.";
  const reviewNote = opts?.unresolvedIssuesCount ? " Optional decisions remaining: " + opts.unresolvedIssuesCount + "." : "";

  const execSummaryText = [
    analysis.insights.slice(0, 2).join(" ") || (!analysis.kpis.length ? "No measurable fields were found in this selection." : ""),
    analysis.scopeNote,
    ...analysis.definitions.filter(d=>d.term.includes("filter") || d.term==="Sales scope" || d.term==="Analysis scope").map(d=>d.term+" · "+d.meaning),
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
      text: [execSummaryText, cleaningNote + reviewNote].filter(Boolean).join("\n\n"),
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

  const charts = opts?.charts ?? analysis.charts;
  const chartPages: ReportPage[] = [];
  for (let i = 0; i < charts.length; i += 2) {
    const chunk = charts.slice(i, i + 2);
    chartPages.push({
      id: crypto.randomUUID(),
      name: `Analysis & Visuals${charts.length >= 4 ? ` (${Math.floor(i / 2) + 1})` : ""}`,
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

  const remainingInsights = analysis.insights.slice(2);
  const closingSections: Section[] = [
    ...(remainingInsights.length ? [section({
      kind: "narrative",
      title: "Further findings and next steps",
      text: remainingInsights.map(item => "• " + item).join("\n"),
    })] : []),
    section({
      kind: "table",
      title: "Data overview & scope",
      text: "Table sizes before dashboard filters. Related tables can describe the same records.",
      result: {
        columns: ["Source table", "Classification", "Rows × Cols", "State", "Scope note"],
        rows: overviewRows,
      },
    }),
    ...(analysis.definitions.length
      ? [section({
        kind: "table",
        title: "Calculation methodology & definitions",
        text: "Calculations use the selected workbook versions and active filters.",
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
        : "Review source values and reporting coverage before comparing periods.",
    }),
  ];

  // Keep a lone final chart with the notes. Long notes still flow onto additional PDF pages.
  const lastChart = chartPages.at(-1)?.sections.length === 1 ? chartPages.pop() : undefined;
  if (lastChart) closingSections.unshift(...lastChart.sections);
  const pages: ReportPage[] = [
    { id: crypto.randomUUID(), name: "Executive Summary", sections: page1Sections },
    ...chartPages,
    { id: crypto.randomUUID(), name: lastChart ? "Analysis & notes" : "Findings & Methodology", sections: closingSections },
  ];

  const base = freshReport(analysis.primary);
  const report: Report = {
    ...base,
    title: `${analysis.title ?? bookTitle} · Executive report`.slice(0, 240),
    reportingPeriod: analysis.reportingPeriod,
    description: [data.workbookName ?? data.name, analysis.reportingPeriod].filter(Boolean).join(" · "),
    headerText: "CLEANLYTICS · EXECUTIVE ANALYSIS",
    footerText: "Cleanlytics · Processed 100% locally in your browser",
    theme: {
      name: "Cleanlytics Editorial",
      palette: ["#C85A2E", "#2C5E8A", "#4A7C59", "#B45309", "#6D4C7D"],
      font: "sans-serif",
    },
    freshnessNote: undefined,
  };

  return syncTopSections(report, pages, pages[0].id);
}
