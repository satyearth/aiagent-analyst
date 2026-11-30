import { field, numeric, temporal, where, type Filter } from "./analytics";
import type { Dataset } from "./catalog";
import { database, ensureTable, literal, table } from "./engine";
import { forecastPeriods, type ForecastPeriod } from "./module7-forecast-math";

export const forecastAggregations = ["Sum", "Average", "Count"] as const;
export type ForecastAggregation = typeof forecastAggregations[number];

export async function readForecastSeries(
  data: Dataset,
  filters: Filter[],
  dateField: string,
  measure: string,
  aggregation: ForecastAggregation,
  period: ForecastPeriod,
  signal: AbortSignal,
) {
  if (!forecastPeriods.includes(period) || !forecastAggregations.includes(aggregation)) throw new Error("Choose a supported grouping and measure.");
  const date = data.columns.find(column => column.name === dateField);
  if (!date || !temporal(date.type)) throw new Error("Choose a date or timestamp field.");
  if (aggregation !== "Count" && !data.columns.some(column => column.name === measure && numeric(column.type))) {
    throw new Error("Choose a numeric value field or use row count.");
  }
  const dateSql = field(data, dateField);
  const valueSql = aggregation === "Count" ? "NULL::DOUBLE" : "TRY_CAST(" + field(data, measure) + " AS DOUBLE)";
  const aggregate = aggregation === "Count" ? "COUNT(*)" : (aggregation === "Sum" ? "SUM" : "AVG") + "(value) FILTER (WHERE isfinite(value))";
  const sql = [
    "WITH filtered AS (SELECT TRY_CAST(" + dateSql + " AS DATE) AS day, " + valueSql + " AS value FROM " + table(data.id) + where(data, filters) + "),",
    "buckets AS (SELECT date_trunc(" + literal(period) + ", day)::DATE AS period, " + aggregate + " AS value, min(day) AS first_day, max(day) AS last_day FROM filtered GROUP BY 1)",
    "SELECT CAST(period AS VARCHAR), CAST(value AS VARCHAR), CAST(first_day AS VARCHAR), CAST(last_day AS VARCHAR)",
    "FROM buckets ORDER BY period NULLS FIRST LIMIT 1202",
  ].join(" ");
  await ensureTable(data);
  signal.throwIfAborted();
  const connection = await (await database()).connect();
  const cancel = () => { void connection.cancelSent().catch(() => {}); };
  signal.addEventListener("abort", cancel);
  try {
    signal.throwIfAborted();
    const stream = await connection.send(sql, true);
    await stream.open();
    const points: { period: string; value: number | null; firstDay: string; lastDay: string }[] = [];
    let missingDates = false;
    for await (const batch of stream) {
      signal.throwIfAborted();
      for (let i = 0; i < batch.numRows; i++) {
        const period = batch.getChildAt(0)!.get(i) as string | null;
        const value = batch.getChildAt(1)!.get(i) as string | null;
        if (period === null) {
          missingDates = true;
          continue;
        }
        points.push({ period, value: value === null ? null : Number(value),
          firstDay: String(batch.getChildAt(2)!.get(i)), lastDay: String(batch.getChildAt(3)!.get(i)) });
      }
    }
    if (points.length > 1200) throw new Error("More than 1,200 periods. Shorten the date range or choose a coarser interval.");
    return { points, missingDates };
  } finally {
    signal.removeEventListener("abort", cancel);
    await connection.close();
  }
}
