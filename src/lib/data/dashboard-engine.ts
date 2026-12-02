import {
  aggregate,
  compileMeasureExpr,
  deriveInsights,
  finite,
  numeric,
  query,
  recommend,
  statistics,
  temporal,
  where,
  type Filter,
  type Insight,
  type Result,
} from "./analytics";
import type { Dataset, Project, SavedQuery } from "./catalog";
import { database, ensureTable, identifier, table } from "./engine";
import { queryModel, validateModel } from "./modeling";
import { runTechnique, techniqueConfigurations } from "./module7-techniques";
import { compileSelect } from "./select";
import { chartKinds, versionOf, type Aggregation, type Visualization, type VizFilter } from "./visualization-config";
import { compileVizFilters, runVisualization } from "./visualization-query";
import { runViz } from "./visualization-source";
import type { Board, BoardPage, Position, Widget } from "./board-types";
import { getBoardPages, newWidget, querySchema } from "./boards";

export interface WidgetMetrics {
  queryMs: number;
  renderMs?: number;
  rowCount: number;
  sampled: boolean;
  truncated: boolean;
  cached: boolean;
  fetchedAt: number;
}

export interface KpiComparison {
  primary: number;
  compare?: number;
  deltaPct?: number;
  target?: number;
  sparkline?: string[];
}

export interface WidgetExecutionOutput {
  result: Result;
  comparison?: KpiComparison;
  insights?: Insight[];
  slicerValues?: string[];
  slicerBounds?: { min: string; max: string };
  notes: string[];
  metrics: WidgetMetrics;
}

const CACHE_LIMIT = 80;
const queryCache = new Map<string, WidgetExecutionOutput>();

export function clearDashboardCache() {
  queryCache.clear();
}

function vizFiltersToSql(data: Dataset, nested?: VizFilter[]): string {
  if (!nested?.length) return "";
  return compileVizFilters(data, nested.filter(f => f.enabled));
}

function buildCombinedWhere(data: Dataset, filters: Filter[], nested?: VizFilter[]): string {
  const baseWhere = where(data, filters).replace(/^ WHERE /, "");
  const nestedSql = vizFiltersToSql(data, nested);
  const parts = [baseWhere, nestedSql].filter(Boolean).map(p => `(${p})`);
  return parts.length ? ` WHERE ${parts.join(" AND ")}` : "";
}

export function resolveDynamicTitle(widget: Widget, board: Board, filters: Filter[], kpiValue?: number): string {
  const raw = (widget.dynamicTitle?.trim() || widget.title || `${widget.widgetType ?? widget.mapping.kind} · ${widget.mapping.measure}`);
  return raw.replace(/\{([a-zA-Z0-9_.\s-]+)\}/g, (_, token: string) => {
    const key = token.trim();
    if (key.toLowerCase() === "board") return board.name;
    if (key.toLowerCase() === "value" && kpiValue !== undefined && Number.isFinite(kpiValue)) {
      return Number.isInteger(kpiValue) ? kpiValue.toLocaleString() : kpiValue.toFixed(2);
    }
    if (key.toLowerCase().startsWith("filter.")) {
      const col = key.slice(7).trim();
      const match = filters.find(f => f.field.toLowerCase() === col.toLowerCase() && f.value);
      return match ? match.value : "All";
    }
    const direct = filters.find(f => f.field.toLowerCase() === key.toLowerCase() && f.value);
    return direct ? direct.value : `{${token}}`;
  });
}

export function evaluateVisibility(widget: Widget, filters: Filter[], result?: Result): boolean {
  if (widget.hidden) return false;
  const rule = widget.visibilityRule;
  if (!rule || !rule.fieldOrMetric.trim()) return true;
  const filterMatch = filters.find(f => f.field.toLowerCase() === rule.fieldOrMetric.toLowerCase());
  const rawVal = filterMatch ? filterMatch.value : (result?.rows[0]?.[result.rows[0].length - 1] ?? "");
  if (rule.op === "not_empty") return Boolean(rawVal && rawVal.trim() !== "");
  const a = Number(rawVal), b = Number(rule.threshold);
  if (rule.op === "=") return String(rawVal ?? "").toLowerCase() === rule.threshold.toLowerCase();
  if (Number.isFinite(a) && Number.isFinite(b)) {
    return rule.op === ">" ? a > b : a < b;
  }
  return true;
}

function applyScenarioScale(result: Result, w: Widget, scenarioMultipliers: Record<string, number>): Result {
  const mult = scenarioMultipliers[w.mapping.measure] ?? 1;
  if (mult === 1) return result;
  if (w.mapping.kind === "kpi") {
    const v = Number(result.rows[0]?.[0]);
    if (!Number.isFinite(v)) return result;
    return { ...result, rows: [[String(Number((v * mult).toFixed(4)))]] };
  }
  const valueColIdx = result.columns.length - 1;
  if (valueColIdx < 1) return result;
  return {
    ...result,
    rows: result.rows.map(r => r.map((cell, idx) => {
      if (idx !== valueColIdx || cell == null) return cell;
      const n = Number(cell);
      return Number.isFinite(n) ? String(Number((n * mult).toFixed(4))) : cell;
    })),
  };
}

function widgetToModule9Config(data: Dataset, w: Widget): Visualization {
  const kind = (chartKinds as readonly string[]).includes(w.mapping.kind)
    ? (w.mapping.kind as Visualization["kind"])
    : "bar";
  const bindings: Visualization["bindings"] = {};
  const dim = { field: w.mapping.dimension, agg: "none" as const };
  const val = {
    field: w.mapping.measure,
    agg: (["sum", "avg", "count", "min", "max", "median", "stddev"].includes(w.mapping.aggregation)
      ? w.mapping.aggregation
      : w.mapping.aggregation === "stddev_samp"
        ? "stddev"
        : "sum") as Aggregation,
    expression: w.customExpr?.trim() || undefined,
  };
  if (kind === "scatter" || kind === "bubble") {
    bindings.x = [{ field: w.mapping.dimension, agg: "none" }];
    bindings.y = [{ field: w.mapping.measure, agg: "none" }];
    if (kind === "bubble") bindings.size = [{ field: w.mapping.second || w.mapping.measure, agg: "none" }];
  } else if (kind === "histogram" || kind === "gauge") {
    bindings.value = [kind === "histogram" ? { field: w.mapping.measure, agg: "none" } : val];
  } else if (kind === "sankey") {
    bindings.source = [dim];
    bindings.destination = [{ field: w.mapping.second || w.mapping.dimension, agg: "none" }];
    bindings.value = [val];
  } else if (kind === "candlestick") {
    const col = w.mapping.measure;
    bindings.category = [dim];
    bindings.open = [{ field: col, agg: "none" }];
    bindings.high = [{ field: col, agg: "none" }];
    bindings.low = [{ field: col, agg: "none" }];
    bindings.close = [{ field: col, agg: "none" }];
  } else if (kind === "stacked" || kind === "heatmap") {
    bindings.category = [dim];
    bindings[kind === "stacked" ? "series" : "detail"] = [{ field: w.mapping.second || w.mapping.dimension, agg: "none" }];
    bindings.value = [val];
  } else if (kind === "combo" || kind === "bullet") {
    bindings.category = [dim];
    bindings.value = [val];
    bindings[kind === "combo" ? "secondary" : "target"] = [{ field: w.mapping.second || w.mapping.measure, agg: "avg" }];
  } else {
    bindings.category = [dim];
    if (kind !== "table") bindings.value = [val];
  }
  return {
    version: 1,
    title: w.title || kind,
    subtitle: "",
    description: "",
    source: { datasetId: data.id, version: versionOf(data) },
    kind,
    bindings,
    style: {
      theme: "Professional",
      colors: [w.color || "#625acb", "#168080", "#d27737", "#ac498a"],
      labels: w.labels,
      legend: Boolean(w.legend),
      variant: w.variant,
    },
    filters: [],
    rules: [],
    overlays: [],
    options: {
      limit: 40,
      sort: w.mapping.sort === "dimension" ? "category" : "descending",
      calculation: "none",
      window: 3,
      fiscalMonth: 1,
      missing: "keep",
      other: false,
    },
  };
}

export async function executeWidgetQuery(opts: {
  data: Dataset;
  datasets: Dataset[];
  project?: Project;
  widget: Widget;
  filters: Filter[];
  nestedFilters?: VizFilter[];
  savedQueries: SavedQuery[];
  scenarioMultipliers?: Record<string, number>;
  signal?: AbortSignal;
  bypassCache?: boolean;
}): Promise<WidgetExecutionOutput> {
  const {
    data,
    datasets,
    project,
    widget: w,
    filters,
    nestedFilters = [],
    savedQueries,
    scenarioMultipliers = {},
    signal,
    bypassCache,
  } = opts;
  const kind = w.widgetType ?? "chart";
  if (kind === "text" || kind === "image" || kind === "shape" || kind === "nav" || kind === "scenario") {
    return {
      result: { columns: [], rows: [] },
      notes: [],
      metrics: { queryMs: 0, rowCount: 0, sampled: false, truncated: false, cached: false, fetchedAt: Date.now() },
    };
  }

  const allFilters = [...filters, ...(w.filters ?? [])];
  const allNested = [...nestedFilters, ...(w.nestedFilters ?? [])].filter(f => f.enabled);
  const cacheKey = JSON.stringify([data.id, versionOf(data), w, allFilters, allNested, scenarioMultipliers]);
  if (!bypassCache && queryCache.has(cacheKey)) {
    const hit = queryCache.get(cacheKey)!;
    return { ...hit, metrics: { ...hit.metrics, cached: true } };
  }

  const started = performance.now();
  await ensureTable(data);
  signal?.throwIfAborted();

  let result: Result = { columns: [], rows: [] };
  let comparison: KpiComparison | undefined;
  let insights: Insight[] | undefined;
  let slicerValues: string[] | undefined;
  let slicerBounds: { min: string; max: string } | undefined;
  const notes: string[] = [];
  let sampled = false;
  let truncated = false;

  if (w.modelMeasureId && project?.model) {
    const measure = project.model.measures.find(m => m.id === w.modelMeasureId);
    const dimDs = datasets.find(d => d.id === w.modelDimensionId) ?? data;
    if (!measure) throw new Error("Selected model calculated measure no longer exists.");
    result = await queryModel(project.model, datasets, measure, dimDs, [w.modelDimensionField || dimDs.columns[0]?.name || ""], undefined, {
      filters: allFilters.map(f => ({ datasetId: data.id, filter: f })),
      signal,
    });
    notes.push("Validated Data Model relationship query (ambiguity & double-counting guarded).");
  } else if (w.analysisId) {
    const saved = techniqueConfigurations(data).find(a => a.name === w.analysisId);
    if (!saved) throw new Error(`Analytical technique "${w.analysisId}" not found.`);
    const techRes = await runTechnique(data, [...saved.filters, ...allFilters], saved.config, signal);
    result = techRes.chartRows ?? techRes.result;
    notes.push(techRes.note);
  } else if (w.visualization && project) {
    const mappedNested: VizFilter[] = [
      ...allFilters.map((f, i) => ({
        id: "db-f-" + i,
        field: f.field,
        value: f.value,
        op: (f.mode === "from" ? "min" : f.mode === "until" ? "max" : f.mode === "at least" ? "min" : f.mode === "at most" ? "max" : f.mode) as VizFilter["op"],
        enabled: true,
        group: 0,
      })),
      ...allNested,
    ];
    const vz = await runViz(w.visualization.config, datasets, project, mappedNested, signal ?? new AbortController().signal);
    result = vz.result;
    sampled = vz.sampled;
    truncated = vz.truncated;
    notes.push(...vz.notes);
  } else if (kind === "slicer") {
    const col = identifier(w.mapping.dimension);
    const colMeta = data.columns.find(c => c.name === w.mapping.dimension);
    const mode = w.slicerMode ?? "list";
    if (mode === "range" || mode === "date") {
      const bRes = await query(data, `SELECT min(${col}), max(${col}) FROM ${table(data.id)}`, signal);
      slicerBounds = { min: bRes.rows[0]?.[0] ?? "", max: bRes.rows[0]?.[1] ?? "" };
    } else {
      const whereNoSelf = allFilters.filter(f => f.field !== w.mapping.dimension);
      const basePreds = buildCombinedWhere(data, whereNoSelf, allNested).replace(/^ WHERE /, "");
      const fullPreds = [basePreds, `${col} IS NOT NULL`].filter(Boolean).map(p => `(${p})`).join(" AND ");
      const sRes = await query(
        data,
        `SELECT DISTINCT CAST(${col} AS VARCHAR) AS v FROM ${table(data.id)} WHERE ${fullPreds} ORDER BY 1 LIMIT 100`,
        signal,
      );
      slicerValues = sRes.rows.map(r => r[0] ?? "").filter(Boolean);
      if (sRes.rows.length >= 100) notes.push("Slicer lists first 100 distinct values.");
    }
    if (colMeta && !slicerBounds && !slicerValues?.length) {
      slicerValues = [];
    }
  } else if (kind === "pivot") {
    const rowCol = w.mapping.dimension;
    const colCol = w.pivotColumn || w.mapping.second || rowCol;
    const valCol = w.mapping.measure;
    if (!data.columns.some(c => c.name === rowCol) || !data.columns.some(c => c.name === valCol)) {
      throw new Error("Map valid Row and Measure fields for the Pivot Table.");
    }
    const rId = identifier(rowCol);
    const cId = identifier(colCol);
    const mExpr = w.customExpr?.trim()
      ? compileMeasureExpr(data, w.customExpr)
      : `${w.mapping.aggregation === "count" ? "count(*)" : `${w.mapping.aggregation}(${finite(identifier(valCol))})`}`;
    const whereClause = buildCombinedWhere(data, allFilters, allNested);
    const topColsRes = await query(
      data,
      `SELECT CAST(${cId} AS VARCHAR) AS k FROM ${table(data.id)}${whereClause} GROUP BY 1 ORDER BY count(*) DESC LIMIT 12`,
      signal,
    );
    const pivotHeaders = topColsRes.rows.map(r => r[0] ?? "NULL");
    const rawRes = await query(
      data,
      `SELECT CAST(${rId} AS VARCHAR) AS rkey, CAST(${cId} AS VARCHAR) AS ckey, ${mExpr} AS v FROM ${table(data.id)}${whereClause} GROUP BY 1, 2 ORDER BY 1 LIMIT 1200`,
      signal,
    );
    const rowMap = new Map<string, Map<string, string | null>>();
    for (const [rk, ck, val] of rawRes.rows) {
      const k = rk ?? "NULL";
      const inner = rowMap.get(k) ?? new Map<string, string | null>();
      inner.set(ck ?? "NULL", val);
      rowMap.set(k, inner);
    }
    const rowKeys = [...rowMap.keys()].slice(0, 80);
    result = {
      columns: [rowCol, ...pivotHeaders],
      rows: rowKeys.map(rk => [rk, ...pivotHeaders.map(h => rowMap.get(rk)?.get(h) ?? "0")]),
    };
    if (pivotHeaders.length >= 12 || rowMap.size > 80) {
      truncated = true;
      notes.push("Pivot displays top 12 columns × 80 row groups.");
    }
  } else if (kind === "insight") {
    const aggRes = await aggregate(data, w.mapping, allFilters, undefined, w.customExpr, signal);
    const statRes = await statistics(data, w.mapping.measure, w.mapping.second || w.mapping.measure, allFilters, signal);
    insights = await deriveInsights(data, w.mapping, statRes, aggRes, allFilters);
    result = aggRes;
  } else if (kind === "kpi" || kind === "progress" || kind === "sparkline") {
    const saved = savedQueries.find(q => q.id === w.queryId);
    const schema = saved ? await querySchema(data, saved) : data;
    const combinedWhere = buildCombinedWhere(schema, allFilters, allNested);
    const primaryRes = w.queryId && saved
      ? await aggregate(schema, { ...w.mapping, kind: "kpi" }, [], `(${compileSelect(data, saved.sql, `(SELECT * FROM ${table(data.id)}${where(data, allFilters)}) AS filtered_dataset`)}) AS saved_result`, w.customExpr, signal)
      : await query(data, `SELECT ${w.customExpr?.trim() ? compileMeasureExpr(data, w.customExpr) : w.mapping.aggregation === "count" ? "count(*)" : `${w.mapping.aggregation}(${finite(identifier(w.mapping.measure))})`} AS v FROM ${table(data.id)}${combinedWhere}`, signal);
    const scaled = applyScenarioScale(primaryRes, w, scenarioMultipliers);
    result = scaled;
    const primaryVal = Number(scaled.rows[0]?.[0] ?? 0);

    let compareVal: number | undefined;
    let deltaPct: number | undefined;
    if (w.comparisonField && data.columns.some(c => c.name === w.comparisonField)) {
      const cmpRes = await query(data, `SELECT ${w.mapping.aggregation === "count" ? "count(*)" : `${w.mapping.aggregation}(${finite(identifier(w.comparisonField))})`} FROM ${table(data.id)}${combinedWhere}`, signal);
      const rawCmp = Number(cmpRes.rows[0]?.[0]);
      if (Number.isFinite(rawCmp)) {
        compareVal = rawCmp;
        deltaPct = rawCmp !== 0 ? ((primaryVal - rawCmp) / Math.abs(rawCmp)) * 100 : undefined;
      }
    }
    const dateCol = data.columns.find(c => temporal(c.type));
    let sparkline: string[] | undefined;
    if (kind === "sparkline" || (kind === "kpi" && dateCol)) {
      const grpCol = dateCol?.name ?? w.mapping.dimension;
      if (data.columns.some(c => c.name === grpCol)) {
        const spRes = await aggregate(data, { ...w.mapping, kind: "line", dimension: grpCol, sort: "dimension" }, allFilters, undefined, w.customExpr, signal);
        sparkline = spRes.rows.slice(0, 24).map(r => r[1] ?? "0");
      }
    }
    comparison = {
      primary: primaryVal,
      compare: compareVal,
      deltaPct,
      target: w.targetValue,
      sparkline,
    };
  } else {
    // Standard or extended 24-chart widget
    const legacySupported = new Set(["bar", "line", "area", "pie", "donut", "scatter", "kpi", "table", "treemap", "histogram", "box", "heatmap"]);
    if (!w.queryId && (!legacySupported.has(w.mapping.kind) || w.variant || allNested.length > 0)) {
      const cfg = widgetToModule9Config(data, w);
      const sourceInput = { schema: data, data };
      const vz = await runVisualization(sourceInput, cfg, allNested, signal ?? new AbortController().signal);
      result = applyScenarioScale(vz.result, w, scenarioMultipliers);
      sampled = vz.sampled;
      truncated = vz.truncated;
      notes.push(...vz.notes);
    } else {
      const saved = savedQueries.find(q => q.id === w.queryId);
      if (!w.queryId) {
        result = await aggregate(data, w.mapping, allFilters, undefined, w.customExpr, signal);
      } else {
        if (!saved) throw new Error("Select an available saved query.");
        const schema = await querySchema(data, saved);
        const input = "(SELECT * FROM " + table(data.id) + where(data, allFilters) + ") AS filtered_dataset";
        result = await aggregate(schema, w.mapping, [], "(" + compileSelect(data, saved.sql, input) + ") AS saved_result", w.customExpr, signal);
      }
      result = applyScenarioScale(result, w, scenarioMultipliers);
    }
  }

  const out: WidgetExecutionOutput = {
    result,
    comparison,
    insights,
    slicerValues,
    slicerBounds,
    notes,
    metrics: {
      queryMs: Math.round(performance.now() - started),
      rowCount: result.rows.length,
      sampled,
      truncated,
      cached: false,
      fetchedAt: Date.now(),
    },
  };

  if (queryCache.size >= CACHE_LIMIT) {
    const oldest = queryCache.keys().next().value;
    if (oldest) queryCache.delete(oldest);
  }
  queryCache.set(cacheKey, out);
  return out;
}

export interface BusinessTemplateRole {
  key: "dimension" | "measure" | "date" | "secondary";
  label: string;
  kind: "any" | "numeric" | "temporal" | "categorical";
  required: boolean;
}

export interface BusinessTemplateSpec {
  id: string;
  domain: string;
  title: string;
  description: string;
  roles: BusinessTemplateRole[];
}

export const BUSINESS_TEMPLATES: BusinessTemplateSpec[] = [
  { id: "sales", domain: "Sales", title: "Sales Performance", description: "Revenue KPI, target attainment, regional split, and monthly trajectory.", roles: [
    { key: "measure", label: "Revenue / Sales", kind: "numeric", required: true },
    { key: "dimension", label: "Region / Segment", kind: "categorical", required: true },
    { key: "date", label: "Order Date", kind: "temporal", required: false },
    { key: "secondary", label: "Units / Profit", kind: "numeric", required: false },
  ] },
  { id: "finance", domain: "Finance", title: "Financial Variance & Cashflow", description: "Actual vs budget tracking, cost categories, and margin dynamics.", roles: [
    { key: "measure", label: "Actual Amount", kind: "numeric", required: true },
    { key: "secondary", label: "Budget / Cost", kind: "numeric", required: true },
    { key: "dimension", label: "Department / Account", kind: "categorical", required: true },
    { key: "date", label: "Fiscal Period", kind: "temporal", required: false },
  ] },
  { id: "hr", domain: "Human Resources", title: "People & Compensation", description: "Headcount composition, salary distribution, and tenure cohorts.", roles: [
    { key: "measure", label: "Salary / Tenure", kind: "numeric", required: true },
    { key: "dimension", label: "Department / Role", kind: "categorical", required: true },
    { key: "date", label: "Hire Date", kind: "temporal", required: false },
    { key: "secondary", label: "Performance Score", kind: "numeric", required: false },
  ] },
  { id: "marketing", domain: "Marketing", title: "Campaign Funnel & ROI", description: "Channel spend, conversion pipeline, and campaign ROI breakdown.", roles: [
    { key: "measure", label: "Conversions / Spend", kind: "numeric", required: true },
    { key: "dimension", label: "Channel / Stage", kind: "categorical", required: true },
    { key: "date", label: "Campaign Date", kind: "temporal", required: false },
    { key: "secondary", label: "Clicks / Revenue", kind: "numeric", required: false },
  ] },
  { id: "ecommerce", domain: "E-commerce", title: "Storefront & Basket Pareto", description: "Product Pareto contribution, order values, and fulfillment mix.", roles: [
    { key: "measure", label: "Order Value", kind: "numeric", required: true },
    { key: "dimension", label: "Product / Category", kind: "categorical", required: true },
    { key: "date", label: "Checkout Date", kind: "temporal", required: false },
    { key: "secondary", label: "Quantity", kind: "numeric", required: false },
  ] },
  { id: "education", domain: "Education", title: "Academic Outcomes", description: "Subject score distributions, cohort pass rates, and attendance spread.", roles: [
    { key: "measure", label: "Score / Grade", kind: "numeric", required: true },
    { key: "dimension", label: "Course / Cohort", kind: "categorical", required: true },
    { key: "date", label: "Term Date", kind: "temporal", required: false },
    { key: "secondary", label: "Credits / Attendance", kind: "numeric", required: false },
  ] },
  { id: "healthcare", domain: "Healthcare", title: "Clinical Operations", description: "Patient volume by facility, wait-time distribution, and outcomes.", roles: [
    { key: "measure", label: "Cost / Duration", kind: "numeric", required: true },
    { key: "dimension", label: "Department / Facility", kind: "categorical", required: true },
    { key: "date", label: "Admission Date", kind: "temporal", required: false },
    { key: "secondary", label: "Readmissions / Cases", kind: "numeric", required: false },
  ] },
  { id: "inventory", domain: "Inventory", title: "Stock & Valuation", description: "Warehouse treemap, reorder gaps, and SKU stock distribution.", roles: [
    { key: "measure", label: "Stock Quantity / Value", kind: "numeric", required: true },
    { key: "dimension", label: "SKU / Warehouse", kind: "categorical", required: true },
    { key: "date", label: "Snapshot Date", kind: "temporal", required: false },
    { key: "secondary", label: "Reorder Level", kind: "numeric", required: false },
  ] },
  { id: "supply-chain", domain: "Supply Chain", title: "Logistics & Lead Times", description: "Supplier lead-time spread, freight spend, and delivery volume.", roles: [
    { key: "measure", label: "Lead Time / Freight Cost", kind: "numeric", required: true },
    { key: "dimension", label: "Supplier / Route", kind: "categorical", required: true },
    { key: "date", label: "Ship Date", kind: "temporal", required: false },
    { key: "secondary", label: "Units Shipped", kind: "numeric", required: false },
  ] },
  { id: "customer-analytics", domain: "Customer Analytics", title: "Retention & Segments", description: "Customer tier contribution, spend vs tenure scatter, and churn risks.", roles: [
    { key: "measure", label: "Lifetime Value / Spend", kind: "numeric", required: true },
    { key: "dimension", label: "Segment / Tier", kind: "categorical", required: true },
    { key: "date", label: "Signup Date", kind: "temporal", required: false },
    { key: "secondary", label: "Orders / Frequency", kind: "numeric", required: false },
  ] },
];

export function suggestTemplateMappings(data: Dataset, templateId: string): Record<string, string> {
  const nums = data.columns.filter(c => numeric(c.type));
  const cats = data.columns.filter(c => !numeric(c.type) && !temporal(c.type));
  const dates = data.columns.filter(c => temporal(c.type));
  const spec = BUSINESS_TEMPLATES.find(t => t.id === templateId) ?? BUSINESS_TEMPLATES[0];
  const map: Record<string, string> = {};
  for (const r of spec.roles) {
    if (r.kind === "numeric") {
      map[r.key] = r.key === "secondary" ? (nums[1]?.name ?? nums[0]?.name ?? "") : (nums[0]?.name ?? "");
    } else if (r.kind === "temporal") {
      map[r.key] = dates[0]?.name ?? "";
    } else {
      map[r.key] = cats[0]?.name ?? data.columns[0]?.name ?? "";
    }
  }
  return map;
}

export function buildBusinessTemplateBoard(
  data: Dataset,
  templateId: string,
  mappings: Record<string, string>,
): Board {
  const spec = BUSINESS_TEMPLATES.find(t => t.id === templateId) ?? BUSINESS_TEMPLATES[0];
  for (const r of spec.roles) {
    const picked = mappings[r.key];
    if (r.required && (!picked || !data.columns.some(c => c.name === picked))) {
      throw new Error(`Map required "${r.label}" to an existing column before applying ${spec.domain}.`);
    }
    if (picked && r.kind === "numeric") {
      const meta = data.columns.find(c => c.name === picked);
      if (!meta || !numeric(meta.type)) {
        throw new Error(`"${picked}" must be numeric for "${r.label}".`);
      }
    }
  }

  const measure = mappings.measure;
  const dim = mappings.dimension;
  const dateCol = mappings.date || dim;
  const second = mappings.secondary || measure;
  const baseMapping = recommend(data);
  const w = (
    partial: Partial<Widget> & { title: string; x: number; y: number; w: number; h: number; kind: string },
  ): Widget => {
    const { kind, ...rest } = partial;
    return {
      ...newWidget(data, rest.y),
      ...rest,
      mapping: { ...baseMapping, dimension: rest.mapping?.dimension ?? dim, measure: rest.mapping?.measure ?? measure, second, kind, sort: kind === "line" ? "dimension" : "descending", aggregation: rest.mapping?.aggregation ?? "sum" },
    };
  };

  const overviewWidgets: Widget[] = [
    w({ widgetType: "kpi", kind: "kpi", title: `Total ${measure}`, x: 0, y: 0, w: 3, h: 3, comparisonField: mappings.secondary || undefined }),
    w({ widgetType: "sparkline", kind: "line", title: `${measure} momentum`, x: 3, y: 0, w: 3, h: 3, mapping: { ...baseMapping, dimension: dateCol, measure, second, aggregation: "sum", kind: "line", sort: "dimension" } }),
    w({ widgetType: "slicer", kind: "bar", title: `Filter by ${dim}`, x: 6, y: 0, w: 3, h: 3, slicerSyncGroup: "global", slicerMode: "list" }),
    w({ widgetType: "insight", kind: "bar", title: `${spec.domain} Insights`, x: 9, y: 0, w: 3, h: 3 }),
    w({ widgetType: "chart", kind: "bar", title: `${measure} by ${dim}`, x: 0, y: 3, w: 6, h: 4 }),
    w({ widgetType: "chart", kind: mappings.date ? "line" : "pareto", title: mappings.date ? `${measure} over ${mappings.date}` : `${measure} Pareto by ${dim}`, x: 6, y: 3, w: 6, h: 4 }),
  ];

  const page2Widgets: Widget[] = [
    w({ widgetType: "pivot", kind: "table", title: `${dim} Summary Matrix`, x: 0, y: 0, w: 7, h: 4, pivotColumn: mappings.date || dim }),
    w({ widgetType: "progress", kind: "kpi", title: `${measure} Avg vs ${second}`, x: 7, y: 0, w: 5, h: 4, comparisonField: second, mapping: { ...baseMapping, dimension: dim, measure, second, aggregation: "avg", kind: "kpi", sort: "descending" } }),
  ];

  const p1: BoardPage = { id: crypto.randomUUID(), name: `${spec.domain} Overview`, widgets: overviewWidgets, filters: [] };
  const p2: BoardPage = { id: crypto.randomUUID(), name: `${spec.domain} Details`, widgets: page2Widgets, filters: [] };

  return {
    id: crypto.randomUUID(),
    name: `${spec.domain} · ${spec.title}`,
    widgets: p1.widgets,
    filters: [],
    pages: [p1, p2],
    activePageId: p1.id,
    sourceDeps: [{ datasetId: data.id, version: versionOf(data) }],
    lastRefreshedAt: Date.now(),
  };
}

export interface SmartDashboardPlan {
  board: Board;
  summary: string[];
  warnings: string[];
}

export async function generateSmartDashboard(data: Dataset): Promise<SmartDashboardPlan> {
  await ensureTable(data);
  const summary: string[] = [];
  const warnings: string[] = [];

  // Deterministic schema & cardinality profiling via single bounded DuckDB query
  const conn = await (await database()).connect();
  const distinctCounts = new Map<string, number>();
  try {
    const cols = data.columns.slice(0, 20);
    if (cols.length && data.rowCount > 0) {
      const expr = cols.map((c, i) => `count(DISTINCT ${identifier(c.name)}) AS c${i}`).join(", ");
      const res = await conn.query(`SELECT ${expr} FROM ${table(data.id)}`);
      cols.forEach((c, i) => distinctCounts.set(c.name, Number(res.getChildAt(i)!.get(0) ?? 0)));
    }
  } finally {
    await conn.close();
  }

  const nums = data.columns.filter(c => numeric(c.type));
  const dates = data.columns.filter(c => temporal(c.type));
  const cats = data.columns
    .filter(c => !numeric(c.type) && !temporal(c.type))
    .sort((a, b) => Math.abs((distinctCounts.get(a.name) ?? 99) - 8) - Math.abs((distinctCounts.get(b.name) ?? 99) - 8));

  const m1 = nums[0]?.name ?? data.columns[0]?.name ?? "";
  const m2 = nums[1]?.name ?? m1;
  const c1 = cats[0]?.name ?? data.columns[0]?.name ?? "";
  const d1 = dates[0]?.name ?? c1;
  if (!nums.length) warnings.push("No numeric measures detected; KPIs default to row counts.");
  if (!cats.length) warnings.push("No categorical dimensions found; charts group by first column.");

  const aggMode = nums.length ? "sum" : "count";
  const baseRec = recommend(data);
  const makeW = (
    partial: Partial<Widget> & { title: string; x: number; y: number; w: number; h: number; kind: string; dimension?: string; measure?: string; aggregation?: string },
  ): Widget => {
    const { kind, dimension, measure, aggregation, ...rest } = partial;
    return {
      ...newWidget(data, rest.y),
      ...rest,
      mapping: {
        ...baseRec,
        dimension: dimension ?? c1,
        measure: measure ?? m1,
        second: m2,
        aggregation: aggregation ?? aggMode,
        kind,
        sort: kind === "line" ? "dimension" : "descending",
      },
    };
  };

  const widgets: Widget[] = [
    makeW({ widgetType: "kpi", kind: "kpi", title: nums.length ? `Total ${m1}` : "Record Count", x: 0, y: 0, w: 3, h: 3 }),
    makeW({ widgetType: "kpi", kind: "kpi", title: nums[1] ? `Avg ${m2}` : `Row count`, x: 3, y: 0, w: 3, h: 3, measure: m2, aggregation: nums[1] ? "avg" : "count" }),
    makeW({ widgetType: "slicer", kind: "bar", title: `Filter · ${c1}`, x: 6, y: 0, w: 3, h: 3, slicerSyncGroup: "global", slicerMode: "list" }),
    makeW({ widgetType: "insight", kind: "bar", title: "Automated Findings", x: 9, y: 0, w: 3, h: 3 }),
    makeW({ widgetType: "chart", kind: "bar", title: `${m1} by ${c1}`, x: 0, y: 3, w: 6, h: 4 }),
    makeW({ widgetType: "chart", kind: dates.length ? "line" : "donut", title: dates.length ? `${m1} Trend (${d1})` : `${c1} Composition`, x: 6, y: 3, w: 6, h: 4, dimension: dates.length ? d1 : c1 }),
    makeW({ widgetType: "table", kind: "table", title: `Top ${c1} Breakdown`, x: 0, y: 7, w: 12, h: 4 }),
  ];

  summary.push(`Selected primary measure "${m1}" (${aggMode.toUpperCase()})`);
  summary.push(`Selected slicer & grouping dimension "${c1}" (${distinctCounts.get(c1) ?? "?"} distinct values)`);
  if (dates.length) summary.push(`Added chronological trend on "${d1}"`);
  summary.push(`Generated ${widgets.length} balanced grid widgets across KPI, Slicer, Insight, Charts & Table`);

  const p1: BoardPage = { id: crypto.randomUUID(), name: "Overview", widgets, filters: [] };
  const board: Board = {
    id: crypto.randomUUID(),
    name: `Smart · ${data.name.replace(/\.[^.]+$/, "")}`,
    widgets: p1.widgets,
    filters: [],
    pages: [p1],
    activePageId: p1.id,
    sourceDeps: [{ datasetId: data.id, version: versionOf(data) }],
    lastRefreshedAt: Date.now(),
  };
  return { board, summary, warnings };
}

export interface DiagnosticFinding {
  severity: "error" | "warn";
  scope: string;
  message: string;
}

function overlaps(a: Position, b: Position): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function inspectDashboard(
  board: Board,
  data: Dataset,
  datasets: Dataset[],
  project: Project | undefined,
  savedQueries: SavedQuery[],
): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = [];
  const colNames = new Set(data.columns.map(c => c.name));
  const pages = getBoardPages(board);

  // Source staleness
  for (const dep of board.sourceDeps ?? []) {
    const match = datasets.find(d => d.id === dep.datasetId);
    if (!match) {
      findings.push({ severity: "error", scope: "Source", message: `Referenced dataset (${dep.datasetId.slice(0, 8)}) no longer exists in project.` });
    } else if (versionOf(match) !== dep.version) {
      findings.push({ severity: "warn", scope: "Freshness", message: `Dataset "${match.name}" changed version since last dashboard refresh.` });
    }
  }

  // Board-level filters
  for (const f of board.filters) {
    if (!colNames.has(f.field)) {
      findings.push({ severity: "error", scope: "Global filter", message: `Filter column "${f.field}" is missing from ${data.name}.` });
    }
  }

  // Model integrity check if any widget uses model measures
  if (project?.model && pages.some(p => p.widgets.some(w => w.modelMeasureId))) {
    for (const err of validateModel(project.model, datasets)) {
      findings.push({ severity: "error", scope: "Data Model", message: err });
    }
  }

  for (const page of pages) {
    // Check overlaps
    const visibleWidgets = page.widgets.filter(w => !w.hidden);
    for (let i = 0; i < visibleWidgets.length; i++) {
      for (let j = i + 1; j < visibleWidgets.length; j++) {
        if (overlaps(visibleWidgets[i], visibleWidgets[j])) {
          findings.push({
            severity: "warn",
            scope: page.name,
            message: `Widgets "${visibleWidgets[i].title || visibleWidgets[i].id.slice(0, 6)}" and "${visibleWidgets[j].title || visibleWidgets[j].id.slice(0, 6)}" overlap on grid.`,
          });
        }
      }
    }

    for (const w of page.widgets) {
      const label = w.title || `${w.widgetType ?? w.mapping.kind} widget`;
      const wType = w.widgetType ?? "chart";
      if (["text", "image", "shape", "nav", "scenario"].includes(wType)) {
        if (wType === "nav" && w.targetPageId && !pages.some(p => p.id === w.targetPageId)) {
          findings.push({ severity: "error", scope: `${page.name} · ${label}`, message: "Navigation button points to a deleted page." });
        }
        continue;
      }

      if (w.visualization?.linkedId) {
        const exists = project?.visualizations?.items.some(v => v.id === w.visualization!.linkedId);
        if (!exists) {
          findings.push({ severity: "error", scope: `${page.name} · ${label}`, message: "Linked Module 9 visualization was deleted from project library." });
        }
      } else if (w.queryId) {
        if (!savedQueries.some(q => q.id === w.queryId)) {
          findings.push({ severity: "error", scope: `${page.name} · ${label}`, message: "Referenced saved SQL query is missing." });
        }
      } else if (!w.modelMeasureId && !w.analysisId && !w.visualization) {
        if (!colNames.has(w.mapping.dimension)) {
          findings.push({ severity: "error", scope: `${page.name} · ${label}`, message: `Mapped dimension "${w.mapping.dimension}" missing from dataset.` });
        }
        if (!colNames.has(w.mapping.measure) && !w.customExpr?.trim()) {
          findings.push({ severity: "error", scope: `${page.name} · ${label}`, message: `Mapped measure "${w.mapping.measure}" missing from dataset.` });
        }
        if (w.customExpr?.trim()) {
          try {
            compileMeasureExpr(data, w.customExpr);
          } catch (e) {
            findings.push({ severity: "error", scope: `${page.name} · ${label}`, message: `Invalid custom expression: ${e instanceof Error ? e.message : String(e)}` });
          }
        }
      }
    }
  }

  return findings;
}

export function tidyLayout(widgets: Widget[]): Widget[] {
  const sorted = [...widgets].sort((a, b) => (a.y - b.y) || (a.x - b.x));
  let curX = 0;
  let curY = 0;
  let rowMaxH = 0;
  return sorted.map(w => {
    const width = Math.min(12, Math.max(2, w.w));
    if (curX + width > 12) {
      curX = 0;
      curY += rowMaxH;
      rowMaxH = 0;
    }
    const placed = { ...w, x: curX, y: curY, w: width };
    curX += width;
    rowMaxH = Math.max(rowMaxH, w.h);
    return placed;
  });
}
