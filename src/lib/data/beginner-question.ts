import { aggregate, numeric, type Result } from "./analytics";
import type { BeginnerAnalysis } from "./beginner-analysis";
import { words } from "./beginner-semantics";
import type { Dataset } from "./catalog";
import { timeSeries } from "./module7-core";

export interface BeginnerTurn {
  question: string;
  answer: string;
  chart?: "line" | "bar";
  result?: Result;
}
type Answer = Omit<BeginnerTurn, "question">;
const format = (value: string) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(Number(value));

export async function analyticalAnswer(data: Dataset, prompt: string, analysis: BeginnerAnalysis): Promise<Answer | undefined> {
  const fieldNames = analysis.semantic.fields.filter(field => numeric(field.type) && !["Identifier", "Sensitive field"].includes(field.role)
    && (" " + prompt + " ").includes(" " + words(field.name) + " "));
  const totals = analysis.metrics.filter(metric => metric.mapping?.aggregation === "sum");
  const namedTotal = totals.find(metric => fieldNames.length === 1 && metric.mapping?.measure === fieldNames[0].name);
  const sales = /\b(sales|revenue)\b/.test(prompt)
    ? totals.filter(metric => analysis.semantic.fields.some(field => field.name === metric.mapping?.measure && field.role === "Revenue")) : [];
  const costs = /\b(costs?|expenses?|spend)\b/.test(prompt)
    ? totals.filter(metric => analysis.semantic.fields.some(field => field.name === metric.mapping?.measure && field.role === "Cost")) : [];
  const selected = namedTotal ?? (sales.length === 1 ? sales[0] : costs.length === 1 ? costs[0] : undefined);
  const first = data.columns[0].name;

  if (/\b(month|monthly)\b/.test(prompt)) {
    const dates = analysis.semantic.fields.filter(field => field.role === "Date and time");
    if (dates.length !== 1) return { answer: "A monthly comparison needs one clearly identified date field. Choose the date in Advanced Analytics." };
    const namedMeasure = /\b(sales|revenue|costs?|expenses?|spend|profit|quantity|units)\b/.test(prompt) || fieldNames.length > 0;
    if (namedMeasure && !selected) return { answer: "I couldn’t identify a single additive measure for the monthly calculation. Choose a field and check currency or units in Advanced Analytics." };
    const date = dates[0].name;
    const measure = selected?.mapping
      ? { column: selected.mapping.measure, method: "sum" }
      : { column: first, method: "count" };
    const label = selected?.title ?? "Records";
    if (/\b(this month|last month|previous month)\b/.test(prompt)) {
      const now = new Date();
      const localDay = (day: Date) => [day.getFullYear(), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0")].join("-");
      const from = localDay(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      const until = localDay(now);
      const result = await timeSeries(data, date, measure, "month", [{ field: date, value: from, mode: "from" }, { field: date, value: until, mode: "until" }], 1, 2, "gap");
      const describe = (row: Result["rows"][number]) => row[1] == null ? "no observed values" : format(row[1]) + " across " + row[2] + " records";
      return {
        answer: label + ". Last month (" + result.rows[0][0]!.slice(0, 7) + "): " + describe(result.rows[0])
          + ". This month through " + until + ": " + describe(result.rows[1]) + ". The current month is month-to-date.",
      };
    }
    const result = await timeSeries(data, date, measure, "month", [], 1, 2, "gap");
    if (result.rows.length < 2 || result.rows.length > 100) return { answer: "The date range needs at least two and at most 100 months for this preview. Narrow or group the dates in Advanced Analytics." };
    return {
      answer: label + " by month using " + date + ". Months with missing values remain gaps. The first or last month may cover only part of that month.",
      chart: "line",
      result: { columns: ["Month", label], rows: result.rows.map(row => [row[0]?.slice(0, 7) ?? null, row[1]]) },
    };
  }

  if (/\b(best|top|highest|performed)\b/.test(prompt) && /\b(product|item)\b/.test(prompt)) {
    const product = analysis.semantic.fields.filter(field => field.role === "Product" && !numeric(field.type));
    const revenue = totals.filter(metric => analysis.semantic.fields.some(field => field.name === metric.mapping?.measure && field.role === "Revenue"));
    const metric = selected ?? (revenue.length === 1 ? revenue[0] : undefined);
    if (product.length !== 1 || !metric?.mapping) return { answer: "Ranking products needs one product field and a comparable measurement. Try specifying a metric such as revenue, or use Advanced Analytics." };
    const result = await aggregate(data, { ...metric.mapping, dimension: product[0].name, kind: "bar", sort: "descending" }, []);
    const rows = result.rows.filter(row => row[0] && row[1] != null);
    if (!rows.length || rows[0][1] == null) return { answer: "No products had numeric values for this metric." };
    const tied = rows.filter(row => row[1] === rows[0][1]).length;
    if (result.rows.length >= 100 && tied === rows.length) return { answer: "The chart limit was reached and the leading products tie. Review the full ranking in Advanced Analytics." };
    const leader = tied === 1 ? rows[0][0] + " leads" : tied + " products share the highest observed value";
    return { answer: leader + " at " + format(rows[0][1]) + " for " + metric.title + ".", chart: "bar", result: { ...result, rows: rows.slice(0, 12) } };
  }

  if (/\b(best|top|highest|lowest|performed|most)\b/.test(prompt) || /\bby\s+[a-z0-9 ]+/.test(prompt)) {
    const categories = analysis.semantic.fields.filter(field => field.chartable && field.subtype === "category" && !numeric(field.type));
    const matchedCat = categories.find(cat => (" " + prompt + " ").includes(" " + words(cat.name) + " "));
    if (matchedCat) {
      const wantAvg = /\b(average|mean|salary|wage|rate|pay)\b/.test(prompt) || fieldNames.some(f => f.subtype === "compensation");
      const measureField = fieldNames.length === 1
        ? fieldNames[0]
        : (analysis.semantic.fields.find(f => f.subtype === "compensation" && numeric(f.type))
          ?? analysis.semantic.fields.find(f => f.additive && numeric(f.type)));
      const aggregation = measureField ? (wantAvg || !measureField.additive ? "avg" : "sum") : "count";
      const metricTitle = measureField
        ? (aggregation === "avg" ? `Average ${measureField.name}` : `Total ${measureField.name}`)
        : "Records";
      const result = await aggregate(data, {
        kind: "bar",
        dimension: matchedCat.name,
        measure: measureField?.name ?? first,
        second: first,
        aggregation,
        sort: /\blowest\b/.test(prompt) ? "ascending" : "descending",
      }, []);
      const rows = result.rows.filter(row => row[0] && row[1] != null);
      if (rows.length && rows[0][1] != null) {
        return {
          answer: `${metricTitle} by ${matchedCat.name}: ${rows[0][0]} leads at ${format(rows[0][1])}.`,
          chart: "bar",
          result: { ...result, rows: rows.slice(0, 15) },
        };
      }
    }
  }

  const statistic = prompt.match(/\b(average|mean|minimum|maximum|median)\b/)?.[0];
  if (statistic && fieldNames.length === 1) {
    const field = fieldNames[0].name;
    const method = ({ average: "avg", mean: "avg", minimum: "min", maximum: "max", median: "median" } as Record<string, string>)[statistic];
    const result = await aggregate(data, { kind: "kpi", dimension: first, measure: field, second: first, aggregation: method, sort: "descending" }, []);
    const value = result.rows[0]?.[0];
    return { answer: value == null ? "No numeric values were available in " + field + "." :
      "The " + statistic + " of " + field + " is " + format(value) + " across available numeric values." };
  }

  if (selected && /\b(total|sum)\b/.test(prompt)) return { answer: selected.title + " is " + format(selected.value) + ". Basis: " + selected.note + "." };
}
