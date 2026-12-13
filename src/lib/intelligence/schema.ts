import { z } from "zod";

export function selectVerifiedFacts(content:string, facts:string[]) {
  try {
    const {indices} = z.object({indices:z.array(z.number().int().min(0).max(Math.min(8,facts.length)-1)).min(1).max(2)}).strict().parse(JSON.parse(content));
    return [...new Set(indices)].map(i=>facts[i]).join(" ");
  } catch { return undefined; }
}

export const AllowedAiCleanOps = [
  "Trim whitespace",
  "Strip invisible characters",
  "Remove duplicates",
  "Normalize currency",
  "Normalize percentage",
  "Normalize number",
  "Standardize date",
  "Title case",
  "Fill missing values",
  "Clear formula errors",
] as const;

export const AllowedAiChartKinds = ["line", "bar", "area", "donut", "histogram"] as const;

export const AiWorkbookAdviceSchema = z.object({
  workbookContext: z.string().trim().min(1).max(320),
  ambiguousColumns: z.array(z.object({
    column: z.string().trim().min(1).max(120),
    meaning: z.string().trim().min(1).max(200),
  })).max(10).default([]),
  cleaningRecommendations: z.array(z.object({
    column: z.string().trim().min(1).max(120),
    operation: z.enum(AllowedAiCleanOps),
    reason: z.string().trim().min(1).max(220),
  })).max(8).default([]),
  suggestedKpis: z.array(z.object({
    title: z.string().trim().min(1).max(80),
    column: z.string().trim().min(1).max(120),
    aggregation: z.enum(["sum", "avg", "count", "distinct"]),
  })).max(6).default([]),
  suggestedCharts: z.array(z.object({
    title: z.string().trim().min(1).max(100),
    kind: z.enum(AllowedAiChartKinds),
    dimension: z.string().trim().min(1).max(120),
    measure: z.string().trim().max(120).optional(),
  })).max(6).default([]),
  analyticalQuestions: z.array(z.string().trim().min(3).max(180)).max(5).default([]),
  narrativeSummary: z.string().trim().max(600).default(""),
});

export type AiWorkbookAdvice = z.infer<typeof AiWorkbookAdviceSchema>;

export interface VerifiedAiAdvice extends AiWorkbookAdvice {
  source: "local-model" | "deterministic";
  modelId?: string;
}

const NUMERIC_SQL = /^(U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|FLOAT|DOUBLE|DECIMAL|REAL|NUMERIC)/i;

/**
 * Strips any JSON markdown fences and validates AI recommendations strictly against
 * known worksheet columns, real column types, and allowed engine operations.
 */
export function validateAiAdvice(
  rawText: string,
  columns: { name: string; type: string }[],
): AiWorkbookAdvice | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const jsonStart = cleaned.indexOf("{");
  const jsonEnd = cleaned.lastIndexOf("}");
  if (jsonStart === -1 || jsonEnd <= jsonStart) return null;

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1));
  } catch {
    return null;
  }

  const parsed = AiWorkbookAdviceSchema.safeParse(parsedJson);
  if (!parsed.success) return null;

  const colMap = new Map(columns.map(c => [c.name, c.type]));
  const hasCol = (name: string) => colMap.has(name);
  const isNumCol = (name: string) => NUMERIC_SQL.test(colMap.get(name) ?? "");
  const isIdName = (name: string) => /\b(id|code|zip|postal|phone|sku|no|number)\b/i.test(name);

  return {
    workbookContext: parsed.data.workbookContext,
    ambiguousColumns: parsed.data.ambiguousColumns.filter(item => hasCol(item.column)),
    cleaningRecommendations: parsed.data.cleaningRecommendations.filter(item => hasCol(item.column)),
    suggestedKpis: parsed.data.suggestedKpis.filter(kpi => {
      if (!hasCol(kpi.column)) return false;
      if ((kpi.aggregation === "sum" || kpi.aggregation === "avg") && (!isNumCol(kpi.column) || isIdName(kpi.column))) {
        return false;
      }
      return true;
    }),
    suggestedCharts: parsed.data.suggestedCharts.filter(chart => {
      if (!hasCol(chart.dimension)) return false;
      if (chart.measure && (!hasCol(chart.measure) || (!isNumCol(chart.measure) || isIdName(chart.measure)))) {
        return false;
      }
      return true;
    }),
    analyticalQuestions: parsed.data.analyticalQuestions,
    narrativeSummary: parsed.data.narrativeSummary,
  };
}
