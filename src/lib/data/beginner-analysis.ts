import { aggregate, finite, numeric, query, type Mapping, type Result } from "./analytics";
import { understandDataset, words } from "./beginner-semantics";
import { newWidget } from "./boards";
import type { Board } from "./board-types";
import type { Dataset } from "./catalog";
import { identifier, table } from "./engine";
import { buildRecommendations, computeDeepProfile } from "./profiling";
import { freshReport, withActiveReportPage, type Report, type Section } from "./reports";

interface Metric {
  title: string;
  value: string;
  note: string;
  mapping?: Mapping;
}

interface Plot {
  title: string;
  note: string;
  result: Result;
  mapping: Mapping;
  finding?: string;
}

export const rowPage = { search: "", filters: [], sorting: [], offset: 0, limit: 12 };

export async function checkQuality(data: Dataset) {
  const profile = await computeDeepProfile(data);
  const identifiers = new Set(understandDataset(data).fields.filter(field => field.role === "Identifier").map(field => field.name));
  const issues = buildRecommendations(profile, data).filter(issue => issue.kind !== "outliers" || !identifiers.has(issue.column));
  return { profile, issues };
}

export async function analyzeBeginner(data: Dataset, domain?: string) {
  const semantic = understandDataset(data);
  const interpretation = domain ?? semantic.domain;
  const preferCosts = ["Accounting", "Finance", "Personal Finance", "Manufacturing", "Restaurant"].includes(interpretation);
  const fields = semantic.fields;
  const first = fields[0].name;
  const mapping = (kind: string, dimension = first, measure = first, aggregation = "count", sort = "descending"): Mapping => (
    { kind, dimension, measure, aggregation, second: first, sort }
  );
  const metrics: Metric[] = [
    { title: "Records", value: String(data.rowCount), note: "Rows in the selected data version", mapping: mapping("kpi") },
    { title: "Fields", value: String(data.columns.length), note: "Columns in this dataset" },
  ];
  const plots: Plot[] = [];
  const notes: string[] = [];
  const priority = preferCosts ? ["Cost", "Profit", "Revenue", "Quantity"] : ["Revenue", "Profit", "Quantity", "Cost"];
  const additive = [...semantic.additiveFields].sort((a, b) => priority.indexOf(a.role) - priority.indexOf(b.role));
  let primary: typeof additive[number] | undefined;

  for (const field of additive) {
    if (metrics.length >= 4) break;
    const amount = semantic.currencySensitive(field.role);
    if (amount && semantic.currencyFields.length) {
      notes.push(field.name + " was not totaled because the dataset includes a currency field. Check the currency and use a filtered analysis for each currency.");
      continue;
    }
    const column = identifier(field.name);
    const coverage = await query(data, `SELECT count(${finite(column)}) AS valid FROM ${table(data.id)}`);
    const valid = Number(coverage.rows[0]?.[0] ?? 0);
    if (!valid) continue;
    const definition = mapping("kpi", first, field.name, "sum");
    const sum = await aggregate(data, definition, []);
    const value = sum.rows[0]?.[0];
    if (value == null || !Number.isFinite(Number(value))) continue;
    primary ??= field;
    metrics.push({
      title: "Total " + field.name, value,
      note: valid.toLocaleString() + " numeric values" + (field.currency ? " · " + field.currency : amount ? " · Currency unspecified" : ""),
      mapping: definition,
    });
  }

  async function plot(title: string, note: string, definition: Mapping) {
    const result = await aggregate(data, definition, []);
    const valid = result.rows.filter(row => row[1] != null && Number.isFinite(Number(row[1])));
    if (!valid.length) return;
    const top = valid[0];
    const bottom = valid.at(-1)!;
    const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
    let finding: string | undefined;
    if (definition.kind === "bar" && top[0] && bottom[0] && valid.length > 1 && Number(top[1]) > Number(bottom[1])) {
      finding = top[0] + " is highest at " + fmt.format(Number(top[1])) + ". " + bottom[0] + " is lowest at " + fmt.format(Number(bottom[1])) + ".";
    }
    if (definition.kind === "line" && valid.length > 1) {
      finding = "First observed date: " + fmt.format(Number(top[1])) + ". Last observed date: " + fmt.format(Number(bottom[1])) + ".";
    }
    plots.push({ title, note, result, mapping: definition, finding });
  }

  const dates = fields.filter(field => field.role === "Date and time");
  const date = dates.length === 1 ? dates[0] : undefined;
  if (dates.length > 1) notes.push("Several date fields were found. Choose the right date in Advanced Analytics before building a trend.");
  if (date) {
    const coverage = await query(data, `SELECT min(${identifier(date.name)}),max(${identifier(date.name)}),count(DISTINCT ${identifier(date.name)}),count(*) FILTER (WHERE ${identifier(date.name)} IS NULL) FROM ${table(data.id)}`);
    const [start, end, dateCount, missingDates] = coverage.rows[0] ?? [];
    if (start && end && Number(dateCount) >= 2 && Number(dateCount) <= 100 && Number(missingDates) === 0) {
      await plot((primary ? primary.name : "Records") + " over time", start + " to " + end,
        mapping("line", date.name, primary?.name, primary ? "sum" : "count", "dimension"));
    } else if (Number(dateCount) > 100 || Number(missingDates) > 0) {
      notes.push("Open Advanced Analytics to group longer date ranges or review records with missing dates.");
    }
  }

  const categories = fields.filter(field => ["Category", "Location", "Status", "Product", "Customer"].includes(field.role) && !numeric(field.type))
    .sort((a, b) => Number(b.role !== "Category") - Number(a.role !== "Category"));
  for (const category of categories) {
    // Highly identifying fields and near-unique values should not become automatic chart labels.
    if (/\b(name|notes|comment|description|contact)\b/.test(words(category.name))) continue;
    const column = identifier(category.name);
    const counts = await query(data, `SELECT count(DISTINCT ${column}) FROM ${table(data.id)}`);
    const distinct = Number(counts.rows[0]?.[0] ?? 0);
    if (distinct < 2 || distinct > 24 || (distinct > 6 && distinct >= data.rowCount * 0.85)) continue;
    const label = (primary ? primary.name : "Records") + " by " + category.name;
    await plot(label, "Grouped by observed values", mapping("bar", category.name, primary?.name, primary ? "sum" : "count"));
    if (plots.length >= 2) break;
  }

  const measure = fields.find(field => numeric(field.type) && ["Number", "Percentage", "Duration", "Rating", "Price", "Quantity"].includes(field.role));
  if (measure) {
    if (metrics.length < 4 && measure.role !== "Price") {
      const definition = mapping("kpi", first, measure.name, "avg");
      const result = await aggregate(data, definition, []);
      const value = result.rows[0]?.[0];
      if (value != null && Number.isFinite(Number(value))) metrics.push({ title: "Mean " + measure.name, value, note: "Arithmetic mean of numeric values", mapping: definition });
    }
    if (plots.length < 2) await plot("Distribution of " + measure.name, "Frequency of numeric values", mapping("histogram", first, measure.name));
  }
  return { metrics, plots, notes: [...new Set(notes)], semantic, interpretation };
}

export type BeginnerAnalysis = Awaited<ReturnType<typeof analyzeBeginner>>;

export function buildBeginnerBoard(data: Dataset, analysis: BeginnerAnalysis): Board {
  const specs = [
    ...analysis.metrics.flatMap(metric => metric.mapping ? [{ title: metric.title, mapping: metric.mapping }] : []),
    ...analysis.plots.map(plot => ({ title: plot.title, mapping: plot.mapping })),
  ];
  const widgets = specs.map((spec, index) => ({
    ...newWidget(data, index < 3 ? 0 : 4),
    ...spec, x: (index % 2) * 6, y: Math.floor(index / 2) * 4,
    title: spec.title.slice(0, 240),
    h: spec.mapping.kind === "kpi" ? 3 : 4,
  }));
  return { id: crypto.randomUUID(), name: (`${data.name} dashboard`).slice(0, 120), filters: [], widgets };
}

export function buildBeginnerReport(data: Dataset, analysis: BeginnerAnalysis): Report {
  const section = (part: Pick<Section, "kind" | "title" | "text" | "result">): Section => ({ ...part, id: crypto.randomUUID(), title: part.title.slice(0, 240) });
  const report = {
    ...freshReport(data),
    title: (`${data.name} report`).slice(0, 240),
    reportingPeriod: undefined,
    description: "Summary of the selected local dataset version.",
    assumptions: analysis.notes.join("\n").slice(0, 3000),
  };
  const sections: Section[] = [
    section({ kind: "table", title: "Key figures", text: "Computed from the selected version.", result: {
      columns: ["Metric", "Value", "Basis"],
      rows: analysis.metrics.map(metric => [metric.title, metric.value, metric.note]),
    } }),
    ...analysis.plots.map(plot => section({ kind: plot.mapping.kind, title: plot.title, text: [plot.note, plot.finding].filter(Boolean).join("\n"), result: plot.result })),
  ];
  return withActiveReportPage(report, current => ({ ...current, sections }));
}
