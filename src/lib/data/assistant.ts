import type { Dataset, Project } from "./catalog";
import { numeric, temporal, recommend, compileMeasureExpr, type Mapping, type Result } from "./analytics";
import { identifier } from "./engine";
import { execute } from "./sql-run";
import { profile, review, type Step } from "./cleaning";
import { readForecastSeries } from "./module7-forecast";
import { defaultForecastOptions, forecast, nextForecastPeriod, regularForecastSeries } from "./module7-forecast-math";
import { defaultTechnique, runTechnique } from "./module7-techniques";
import { queryModel } from "./modeling";
import { generateSmartDashboard } from "./dashboard-engine";
import {
  DEFAULT_ASSISTANT_PREFERENCES,
  detectPromptInjectionInSchema,
  sanitizeUntrustedText,
  StructuredAiPayloadSchema,
  type AssistantLanguage,
  type AssistantPreferences,
} from "./assistant-schema";
import type { Board, CustomMeasure } from "./board-types";
import type { ChartKind } from "./visualization-config";

export interface AssistantEvidence {
  datasetId: string;
  datasetName: string;
  datasetVersion: string;
  rowCount: number;
  calculation: string;
  filters?: string[];
}

export interface AssistantStepTrace {
  label: string;
  status: "done" | "skipped" | "error";
  detail?: string;
}

export interface Message {
  id: string;
  question: string;
  mode: string;
  answer: string;
  sql?: string;
  result?: Result;
  mapping?: Mapping;
  chartKind?: ChartKind;
  cleaning?: boolean;
  createdAt?: number;
  language?: AssistantLanguage;
  datasetVersion?: string;
  evidence?: AssistantEvidence;
  steps?: AssistantStepTrace[];
  facts?: string[];
  interpretation?: string;
  uncertainty?: string;
  sqlExplanation?: string;
  methodExplanation?: string;
  chartExplanation?: string;
  cleaningProposal?: { step: Step; affectedCount: number; expectedCount?: number; summary: string };
  formulaProposal?: CustomMeasure & { description: string };
  dashboardProposal?: { board: Board; summary: string[]; warnings: string[] };
}

export interface AnswerOptions {
  history?: Message[];
  project?: Project;
  preferences?: AssistantPreferences;
  modelPayloadRaw?: string;
  onProgress?: (status: string, step?: AssistantStepTrace) => void;
}

const MUTATION_OR_UNSAFE_INTENT =
  /\b(?:delete|drop|truncate|alter|insert|update|attach|detach|copy\s+|pragma|install|load|export\s+database|write|overwrite|wipe)\b|हटाओ|मिटाओ|डिलीट|बदल दो/i;

function datasetVersionLabel(data: Dataset): string {
  return data.step ? `${data.step.label} (${data.rowCount} rows)` : `Original (${data.rowCount} rows)`;
}

function localized(lang: AssistantLanguage, en: string, hi: string): string {
  if (lang === "hi") return hi;
  if (lang === "bilingual") return `${en} / ${hi}`;
  return en;
}

function formatMetricSummary(result: Result): string {
  return result.rows.length === 1
    ? result.columns.map((c, i) => `${c} = ${result.rows[0][i] ?? "NULL"}`).join(" · ")
    : `${result.rows.length} result rows.`;
}

function buildCompactFacts(result?: Result, limit = 4): string[] {
  if (!result || !result.rows.length) return ["No matching records returned for the executed query."];
  return result.rows.slice(0, limit).map(row =>
    result.columns.map((col, idx) => `${col}: ${row[idx] ?? "NULL"}`).join(", "),
  );
}

function normalizeHindiTerms(question: string): string {
  return question
    .replace(/औसत|ausat/gi, "average")
    .replace(/कुल|योग|kul|yog/gi, "total sum")
    .replace(/अधिकतम|सबसे\s*ज्यादा|zyada|max/gi, "maximum highest")
    .replace(/न्यूनतम|सबसे\s*कम|kam\b|min/gi, "minimum lowest")
    .replace(/शीर्ष|top/gi, "top")
    .replace(/नीचे|bottom/gi, "bottom")
    .replace(/अद्वितीय|अलग|distinct|kitne/gi, "unique")
    .replace(/रुझान|ट्रेंड|samay/gi, "trend over time")
    .replace(/सहसंबंध|तुलनात्मक\s*संबंध/gi, "correlate")
    .replace(/सारांश|ओवरव्यू/gi, "summary")
    .replace(/सफाई|स्वच्छ|गलती|अनियमितता|गुम|null|safai/gi, "cleaning quality missing anomalies")
    .replace(/चार्ट|ग्राफ|चित्र/gi, "chart")
    .replace(/पूर्वानुमान|अनुमान|bhavishya/gi, "forecast")
    .replace(/डैशबोर्ड/gi, "create dashboard")
    .replace(/पंक्तियाँ|rows|kitni\s*rows/gi, "how many rows")
    .replace(/अनुसार|द्वारा|ke\s*anusar/gi, "by")
    .replace(/दिखाओ|बताओ/gi, "");
}

function detectExplicitChartKind(q: string): ChartKind | undefined {
  if (/\b(?:donut|doughnut)\b/i.test(q)) return "donut";
  if (/\bpie\b/i.test(q)) return "pie";
  if (/\barea\b/i.test(q)) return "area";
  if (/\bline\b/i.test(q)) return "line";
  if (/\btreemap\b/i.test(q)) return "treemap";
  if (/\bpareto\b/i.test(q)) return "pareto";
  if (/\bfunnel\b/i.test(q)) return "funnel";
  if (/\bscatter\b/i.test(q)) return "scatter";
  if (/\btable\b/i.test(q)) return "table";
  if (/\bcolumn\b/i.test(q)) return "column";
  if (/\bbar\b/i.test(q)) return "bar";
  return undefined;
}

export function summarizeConversation(messages: Message[], maxChars = 1200): string {
  if (!messages.length) return "";
  return messages
    .slice(-10)
    .map((m, idx) => `#${idx + 1} "${sanitizeUntrustedText(m.question, 80)}" -> ${sanitizeUntrustedText(m.answer, 90)}`)
    .join(" | ")
    .slice(0, maxChars);
}

export async function answer(
  data: Dataset,
  question: string,
  signal: AbortSignal,
  modelSql?: string,
  opts: AnswerOptions = {},
): Promise<Message> {
  const prefs = { ...DEFAULT_ASSISTANT_PREFERENCES, ...(opts.preferences ?? {}) };
  const lang = prefs.language;
  const history = opts.history ?? [];
  const lastTurn = history[history.length - 1];
  const progress = opts.onProgress;
  const steps: AssistantStepTrace[] = [];
  const version = datasetVersionLabel(data);

  const normalizedQ = normalizeHindiTerms(question);
  const q = normalizedQ.toLowerCase();
  const isFollowUp = /\b(?:instead|what about|now|same|break\s*(?:that|it)?\s*down|also|next|as\s+(?:a|an)?\s*(?:line|bar|column|pie|donut|treemap|table|area)|explain\s+(?:that|this|the|sql|chart|method))\b/i.test(q);

  const message: Message = {
    id: crypto.randomUUID(),
    question,
    mode: modelSql === undefined && !opts.modelPayloadRaw ? "Rule-based" : "Local AI",
    answer: "",
    createdAt: Date.now(),
    language: lang,
    datasetVersion: version,
  };

  const injectionColumns = detectPromptInjectionInSchema(data.columns);
  steps.push({
    label: "Schema & prompt-injection guard",
    status: "done",
    detail: injectionColumns.length
      ? `Quoted ${injectionColumns.length} column name(s) containing directive-like text as untrusted identifiers.`
      : `${data.columns.length} verified columns inspected locally.`,
  });
  progress?.("Validating schema and query safety…", steps[steps.length - 1]);

  if (modelSql === undefined && !opts.modelPayloadRaw && MUTATION_OR_UNSAFE_INTENT.test(question)) {
    throw new Error(
      localized(
        lang,
        "Only read-only analytical questions are permitted. Source datasets cannot be modified or deleted via Smart Assistant.",
        "केवल रीड-ओनली (read-only) विश्लेषण प्रश्नों की अनुमति है। मूल डेटासेट को बदला या हटाया नहीं जा सकता।",
      ),
    );
  }

  // Optional structured WebLLM tool payload validation
  if (opts.modelPayloadRaw) {
    try {
      const parsedJson = JSON.parse(opts.modelPayloadRaw);
      const valid = StructuredAiPayloadSchema.safeParse(parsedJson);
      if (valid.success) {
        const { action, interpretation, uncertainty } = valid.data;
        if (interpretation) message.interpretation = sanitizeUntrustedText(interpretation, 600);
        if (uncertainty) message.uncertainty = sanitizeUntrustedText(uncertainty, 320);
        if (action.tool === "sql_query") {
          modelSql = action.sql;
        }
      }
    } catch {
      // Deterministic rule engine automatically takes over if model JSON output is malformed.
    }
  }

  const mentioned = data.columns
    .filter(c => q.includes(c.name.toLowerCase()))
    .sort((a, b) => q.indexOf(a.name.toLowerCase()) - q.indexOf(b.name.toLowerCase()));
  const nums = data.columns.filter(c => numeric(c.type));
  const measures = mentioned.filter(c => numeric(c.type));
  const fallbackMeasureName = isFollowUp && lastTurn?.mapping?.measure ? lastTurn.mapping.measure : undefined;
  const first = measures[0] ?? (fallbackMeasureName ? nums.find(c => c.name === fallbackMeasureName) : undefined) ?? nums[0];
  const col = first && identifier(first.name);
  const mapping = recommend(data);
  const explicitChart = detectExplicitChartKind(q);

  // 1. Follow-up explanation of prior turn's SQL / method / chart
  if (modelSql === undefined && /explain\s+(?:that|this|the|previous|sql|chart|method|query)/i.test(q) && lastTurn) {
    steps.push({ label: "Explain prior analytical turn", status: "done" });
    const parts: string[] = [];
    if (lastTurn.sql) parts.push(`SQL logic: ${lastTurn.sql}`);
    if (lastTurn.methodExplanation) parts.push(`Method: ${lastTurn.methodExplanation}`);
    if (lastTurn.chartExplanation) parts.push(`Chart choice: ${lastTurn.chartExplanation}`);
    if (!parts.length) parts.push(`Last answer computed: ${lastTurn.answer}`);
    message.answer = parts.join(" — ");
    message.sql = lastTurn.sql;
    message.facts = lastTurn.facts;
    message.sqlExplanation = lastTurn.sql ? `Executes read-only DuckDB SELECT over local dataset "${data.name}".` : undefined;
    message.methodExplanation = lastTurn.methodExplanation ?? "Computed locally using DuckDB-Wasm deterministic SQL.";
    message.steps = steps;
    message.evidence = {
      datasetId: data.id,
      datasetName: data.name,
      datasetVersion: version,
      rowCount: data.rowCount,
      calculation: "Previous turn inspection",
    };
    return message;
  }

  // 2. Module 10 Smart Dashboard generation intent
  if (modelSql === undefined && /\b(?:create|generate|build|make)\b.*\bdashboard\b/i.test(q)) {
    progress?.("Analyzing schema for Smart Dashboard generation…");
    const smart = await generateSmartDashboard(data);
    signal.throwIfAborted();
    steps.push({ label: "Generate Module 10 Smart Dashboard", status: "done", detail: `${smart.board.widgets.length} widgets` });
    message.dashboardProposal = smart;
    message.answer = localized(
      lang,
      `Prepared Smart Dashboard "${smart.board.name}" with ${smart.board.widgets.length} widgets. Confirm below to save it to Dashboard Builder.`,
      `"${smart.board.name}" के लिए ${smart.board.widgets.length} विजेट वाला स्मार्ट डैशबोर्ड तैयार है। सहेजने के लिए पुष्टि करें।`,
    );
    message.facts = smart.summary;
    message.interpretation = "Dashboard metrics, slicers, and charts were inferred deterministically from local column profiles and sample cardinality.";
    message.uncertainty = smart.warnings.join(" ") || "Review generated widgets and apply page filters in Dashboard Builder before sharing.";
    message.steps = steps;
    message.evidence = {
      datasetId: data.id,
      datasetName: data.name,
      datasetVersion: version,
      rowCount: data.rowCount,
      calculation: "Module 10 deterministic Smart Dashboard generator",
    };
    return message;
  }

  // 3. Calculated measure / formula proposal intent
  if (modelSql === undefined && /\b(?:formula|calculated measure|create measure|suggest measure|kpi formula)\b/i.test(q)) {
    const namedMatch = question.match(/(?:named?|as)\s+"?([a-zA-Z0-9_ ]{2,40})"?/i);
    const exprMatch = question.match(/(?:formula|expression|=)\s*([A-Z]+\([^)]+\)(?:\s*[+\-*/]\s*(?:NULLIF\([^)]+\)|[A-Z]+\([^)]+\)|[0-9.]+))*)/i);
    const numA = measures[0] ?? nums[0];
    const numB = measures[1] ?? nums[1];
    if (!numA) throw new Error("Calculated measures require at least one numeric column.");
    const candidateExpr = exprMatch?.[1]
      ?? (numB ? `SUM(${identifier(numA.name)}) / NULLIF(SUM(${identifier(numB.name)}), 0)` : `AVG(${identifier(numA.name)})`);
    compileMeasureExpr(data, candidateExpr);
    const measureName = namedMatch?.[1]?.trim() || (numB ? `${numA.name} per ${numB.name}` : `Avg ${numA.name}`);
    steps.push({ label: "Validate calculated measure expression", status: "done", detail: candidateExpr });
    message.formulaProposal = {
      id: crypto.randomUUID(),
      name: measureName,
      expression: candidateExpr,
      description: `Validated against ${data.columns.length} local dataset columns via compileMeasureExpr().`,
    };
    message.answer = `Validated measure "${measureName}" = ${candidateExpr}`;
    message.facts = [`Expression: ${candidateExpr}`, `Validated columns in "${data.name}"`];
    message.methodExplanation = "Expressions are compiled strictly through Cleanlytics' allowlisted aggregate parser (SUM, AVG, MIN, MAX, COUNT, MEDIAN).";
    message.steps = steps;
    message.evidence = {
      datasetId: data.id,
      datasetName: data.name,
      datasetVersion: version,
      rowCount: data.rowCount,
      calculation: `Calculated measure validation (${candidateExpr})`,
    };
    return message;
  }

  // 4. Data quality & cleaning recommendation with non-destructive affected row preview
  if (modelSql === undefined && /clean|quality|missing|anomal|outlier|duplicate/.test(q)) {
    progress?.("Profiling data quality locally…");
    const r = await profile(data);
    signal.throwIfAborted();
    const issueCols = r.columns.filter(c => c.absent > 0 || c.whitespace > 0 || c.outliers > 0);
    let cleaningProposal: Message["cleaningProposal"];
    if (r.duplicates > 0) {
      const step: Step = { op: "Remove duplicates", column: r.columns[0]?.name ?? "", value: "", replacement: "" };
      const preview = await review(data, step);
      cleaningProposal = {
        step,
        affectedCount: preview.affected,
        expectedCount: preview.expected,
        summary: `Remove exact duplicate rows (${preview.affected} row(s) affected). Originals stay preserved.`,
      };
    } else if (issueCols.find(c => c.whitespace > 0)) {
      const wsCol = issueCols.find(c => c.whitespace > 0)!;
      const step: Step = { op: "Trim whitespace", column: wsCol.name, value: "", replacement: "" };
      const preview = await review(data, step);
      cleaningProposal = {
        step,
        affectedCount: preview.affected,
        expectedCount: preview.expected,
        summary: `Trim leading/trailing whitespace in "${wsCol.name}" (${preview.affected} row(s) affected).`,
      };
    } else if (issueCols.find(c => c.absent > 0 && numeric(data.columns.find(dc => dc.name === c.name)?.type ?? ""))) {
      const missCol = issueCols.find(c => c.absent > 0 && numeric(data.columns.find(dc => dc.name === c.name)?.type ?? ""))!;
      const step: Step = { op: "Fill missing values", column: missCol.name, value: "0", replacement: "" };
      const preview = await review(data, step);
      cleaningProposal = {
        step,
        affectedCount: preview.affected,
        expectedCount: preview.expected,
        summary: `Fill missing numeric values in "${missCol.name}" with 0 (${preview.affected} row(s) affected).`,
      };
    }
    steps.push({ label: "Profile duplicates, nulls, whitespace & 1.5×IQR outliers", status: "done" });
    message.answer = `Found ${r.duplicates} duplicate rows. Potential outliers use the 1.5 × IQR rule. Review flagged columns before changing values.`;
    message.result = {
      columns: ["Column", "Missing", "Whitespace", "Potential outliers"],
      rows: r.columns.map(c => [c.name, String(c.absent), String(c.whitespace), String(c.outliers)]),
    };
    message.cleaning = true;
    message.cleaningProposal = cleaningProposal;
    message.facts = [
      `Duplicate rows: ${r.duplicates}`,
      ...issueCols.slice(0, 3).map(c => `${c.name}: ${c.absent} missing, ${c.whitespace} whitespace, ${c.outliers} IQR outliers`),
    ];
    message.methodExplanation = "Profile metrics scan every row in DuckDB-Wasm; outliers are detected using Tukey's 1.5 × IQR fences.";
    message.uncertainty = "IQR flags statistical extremes, not guaranteed data errors. Confirm before creating a cleaned snapshot.";
    message.steps = steps;
    message.evidence = {
      datasetId: data.id,
      datasetName: data.name,
      datasetVersion: version,
      rowCount: data.rowCount,
      calculation: "Full dataset profiling + non-destructive cleaning preview",
    };
    return message;
  }

  // 5. Module 7 Forecasting intent
  if (modelSql === undefined && /\b(?:forecast|predict|projection)\b/i.test(q)) {
    const dateCol = mentioned.find(c => temporal(c.type)) ?? data.columns.find(c => temporal(c.type));
    if (!dateCol || !first) {
      throw new Error("Forecasting requires both a date/timestamp column and a numeric measure.");
    }
    const horizonMatch = q.match(/\b(\d+)\s*(?:period|periods|month|months|day|days|week|weeks|step|steps)\b/i);
    const horizon = Math.min(12, Math.max(1, Number(horizonMatch?.[1] ?? 4)));
    progress?.("Running Module 7 chronological forecast…");
    const seriesRead = await readForecastSeries(data, [], dateCol.name, first.name, "Sum", "month", signal);
    signal.throwIfAborted();
    if (seriesRead.points.length < 5) {
      throw new Error(`Forecasting requires at least 5 chronological "${dateCol.name}" periods (found ${seriesRead.points.length}).`);
    }
    const { series } = regularForecastSeries(seriesRead.points, "month", true);
    const values = series.map(s => s.value);
    const fit = forecast(values, { ...defaultForecastOptions, horizon });
    let cursor = series[series.length - 1].period;
    const rows: Result["rows"] = [];
    for (let i = 0; i < fit.future.length; i++) {
      cursor = nextForecastPeriod(cursor, "month");
      rows.push([cursor, fit.future[i].toFixed(2)]);
    }
    steps.push({ label: `Forecast ${horizon} periods using Module 7 Linear trend`, status: "done" });
    message.result = { columns: ["Period", `Forecast (${first.name})`], rows };
    message.mapping = { ...mapping, kind: "line", dimension: "Period", measure: `Forecast (${first.name})`, aggregation: "sum", sort: "dimension" };
    message.chartKind = "line";
    message.answer = `Forecasted ${horizon} future monthly periods for ${first.name} (${rows[0][0]} = ${rows[0][1]}).`;
    message.facts = rows.map(r => `${r[0]}: ${r[1]}`);
    message.interpretation = "Projected continuation of historical monthly levels based on linear trend fit.";
    message.uncertainty = "Statistical projection assuming historical linear trend continues; external shocks are not modeled.";
    message.methodExplanation = "Module 7 chronological aggregation in DuckDB-Wasm followed by holdout-evaluated linear regression forecast.";
    message.chartExplanation = "Line chart recommended for ordered temporal forecast trajectories.";
    message.steps = steps;
    message.evidence = {
      datasetId: data.id,
      datasetName: data.name,
      datasetVersion: version,
      rowCount: data.rowCount,
      calculation: `Module 7 forecast on ${first.name} by ${dateCol.name}`,
    };
    return message;
  }

  // 6. Module 7 Techniques (Pareto / K-means clustering)
  if (modelSql === undefined && /\b(?:pareto|cluster|k-means|kmeans|segment)\b/i.test(q)) {
    const dim = mentioned.find(c => !numeric(c.type)) ?? data.columns.find(c => c.type === "VARCHAR");
    if (!first) throw new Error("Advanced segmentation requires at least one numeric column.");
    const isPareto = /\bpareto\b/i.test(q);
    progress?.(`Running Module 7 ${isPareto ? "Pareto" : "K-means clustering"}…`);
    const cfg = defaultTechnique(isPareto ? "Pareto" : "K-means");
    cfg.group = dim?.name ?? data.columns[0].name;
    cfg.value = first.name;
    cfg.features = nums.slice(0, 3).map(n => n.name);
    const res = await runTechnique(data, [], cfg, signal);
    signal.throwIfAborted();
    steps.push({ label: `Execute Module 7 ${cfg.technique}`, status: "done" });
    message.result = res.result;
    message.mapping = { ...mapping, kind: isPareto ? "pareto" : "bar", dimension: res.result.columns[0], measure: res.result.columns[1] ?? first.name, aggregation: "sum", sort: "descending" };
    message.chartKind = isPareto ? "pareto" : "bar";
    message.answer = `${cfg.technique} completed across ${res.result.rows.length} groups/clusters.`;
    message.facts = buildCompactFacts(res.result);
    message.methodExplanation = res.note;
    message.uncertainty = isPareto
      ? "Pareto shares use non-negative group sums across filtered records."
      : "K-means partitions rows by numeric distance; cluster boundaries shift with feature scaling and K.";
    message.steps = steps;
    message.evidence = {
      datasetId: data.id,
      datasetName: data.name,
      datasetVersion: version,
      rowCount: data.rowCount,
      calculation: `Module 7 ${cfg.technique}`,
    };
    return message;
  }

  // 7. Related Data Model tables / calculated measures question
  if (
    modelSql === undefined &&
    /\b(?:related|relationship|data model|model measure)\b/i.test(q) &&
    opts.project?.model?.measures?.length
  ) {
    const model = opts.project.model;
    const measure = model.measures.find(m => m.datasetId === data.id) ?? model.measures[0];
    const rel = model.relationships.find(r => r.active && (r.fromDatasetId === measure.datasetId || r.toDatasetId === measure.datasetId));
    if (rel && measure) {
      // Single-table safe summary if other dataset isn't loaded into opts; explain model path clearly
      const sqlModelRes = await queryModel(model, [data], measure, data, [data.columns[0]?.name ?? ""], undefined, { filters: [], signal }).catch(() => undefined);
      if (sqlModelRes) {
        steps.push({ label: `Query validated Data Model measure "${measure.name}"`, status: "done" });
        message.result = sqlModelRes;
        message.answer = `Data Model measure "${measure.name}" evaluated across ${sqlModelRes.rows.length} groups.`;
        message.facts = buildCompactFacts(sqlModelRes);
        message.methodExplanation = `Validated against ${model.relationships.length} model relationship(s) preventing double counting.`;
        message.steps = steps;
        message.evidence = {
          datasetId: data.id,
          datasetName: data.name,
          datasetVersion: version,
          rowCount: data.rowCount,
          calculation: `Data Model measure ${measure.name}`,
        };
        return message;
      }
    }
  }

  // 8. Standard Read-Only NL -> SQL Query Execution (Preserves exact single-row answers for delivery.mjs & security.mjs!)
  let sql = modelSql;
  let sqlExplanation = "";
  let methodExplanation = "Executed validated read-only DuckDB SELECT locally.";
  let chartExplanation = "";
  let isCorrelation = false;

  if (sql === undefined) {
    const prevDimName = isFollowUp && lastTurn?.mapping?.dimension && data.columns.some(c => c.name === lastTurn.mapping!.dimension)
      ? lastTurn.mapping.dimension
      : undefined;
    const dim =
      mentioned.find(c => !numeric(c.type)) ??
      data.columns.find(c => temporal(c.type) && /trend|time/.test(q)) ??
      (prevDimName ? data.columns.find(c => c.name === prevDimName) : undefined) ??
      data.columns.find(c => c.type === "VARCHAR");

    const fn = /average|mean/.test(q)
      ? "avg"
      : /median/.test(q)
        ? "median"
        : /minimum|lowest/.test(q)
          ? "min"
          : /maximum|highest/.test(q)
            ? "max"
            : /sum|total/.test(q)
              ? "sum"
              : (isFollowUp && lastTurn?.mapping?.aggregation) || "sum";
    const topMatch = q.match(/\b(?:top|bottom|highest|lowest)\s+(\d+)\b/);
    const limit = topMatch ? Math.min(100, Math.max(1, Number(topMatch[1]))) : 100;
    const desc = /\b(?:top|highest|largest|most)\b/.test(q);

    if (/correlat/.test(q)) {
      const other = measures[1] ?? nums.find(c => c !== first);
      if (!other || !first) throw new Error("Correlation needs two numeric columns.");
      isCorrelation = true;
      sql = `SELECT corr(${col}, ${identifier(other.name)}) AS correlation FROM dataset`;
      sqlExplanation = `Computes Pearson correlation coefficient between "${first.name}" and "${other.name}".`;
      methodExplanation = "Pearson correlation (r ∈ [-1, 1]). Note: correlation measures linear association and does NOT imply causation.";
    } else if (/(?:unique|distinct)/.test(q) && (mentioned[0] ?? dim ?? first)) {
      const target = mentioned[0] ?? dim ?? first!;
      sql = `SELECT count(DISTINCT ${identifier(target.name)}) AS distinct_count FROM dataset`;
      sqlExplanation = `Counts distinct non-null values in "${target.name}".`;
    } else if ((/chart|widget|trend|group|\bby\b|over time/.test(q) || Boolean(topMatch) || Boolean(explicitChart) || (isFollowUp && Boolean(lastTurn?.mapping))) && dim) {
      const d = identifier(dim.name);
      const agg = col ? `${fn}(${col})` : "count(*)";
      const orderBy = topMatch ? `metric ${desc ? "DESC" : "ASC"}` : d;
      sql = `SELECT ${d}, ${agg} AS metric FROM dataset GROUP BY ${d} ORDER BY ${orderBy} LIMIT ${limit}`;
      const chosenKind = explicitChart ?? (temporal(dim.type) ? "line" : "bar");
      message.mapping = {
        ...mapping,
        kind: chosenKind,
        dimension: dim.name,
        measure: first?.name ?? dim.name,
        aggregation: col ? fn : "count",
        sort: topMatch ? (desc ? "descending" : "ascending") : "dimension",
      };
      message.chartKind = chosenKind as ChartKind;
      sqlExplanation = `Groups records by "${dim.name}" and aggregates "${first?.name ?? "*"}" via ${fn.toUpperCase()}() (bounded to ${limit} rows).`;
      chartExplanation = chosenKind === "line"
        ? `Line chart highlights ordered/temporal changes across "${dim.name}".`
        : `${chosenKind.charAt(0).toUpperCase() + chosenKind.slice(1)} chart compares "${first?.name ?? "count"}" across "${dim.name}" categories.`;
    } else if (/summary|summari|overview/.test(q)) {
      sql = "SELECT count(*) AS rows" + (col ? `, min(${col}) AS minimum, avg(${col}) AS mean, max(${col}) AS maximum` : "") + " FROM dataset";
      sqlExplanation = `Computes row count and min/mean/max summary statistics${first ? ` for "${first.name}"` : ""}.`;
    } else if (/how many rows|row count|count rows/.test(q)) {
      sql = "SELECT count(*) AS rows FROM dataset";
      sqlExplanation = "Counts total records in the active dataset version.";
    } else if (col && /total|sum|average|mean|median|minimum|maximum|highest|lowest/.test(q)) {
      sql = `SELECT ${fn}(${col}) AS metric FROM dataset`;
      sqlExplanation = `Calculates ${fn.toUpperCase()}("${first!.name}") across all valid records in the dataset.`;
    } else {
      throw new Error("Try a row count, unique count, average, top N, grouped chart, trend, forecast, correlation or cleaning question. Use SQL Editor for custom conditions.");
    }
  } else {
    sqlExplanation = "Generated by local WebGPU model under read-only SELECT grammar/validator constraints.";
  }

  progress?.("Executing validated DuckDB SQL query…");
  message.sql = sql;
  message.result = await execute(data, sql, signal);
  signal.throwIfAborted();
  steps.push({ label: "Compile & execute read-only DuckDB query", status: "done", detail: `${message.result.rows.length} row(s)` });

  message.answer = formatMetricSummary(message.result);
  message.facts = buildCompactFacts(message.result);
  message.sqlExplanation = sqlExplanation;
  message.methodExplanation = methodExplanation;
  message.chartExplanation = chartExplanation || undefined;
  if (isCorrelation) {
    message.uncertainty = "Important: Statistical correlation measures linear co-movement only and does NOT establish causation.";
  } else if (!message.uncertainty && message.result.rows.length >= 100) {
    message.uncertainty = "Displayed table/chart results are bounded to 100 rows; aggregates are computed across all rows in the active version.";
  }
  if (!message.interpretation) {
    message.interpretation = message.mapping
      ? `Grouped ${message.mapping.aggregation.toUpperCase()}(${message.mapping.measure}) by ${message.mapping.dimension} strictly from local dataset records.`
      : `Single deterministic calculation over ${data.rowCount} local rows in "${data.name}".`;
  }
  message.steps = steps;
  message.evidence = {
    datasetId: data.id,
    datasetName: data.name,
    datasetVersion: version,
    rowCount: data.rowCount,
    calculation: sql,
  };
  return message;
}
